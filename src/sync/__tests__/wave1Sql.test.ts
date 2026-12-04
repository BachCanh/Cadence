import { afterAll, beforeAll, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import initialSchema from '../../../supabase/migrations/0001_initial_schema.sql?raw';
import wave1Schema from '../../../supabase/migrations/0002_wave1_sync_integrity.sql?raw';

const pg = new PGlite();
const user = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
beforeAll(async () => {
  await pg.exec(`CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid primary key);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE ROLE authenticated; GRANT USAGE ON SCHEMA auth,public TO authenticated;
    INSERT INTO auth.users VALUES ('${user}'),('${other}');`);
  for (const sql of [initialSchema, wave1Schema]) {
    await pg.exec(sql);
  }
  await pg.exec(`GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
    SET ROLE authenticated; SET request.jwt.claim.sub='${user}';`);
}, 30000);
afterAll(async () => { await pg.close(); });

it('F04 actual PostgreSQL prevents stale and equal-timestamp upserts on all six tables, including deleted rows', async () => {
  const fixtures: Record<string, Record<string, unknown>> = {
    user_settings: { user_id: user }, tags: { id: crypto.randomUUID(), user_id: user, name: 'tag', color: '#fff' },
    recurring_rules: { id: crypto.randomUUID(), user_id: user, title: 'rule', frequency: 'daily' },
    tasks: { id: crypto.randomUUID(), user_id: user, title: 'newer', logical_date: '2026-12-04' },
    time_sessions: { id: crypto.randomUUID(), user_id: user, task_id: crypto.randomUUID(), logical_date: '2026-12-04', started_at: '2026-12-04T02:00:00Z', mode: 'stopwatch' },
    stretch_logs: { id: crypto.randomUUID(), user_id: user, logical_date: '2026-12-04', triggered_at: '2026-12-04T02:00:00Z', action: 'quick_done' },
  };
  for (const [table, fields] of Object.entries(fixtures)) {
    const row = { ...fields, updated_at: '2026-12-04T03:00:00Z' };
    const keys = Object.keys(row), pk = table === 'user_settings' ? 'user_id' : 'id';
    await pg.query(`INSERT INTO ${table}(${keys.join(',')}) VALUES (${keys.map((_, i) => '$' + (i + 1))})`, Object.values(row));
    for (const stamp of ['2026-12-04T02:00:00Z', '2026-12-04T03:00:00Z']) {
      const old = { ...row, updated_at: stamp };
      const result = await pg.query<{ updated_at: Date }>(`INSERT INTO ${table}(${keys.join(',')}) VALUES (${keys.map((_, i) => '$' + (i + 1))}) ON CONFLICT(${pk}) DO UPDATE SET updated_at=excluded.updated_at RETURNING updated_at`, Object.values(old));
      expect(new Date(result.rows[0].updated_at).toISOString()).toBe('2026-12-04T03:00:00.000Z');
    }
    if (table !== 'user_settings') {
      await pg.query(`UPDATE ${table} SET deleted_at='2026-12-04T04:00:00Z',updated_at='2026-12-04T04:00:00Z' WHERE ${pk}=$1`, [row[pk as keyof typeof row]]);
      await pg.query(`UPDATE ${table} SET deleted_at=NULL,updated_at='2026-12-04T03:00:00Z' WHERE ${pk}=$1`, [row[pk as keyof typeof row]]);
      const result = await pg.query<{ deleted_at: string | null }>(`SELECT deleted_at FROM ${table} WHERE ${pk}=$1`, [row[pk as keyof typeof row]]);
      expect(result.rows[0].deleted_at).not.toBeNull();
    }
  }
});

it('F07 PostgreSQL canonical RPC resolves offline UUID collisions and preserves RLS', async () => {
  const record = { id: crypto.randomUUID(), user_id: user, title: 'Offline A', logical_date: '2026-12-05', recurring_rule_id: crypto.randomUUID(),
    notes: null, priority: 'none', tag_ids: [], subtasks: [], target_duration_sec: null, scheduled_time: null, is_deadline: false,
    status: 'todo', completed_at: null, is_overtime: false, sort_order: 1000, carried_from_task_id: null,
    carry_over_count: 0, previous_logged_sec: 0, updated_at: '2026-12-04T02:00:00Z', deleted_at: null };
  const first = await pg.query<{ id: string }>('SELECT * FROM cadence_upsert_task($1::jsonb)', [JSON.stringify(record)]);
  const second = await pg.query<{ id: string; title: string }>('SELECT * FROM cadence_upsert_task($1::jsonb)', [JSON.stringify({ ...record, id: crypto.randomUUID(), title: 'Offline B newer', updated_at: '2026-12-04T03:00:00Z' })]);
  expect(second.rows[0].id).toBe(first.rows[0].id);
  expect(second.rows[0].title).toBe('Offline B newer');
  expect((await pg.query('SELECT * FROM tasks WHERE recurring_rule_id=$1', [record.recurring_rule_id])).rows).toHaveLength(1);
  await expect(pg.query('SELECT * FROM cadence_upsert_task($1::jsonb)', [JSON.stringify({ ...record, id: crypto.randomUUID(), user_id: other })])).rejects.toThrow('Foreign task owner');
});
