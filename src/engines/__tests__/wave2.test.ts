import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, expect, it } from 'vitest';
import { CadenceDB } from '../../db/dexie';
import { createDefaultUserSettings } from '../../db/seed';
import { createTask, updateTask } from '../../db/repositories/taskRepo';
import { addManualSession, updateManualSession } from '../../db/repositories/sessionRepo';
import { createTag, updateTag } from '../../db/repositories/tagRepo';
import { updateUserSettings } from '../../db/repositories/settingsRepo';
import { completePomodoroBreak, evaluateTimerTick, skipPomodoroBreak, startTimer } from '../timerEngine';
import { evaluateStretchTick, handlePomodoroBreakCompleted, resumeFromStretchBreak, startStretchBreak } from '../stretchEngine';
import { evaluateScheduledTimeAlerts } from '../alertEngine';
import { exportBackupJson, exportTasksCsv, importBackupJson } from '../backupEngine';
import { parseTaskInput, removePreviewToken } from '../smartParser';

const U = '11111111-1111-4111-8111-111111111111';
const V = '22222222-2222-4222-8222-222222222222';
const t0 = '2026-12-04T02:00:00.000Z';
const at = (seconds: number) => new Date(Date.parse(t0) + seconds * 1000).toISOString();
const connections: CadenceDB[] = [];
async function setup() {
  const db = new CadenceDB(`wave2-${crypto.randomUUID()}`); connections.push(db);
  await db.user_settings.put({ ...createDefaultUserSettings(U, t0), pomo_work_min: 1, pomo_short_break_min: 1 });
  return db;
}
async function connect(db: CadenceDB) { const other = new CadenceDB(db.name); connections.push(other); await other.open(); return other; }
const task = (db: CadenceDB) => createTask(U, { title: 'Focus', logical_date: '2026-12-04' }, db, t0);
afterEach(async () => { const dbs = connections.splice(0); dbs.forEach(db => db.close()); for (const db of dbs) await db.delete(); });

it('F12 claims the Pomodoro expiry once across two connections, later ticks and reload', async () => {
  const db = await setup(), other = await connect(db), row = await task(db);
  await startTimer({ taskId: row.id, mode: 'pomodoro', now: t0, database: db });
  await evaluateTimerTick(row.id, at(60), db);
  const events = await Promise.all([evaluateTimerTick(row.id, at(121), db), evaluateTimerTick(row.id, at(121), other)]);
  expect(events.filter(result => result.event === 'pomo_break_completed')).toHaveLength(1);
  db.close(); await db.open();
  expect((await evaluateTimerTick(row.id, at(130), db)).event).toBe('none');
});

it('F13 early completion cannot consume a break or reset Stretch; complete and skip remain distinct', async () => {
  const db = await setup(), row = await task(db);
  await startTimer({ taskId: row.id, mode: 'pomodoro', now: t0, database: db });
  await evaluateTimerTick(row.id, at(60), db);
  expect((await completePomodoroBreak(row.id, db, at(61))).shouldResetStretch).toBe(false);
  expect(await db.pomo_runtime_state.get(row.id)).toBeDefined();
  expect((await skipPomodoroBreak(row.id, db)).shouldResetStretch).toBe(false);
  await startTimer({ taskId: row.id, mode: 'pomodoro', now: at(1000), database: db });
  await evaluateTimerTick(row.id, at(1060), db);
  expect((await completePomodoroBreak(row.id, db, at(1120))).shouldResetStretch).toBe(true);
  expect((await completePomodoroBreak(row.id, db, at(1121))).shouldResetStretch).toBe(false);
});

it('F14 resetting while another stopwatch runs preserves the reset anchor at the next tick', async () => {
  const db = await setup(), row = await task(db);
  await startTimer({ taskId: row.id, now: t0, database: db });
  await evaluateStretchTick(U, at(100), db);
  await handlePomodoroBreakCompleted(U, at(100), db);
  expect((await evaluateStretchTick(U, at(101), db)).state.accumulated_active_sec).toBe(1);
});

