import { afterAll, beforeAll, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import initial from '../../../supabase/migrations/0001_initial_schema.sql?raw';
import wave1 from '../../../supabase/migrations/0002_wave1_sync_integrity.sql?raw';
import wave2 from '../../../supabase/migrations/0003_wave2_validation.sql?raw';
import legacyPreflight from '../../../supabase/manual/legacy_preflight.sql?raw';
import validateWave2 from '../../../supabase/manual/validate_wave2.sql?raw';

const pg = new PGlite();
const U = '11111111-1111-4111-8111-111111111111', V = '22222222-2222-4222-8222-222222222222';
const parent = crypto.randomUUID(), tag = crypto.randomUUID(), rule = crypto.randomUUID(), legacy = crypto.randomUUID();
const legacyTask = crypto.randomUUID(), legacyRule = crypto.randomUUID();
beforeAll(async () => {
  await pg.exec(`CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid primary key);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE ROLE authenticated; GRANT USAGE ON SCHEMA auth,public TO authenticated;
    INSERT INTO auth.users VALUES ('${U}'),('${V}');`);
  await pg.exec(initial); await pg.exec(wave1);
  // A previous deployment may contain invalid rows: upgrading must not erase them.
  await pg.query('INSERT INTO user_settings(user_id,pomo_work_min) VALUES($1,-1)', [V]);
  await pg.query(`INSERT INTO time_sessions(id,user_id,task_id,logical_date,started_at,mode,duration_sec) VALUES($1,$2,$3,'2026-12-04',now(),'stopwatch',-1)`, [legacy, U, crypto.randomUUID()]);
  const missingTag = crypto.randomUUID();
  await pg.query(`INSERT INTO tasks(id,user_id,title,logical_date,tag_ids) VALUES($1,$2,'Legacy tags','2026-12-04',$3)`, [legacyTask, U, [missingTag, missingTag]]);
  await pg.query(`INSERT INTO recurring_rules(id,user_id,title,frequency,tag_ids) VALUES($1,$2,'Legacy rule','daily',$3)`, [legacyRule, U, [missingTag]]);
  const beforeMigration = await pg.exec(legacyPreflight);
  const issues = beforeMigration.at(-1)!.rows as { constraint_name: string; record_id: string }[];
  expect(issues).toHaveLength(5);
  expect(new Set(issues.map(row => row.constraint_name))).toEqual(new Set([
    'cadence_settings_domain', 'cadence_session_domain', 'cadence_session_task_owner', 'cadence_task_tags', 'cadence_rule_tags',
  ]));
  await pg.exec(wave2);
  await pg.exec(`GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO authenticated; SET ROLE authenticated; SET request.jwt.claim.sub='${U}';`);
  await pg.query(`INSERT INTO tags(id,user_id,name,color) VALUES($1,$2,'Study','#123456')`, [tag, U]);
  await pg.query(`INSERT INTO recurring_rules(id,user_id,title,frequency) VALUES($1,$2,'Daily','daily')`, [rule, U]);
  await pg.query(`INSERT INTO tasks(id,user_id,title,logical_date,tag_ids,recurring_rule_id) VALUES($1,$2,'Parent','2026-12-04',$3,$4)`, [parent, U, [tag], rule]);
}, 30000);
afterAll(async () => { await pg.close(); });

it('F18 legacy rows survive migration; new negative durations and malformed work metadata are rejected', async () => {
  expect((await pg.query('SELECT id FROM time_sessions WHERE id=$1', [legacy])).rows).toHaveLength(1);
  for (const [duration, mode, metadata] of [
    [-20, 'stopwatch', null], [0, 'pomodoro', { phase: 'short_break', cycle: 1 }],
    [0, 'pomodoro', { cycle: 1.5, work_target_sec: 60 }], [0, 'pomodoro', { cycle: 1, work_target_sec: 60, phase: 'work' }],
    [0, 'stopwatch', { cycle: 1, work_target_sec: 60 }],
  ]) {
    await expect(pg.query(`INSERT INTO time_sessions(id,user_id,task_id,logical_date,started_at,mode,duration_sec,pomo_state) VALUES($1,$2,$3,'2026-12-04',now(),$4,$5,$6)`, [crypto.randomUUID(), U, parent, mode, duration, metadata])).rejects.toThrow();
  }
  await pg.query(`INSERT INTO time_sessions(id,user_id,task_id,logical_date,started_at,mode,pomo_state) VALUES($1,$2,$3,'2026-12-04',now(),'pomodoro',$4)`, [crypto.randomUUID(), U, parent, { cycle: 1, work_target_sec: 60 }]);
});

it('F18 database rejects orphan/cross-owner session, tag, rule and carry references', async () => {
  await expect(pg.query(`INSERT INTO time_sessions(id,user_id,task_id,logical_date,started_at,mode) VALUES($1,$2,$3,'2026-12-04',now(),'stopwatch')`, [crypto.randomUUID(), U, crypto.randomUUID()])).rejects.toThrow();
  for (const [column, value] of [['tag_ids', [crypto.randomUUID()]], ['recurring_rule_id', crypto.randomUUID()], ['carried_from_task_id', crypto.randomUUID()]] as const) {
    await expect(pg.query(`INSERT INTO tasks(id,user_id,title,logical_date,${column}) VALUES($1,$2,'Invalid','2026-12-05',$3)`, [crypto.randomUUID(), U, value])).rejects.toThrow();
  }
  await pg.exec(`SET request.jwt.claim.sub='${V}';`);
  try {
    await expect(pg.query(`INSERT INTO time_sessions(id,user_id,task_id,logical_date,started_at,mode) VALUES($1,$2,$3,'2026-12-04',now(),'stopwatch')`, [crypto.randomUUID(), V, parent])).rejects.toThrow();
    await expect(pg.query(`INSERT INTO tasks(id,user_id,title,logical_date,tag_ids) VALUES($1,$2,'Foreign tags','2026-12-05',$3)`, [crypto.randomUUID(), V, [tag]])).rejects.toThrow();
  } finally { await pg.exec(`SET request.jwt.claim.sub='${U}';`); }
});

it('F18 deferred ownership constraints accept dependency writes within a transaction and soft-deleted parents', async () => {
  const child = crypto.randomUUID(), newParent = crypto.randomUUID();
  await pg.transaction(async tx => {
    await tx.query(`INSERT INTO time_sessions(id,user_id,task_id,logical_date,started_at,mode) VALUES($1,$2,$3,'2026-12-04',now(),'stopwatch')`, [child, U, newParent]);
    await tx.query(`INSERT INTO tasks(id,user_id,title,logical_date,deleted_at) VALUES($1,$2,'Soft deleted parent','2026-12-04',now())`, [newParent, U]);
  });
  expect((await pg.query('SELECT id FROM time_sessions WHERE id=$1', [child])).rows).toHaveLength(1);
});

it('F21 database enforces the same integer/settings bounds and checklist shape as import and repository', async () => {
  for (const [field, value] of [['pomo_work_min', -1], ['pomo_work_min', 1441], ['pomo_cycles_before_long', 101], ['day_cutoff_minutes', 1440], ['stretch_duration_min', 11], ['stretch_checklist', [{ id: 'a', text: 42, sort_order: 1 }]]] as const) {
    await expect(pg.query(`INSERT INTO user_settings(user_id,${field}) VALUES($1,$2)`, [U, value])).rejects.toThrow();
  }
  await pg.query('INSERT INTO user_settings(user_id,pomo_work_min) VALUES($1,1440)', [U]);
});

it('manual preflight works before migration; validation fails atomically until legacy rows are repaired', async () => {
  await pg.exec('RESET ROLE');
  await expect(pg.exec(validateWave2)).rejects.toThrow('Legacy tag references');
  await pg.exec('ROLLBACK');
  const stamp = "clock_timestamp() + interval '1 second'";
  await pg.query(`UPDATE user_settings SET pomo_work_min=25,updated_at=${stamp} WHERE user_id=$1`, [V]);
  await pg.query(`UPDATE time_sessions SET duration_sec=0,task_id=$1,updated_at=${stamp} WHERE id=$2`, [parent, legacy]);
  await pg.query(`UPDATE tasks SET tag_ids='{}',updated_at=${stamp} WHERE id=$1`, [legacyTask]);
  await pg.query(`UPDATE recurring_rules SET tag_ids='{}',updated_at=${stamp} WHERE id=$1`, [legacyRule]);
  const clean = await pg.exec(legacyPreflight);
  expect(clean.at(-1)!.rows).toEqual([]);
  const validated = await pg.exec(validateWave2);
  const rows = validated.at(-1)!.rows as { convalidated: boolean }[];
  expect(rows).toHaveLength(9);
  expect(rows.every(row => row.convalidated)).toBe(true);
  expect((await pg.query('SELECT id FROM time_sessions WHERE id=$1', [legacy])).rows).toHaveLength(1);
});