it('F15 fractional callbacks retain their remainder across reload and parallel timers still count 1x', async () => {
  const db = await setup();
  for (let i = 0; i < 2; i++) await startTimer({ taskId: (await task(db)).id, now: t0, database: db });
  await evaluateStretchTick(U, t0, db);
  for (let i = 1; i <= 10; i++) {
    await evaluateStretchTick(U, at(i * 0.9), db);
    if (i === 5) { db.close(); await db.open(); }
  }
  expect((await db.stretch_runtime_state.get(U))?.accumulated_active_sec).toBe(9);
});

it('F16 start/completion/resume are atomic between connections and create one log per break', async () => {
  const db = await setup(), other = await connect(db);
  const ids = [(await task(db)).id, (await task(db)).id];
  for (const id of ids) await startTimer({ taskId: id, now: t0, database: db });
  const started = await Promise.all([startStretchBreak(U, t0, db), startStretchBreak(U, t0, other)]);
  expect(started.every(state => state.paused_task_ids.length === 2)).toBe(true);
  const completed = await Promise.all([evaluateStretchTick(U, at(181), db), evaluateStretchTick(U, at(181), other)]);
  expect(completed.filter(result => result.event === 'stretch_break_completed')).toHaveLength(1);
  expect(await db.stretch_logs.count()).toBe(1);
  const resumed = await Promise.all([resumeFromStretchBreak(U, at(182), db), resumeFromStretchBreak(U, at(182), other)]);
  expect(resumed.flatMap(result => result.resumedTaskIds).sort()).toEqual(ids.sort());
  expect((await db.time_sessions.toArray()).filter(row => row.ended_at === null)).toHaveLength(2);
});

it.each(['=1+1', '+SUM(A1)', '-20', '@formula', '\t =1', '\r@foo', '\u0000-1'])('F17 CSV neutralizes text formula %j and retains BOM/numeric data', async title => {
  const db = await setup(); await createTask(U, { title, notes: 'Tiếng Việt', target_duration_sec: 1800, logical_date: '2026-12-04' }, db);
  const csv = await exportTasksCsv(U, db);
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  // Title trimming at the repository boundary is intentional.
  expect(csv).toContain(`'${title.trim()}`);
  expect(csv).toContain(',1800,');
});

it('F19 chip removal edits the source and cannot reintroduce known tags after an unknown tag', () => {
  const tags = [{ id: crypto.randomUUID(), name: 'Study' }];
  let text = 'Read #Unknown #Study #study 30 minutes before 20:00 !high';
  text = removePreviewToken(text, 'tag', 'Study');
  expect(text).not.toMatch(/#study/i); expect(parseTaskInput(text, tags).tag_ids).toEqual([]);
  text = removePreviewToken(text, 'duration'); expect(text).not.toContain('30 minutes');
  expect(parseTaskInput(text, tags).target_duration_sec).toBeNull();
  text = removePreviewToken(text, 'time'); expect(text).not.toMatch(/20:00|before/);
  expect(parseTaskInput(text, tags).scheduled_time).toBeNull();
  text = removePreviewToken(text, 'priority'); expect(text).not.toContain('!high');
  expect(removePreviewToken('Task 15m 30m', 'duration')).toBe('Task');
});

it('F20 idle ticks do not rewrite runtime solely to change updated_at', async () => {
  const db = await setup(); await evaluateStretchTick(U, t0, db);
  const snapshot = await db.stretch_runtime_state.get(U);
  for (let i = 1; i < 4; i++) await evaluateStretchTick(U, at(i), db);
  expect(await db.stretch_runtime_state.get(U)).toEqual(snapshot);
});

it.each([NaN, Infinity, -1, 0, 1.5, 1441, 1e42])('F21 settings reject invalid work minutes %s at repository and backup boundaries', async value => {
  const db = await setup(); const old = await db.user_settings.get(U);
  await expect(updateUserSettings(U, { pomo_work_min: value }, db)).rejects.toThrow();
  expect(await db.user_settings.get(U)).toEqual(old); expect(await db.sync_outbox.count()).toBe(0);
  const backup = await exportBackupJson(U, db, t0); backup.settings!.pomo_work_min = value;
  await expect(importBackupJson(U, backup, 'replace', db)).rejects.toThrow();
});

it('F18/F21 manual sessions reject non-finite dates, missing/foreign parents and invalid mode without writes', async () => {
  const db = await setup(), row = await task(db); await db.sync_outbox.clear();
  for (const input of [
    { taskId: row.id, startedAt: 'bad', endedAt: at(30) },
    { taskId: row.id, startedAt: at(30), endedAt: t0 },
    { taskId: crypto.randomUUID(), startedAt: t0, endedAt: at(30) },
  ]) expect(await addManualSession(U, input, db)).toEqual([]);
  expect(await addManualSession(V, { taskId: row.id, startedAt: t0, endedAt: at(30) }, db)).toEqual([]);
  expect(await db.time_sessions.count()).toBe(0); expect(await db.sync_outbox.count()).toBe(0);
  const [session] = await addManualSession(U, { taskId: row.id, startedAt: t0, endedAt: at(30) }, db, t0);
  expect(await updateManualSession(session.id, { endedAt: 'bad' }, db)).toEqual([]);
  expect((await db.time_sessions.get(session.id))?.duration_sec).toBe(30);
});

it('F23 editing name/color preserves tag UUID and every task association', async () => {
  const db = await setup(); const tag = await createTag(U, { name: 'Old', color: '#123456' }, db, t0);
  const row = await createTask(U, { title: 'Tagged', logical_date: '2026-12-04', tag_ids: [tag.id] }, db, t0);
  await updateTag(tag.id, { name: 'New', color: '#abcdef' }, db, at(1));
  expect((await db.tags.get(tag.id))?.name).toBe('New'); expect(await db.tags.count()).toBe(1);
  expect((await db.tasks.get(row.id))?.tag_ids).toEqual([tag.id]);
});

it('F24 scheduled receipts survive reload, claim once across connections, and a changed time creates a new event', async () => {
  const db = await setup(), other = await connect(db), row = await task(db);
  await updateTask(row.id, { scheduled_time: '00:00' }, db, t0);
  const input = { userId: U, logicalDate: row.logical_date, notifiedTaskIds: new Set<string>(), now: at(1) };
  const first = await Promise.all([evaluateScheduledTimeAlerts({ ...input, database: db }), evaluateScheduledTimeAlerts({ ...input, database: other })]);
  expect(first.flat()).toHaveLength(1);
  db.close(); await db.open(); expect(await evaluateScheduledTimeAlerts({ ...input, database: db })).toEqual([]);
  await updateTask(row.id, { scheduled_time: '00:01' }, db, at(2));
  expect(await evaluateScheduledTimeAlerts({ ...input, database: db })).toHaveLength(1);
  await startStretchBreak(U, at(10), db); await resumeFromStretchBreak(U, at(20), db);
  expect(await evaluateScheduledTimeAlerts({ ...input, database: db })).toEqual([]);
});

it('F24 v2 → latest migration retains paused runtime and initializes local notification receipts', async () => {
  const reference = new CadenceDB('wave2-schema-reference');
  const schema = Object.fromEntries(reference.tables.map(table => [table.name,
    [table.schema.primKey.src, ...table.schema.indexes.map(index => index.src)].join(',')]));
  const name = `wave2-v2-${crypto.randomUUID()}`, old = new Dexie(name);
  old.version(2).stores(schema);
  await old.table('stretch_runtime_state').put({ id: U, user_id: U, status: 'resting',
    accumulated_active_sec: 120, last_tick_at: null, idle_since: null, snooze_until: null,
    break_started_at: t0, break_target_sec: 180, paused_task_ids: ['retained-task'], updated_at: t0 });
  old.close();
  const upgraded = new CadenceDB(name); connections.push(upgraded); await upgraded.open();
  expect(await upgraded.stretch_runtime_state.get(U)).toMatchObject({ status: 'resting', paused_task_ids: ['retained-task'], scheduled_alert_receipts: [] });
  expect(upgraded.verno).toBe(4); reference.close();
});
