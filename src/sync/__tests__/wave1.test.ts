import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CadenceDB } from '../../db/dexie';
import { enqueueOutbox } from '../../db/repositories/outbox';
import { addManualSession, softDeleteSession } from '../../db/repositories/sessionRepo';
import { createTask, softDeleteTask, updateTask } from '../../db/repositories/taskRepo';
import { createDefaultUserSettings } from '../../db/seed';
import { exportBackupJson, importBackupJson, validateBackupJson } from '../../engines/backupEngine';
import { generateRecurringTasksForDate } from '../../engines/dayLifecycleEngine';
import { evaluateStretchTick, resumeFromStretchBreak, startStretchBreak } from '../../engines/stretchEngine';
import { evaluateTimerTick, getTaskElapsedSec, pauseTimer, startTimer } from '../../engines/timerEngine';
import type { RecurringRule, Task } from '../../types/models';
import { mergeGuestDataToUser } from '../guestMerge';
import { bootstrapAccountData } from '../accountBootstrap';
import { applyRemoteRecord, flushOutbox, pullRemoteChanges, reconcileLocalToRemote, syncAll, type SyncClientLike } from '../syncEngine';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const T0 = '2026-12-04T02:00:00.000Z';
const at = (sec: number) => new Date(Date.parse(T0) + sec * 1000).toISOString();
const databases: CadenceDB[] = [];
async function database(name = crypto.randomUUID()) {
  const db = new CadenceDB(`wave1-${name}`); databases.push(db);
  await db.user_settings.put(createDefaultUserSettings(A, T0)); return db;
}
afterEach(async () => { vi.unstubAllGlobals(); const all = databases.splice(0); all.forEach(db => db.close()); for (const db of all) await db.delete(); });
const task = (db: CadenceDB, owner = A, extra: Partial<Task> = {}) => createTask(owner, { title: 'Work', logical_date: '2026-12-04', ...extra }, db, T0);
const empty = () => ({ schema_version: 1, exported_at: T0, settings: null, tags: [], recurring_rules: [], tasks: [], time_sessions: [], stretch_logs: [] });

type Row = Record<string, unknown>;
type Query = ReturnType<ReturnType<ReturnType<SyncClientLike['from']>['select']>['eq']>;
function cloud() {
  const rows: Record<string, Row[]> = {};
  const sent: { table: string; row: Row }[] = [];
  let onPush: ((table: string, row: Row) => Promise<void>) | undefined;
  let onRead: ((table: string) => void) | undefined;
  let fail = false;
  const client: SyncClientLike = {
    from: table => ({
      upsert: async value => {
        const row = structuredClone(value as Row);
        await onPush?.(table, row);
        if (fail) return { error: { message: 'offline' } };
        sent.push({ table, row });
        const pk = table === 'user_settings' ? 'user_id' : 'id';
        const list = rows[table] ??= [];
        const index = list.findIndex(r => r[pk] === row[pk]);
        if (index < 0) list.push(row);
        else if (Date.parse(String(row.updated_at)) > Date.parse(String(list[index].updated_at))) list[index] = row;
        return { error: null };
      },
      delete: () => ({ eq: async () => { throw new Error('Hard DELETE is forbidden'); } }),
      select: () => ({ eq: (_col, owner) => {
        let order = 'id', after = '', limit = 1000, since: string | null = null;
        const read = async () => {
          onRead?.(table);
          const data = (rows[table] ?? []).filter(r => r.user_id === owner && String(r[order]) > after && (!since || Date.parse(String(r.updated_at)) >= Date.parse(since)))
            .sort((a, b) => String(a[order]).localeCompare(String(b[order]))).slice(0, limit);
          return { data: structuredClone(data), error: null };
        };
        const q: Query = {
          then: (resolve, reject) => read().then(resolve, reject),
          gte: async (_col, value) => { since = value; return read(); }, order: col => { order = col; return q; },
          gt: (_col, value) => { after = value; return q; }, limit: count => { limit = count; return q; },
        };
        return q;
      } }),
    }),
  };
  client.rpc = async (_name, args) => {
    const incoming = structuredClone(args.record as Row);
    const canonical = incoming.recurring_rule_id && !incoming.deleted_at ? (rows.tasks ?? []).find(r =>
      r.user_id === incoming.user_id && r.recurring_rule_id === incoming.recurring_rule_id && r.logical_date === incoming.logical_date && !r.deleted_at) : undefined;
    if (canonical) incoming.id = canonical.id;
    const { error } = await client.from('tasks').upsert(incoming);
    return { error, data: rows.tasks?.find(r => r.id === incoming.id) };
  };
  return { rows, sent, client, onPush: (fn: typeof onPush) => { onPush = fn; }, onRead: (fn: typeof onRead) => { onRead = fn; }, fail: (value: boolean) => { fail = value; } };
}

describe('Wave 1 regressions (F01–F11)', () => {
  it('F01 rejects malformed records at every nested field before Merge or Replace changes old data', async () => {
    const db = await database(); await task(db);
    const valid = await exportBackupJson(A, db, T0);
    const corruptions = [
      { ...valid, tasks: [{ ...valid.tasks[0], subtasks: 42 }] },
      { ...valid, settings: { ...valid.settings, stretch_checklist: [{ id: 'x', text: 8, sort_order: 0 }] } },
      { ...valid, exported_at: 'not-a-date' },
      { ...valid, tasks: [{ ...valid.tasks[0], status: 'broken' }] },
      { ...valid, tasks: [{ ...valid.tasks[0], logical_date: '2026-02-31' }] },
      { ...valid, tasks: [{ ...valid.tasks[0], tag_ids: [crypto.randomUUID()] }] },
      { ...valid, settings: { ...valid.settings, pomo_work_min: -1 } },
      { ...valid, tasks: [{ ...valid.tasks[0], previous_logged_sec: Infinity }] },
      { ...valid, tasks: [{ ...valid.tasks[0], recurring_rule_id: crypto.randomUUID() }] },
      { ...valid, time_sessions: [{ id: crypto.randomUUID(), task_id: crypto.randomUUID(), pomo_state: { phase: 'short_break' } }] },
    ];
    const queue = await db.sync_outbox.toArray();
    for (const payload of corruptions) {
      expect(validateBackupJson(payload).valid).toBe(false);
      for (const mode of ['merge', 'replace'] as const) await expect(importBackupJson(A, payload, mode, db)).rejects.toThrow();
      expect(await exportBackupJson(A, db, T0)).toEqual(valid);
      expect(await db.sync_outbox.toArray()).toEqual(queue);
    }
  });

  it('F01 rolls back all records, runtime and queue on an import write failure', async () => {
    const db = await database(); const original = await task(db);
    await startTimer({ taskId: original.id, mode: 'pomodoro', now: T0, database: db });
    await startStretchBreak(A, at(10), db);
    const before = await Promise.all(db.tables.map(t => t.toArray()));
    const payload = await exportBackupJson(A, db, T0);
    const hook = () => { throw new Error('Injected quota failure'); };
    db.tasks.hook('updating', hook);
    try { await expect(importBackupJson(A, payload, 'replace', db)).rejects.toThrow('Injected quota failure'); }
    finally { db.tasks.hook('updating').unsubscribe(hook); }
    expect(await Promise.all(db.tables.map(t => t.toArray()))).toEqual(before);
  });

  it('F02 preserves a new revision even with the SAME timestamp while flush/reconcile waits for a request', async () => {
    const db = await database(); const row = await task(db); const server = cloud();
    let changed = false;
    server.onPush(async (table) => {
      if (table !== 'tasks' || changed) return; changed = true;
      await updateTask(row.id, { title: 'Edited during request' }, db, T0);
    });
    await flushOutbox(A, server.client, db);
    expect((await db.sync_outbox.toArray()).some(i => i.record_id === row.id)).toBe(true);
    expect((await db.tasks.get(row.id))?.title).toBe('Edited during request');
    server.onPush(undefined);
    await flushOutbox(A, server.client, db);
    expect(await db.sync_outbox.count()).toBe(0);
    expect(server.rows.tasks[0].title).toBe('Edited during request');
  });

  it('F02 serializes every flush and reconcile worker, retaining entries on network failure', async () => {
    const db = await database(); await task(db); const server = cloud();
    let active = 0, peak = 0;
    server.onPush(async () => { peak = Math.max(peak, ++active); await new Promise(r => setTimeout(r, 10)); active--; });
    await Promise.all([flushOutbox(A, server.client, db), reconcileLocalToRemote(A, server.client, db), syncAll(A, server.client, db)]);
    expect(peak).toBe(1);
    const row = await task(db); server.fail(true);
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try { await expect(flushOutbox(A, server.client, db)).rejects.toThrow('offline'); }
    finally { spy.mockRestore(); }
    expect((await db.sync_outbox.toArray()).some(i => i.record_id === row.id)).toBe(true);
  });

  it('F03 keeps cloud tombstones and merges deletion onto an offline device without resurrection', async () => {
    const a = await database(), b = await database(); const row = await task(a); const server = cloud();
    await syncAll(A, server.client, a); await pullRemoteChanges(A, server.client, b);
    await softDeleteTask(row.id, a, at(10)); await flushOutbox(A, server.client, a);
    expect(server.rows.tasks[0].deleted_at).toBe(at(10));
    await enqueueOutbox(b, { userId: A, tableName: 'tasks', recordId: row.id, operation: 'upsert', updatedAt: T0 });
    await flushOutbox(A, server.client, b); // stale device pushes BEFORE receiving tombstone
    await pullRemoteChanges(A, server.client, b);
    expect((await b.tasks.get(row.id))?.deleted_at).toBe(at(10));
    expect(server.rows.tasks[0].deleted_at).toBe(at(10));
  });

  it('F04 older push cannot overwrite the newer server row; next pull applies the winner', async () => {
    const db = await database(); const row = await task(db); const server = cloud();
    server.rows.tasks = [{ ...row, title: 'Newer server', updated_at: at(100) }];
    await flushOutbox(A, server.client, db);
    expect(server.rows.tasks[0].title).toBe('Newer server');
    await pullRemoteChanges(A, server.client, db);
    expect((await db.tasks.get(row.id))?.title).toBe('Newer server');
  });

  it('F03 session deletions are also tombstone upserts and survive an offline stale push', async () => {
    const a = await database(), b = await database(), server = cloud(); const row = await task(a);
    const [session] = await addManualSession(A, { taskId: row.id, startedAt: T0, endedAt: at(30) }, a, T0);
    await syncAll(A, server.client, a); await pullRemoteChanges(A, server.client, b);
    await softDeleteSession(session.id, a, at(40)); await flushOutbox(A, server.client, a);
    await enqueueOutbox(b, { userId: A, tableName: 'time_sessions', recordId: session.id, operation: 'upsert', updatedAt: T0 });
    await syncAll(A, server.client, b);
    expect(server.rows.time_sessions[0].deleted_at).toBe(at(40));
    expect((await b.time_sessions.get(session.id))?.deleted_at).toBe(at(40));
  });

  it('F05 catches writes arriving after their table was read, including backdated timestamps and pagination >1000', async () => {
    const db = await database(); const seed = await task(db); const server = cloud();
    await db.tasks.clear(); await db.sync_outbox.clear();
    const storage = new Map<string, string>();
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) } });
    let injected = false;
    server.onRead(table => { if (table === 'time_sessions' && !injected) {
      injected = true; server.rows.tasks = Array.from({ length: 1201 }, () => ({ ...seed, id: crypto.randomUUID(), updated_at: at(-100) }));
    } });
    await pullRemoteChanges(A, server.client, db, { fullSync: true });
    expect(await db.tasks.count()).toBe(0);
    await pullRemoteChanges(A, server.client, db);
    expect(await db.tasks.count()).toBe(1201);
  });

  it('F06 offline Replace removes old local AND cloud-only IDs after reload and converges on a second device', async () => {
    const db = await database(), other = await database(); const row = await task(db); const server = cloud();
    await syncAll(A, server.client, db); await pullRemoteChanges(A, server.client, other);
    const cloudOnly = { ...row, id: crypto.randomUUID(), title: 'Cloud-only old row', updated_at: at(300) };
    server.rows.tasks.push(cloudOnly);
    await startTimer({ taskId: row.id, mode: 'pomodoro', now: T0, database: db });
    await startStretchBreak(A, at(10), db);
    await importBackupJson(A, empty(), 'replace', db, at(20));
    expect((await db.tasks.get(row.id))?.deleted_at).toBeTruthy();
    expect(await db.pomo_runtime_state.where('user_id').equals(A).count()).toBe(0);
    expect(await db.stretch_runtime_state.get(A)).toBeUndefined();
    db.close(); await db.open();
    // Realtime is also blocked while the durable Replace intent is pending.
    expect(await applyRemoteRecord('tasks', cloudOnly, db)).toBe(false);
    await syncAll(A, server.client, db);
    await syncAll(A, server.client, other);
    expect(server.rows.tasks.every(r => r.deleted_at !== null)).toBe(true);
    expect((await other.tasks.toArray()).every(r => r.deleted_at !== null)).toBe(true);
    expect(await db.sync_outbox.count()).toBe(0);
  });

  it('F06 restored content gets a revision above newer cloud data; a failed sync retains the Replace intent', async () => {
    const db = await database(); const row = await task(db); const server = cloud();
    server.rows.tasks = [{ ...row, title: 'Cloud newer', updated_at: at(300) }];
    const backup = await exportBackupJson(A, db, T0);
    await importBackupJson(A, backup, 'replace', db, at(10));
    const from = server.client.from;
    server.client.from = table => ({ ...from(table), select: () => ({ eq: () => {
      const result = { data: null, error: { message: 'Snapshot unavailable' } };
      return Object.assign(Promise.resolve(result), { gte: async () => result });
    } }) });
    await expect(syncAll(A, server.client, db)).rejects.toThrow('Snapshot unavailable');
    expect((await db.sync_outbox.toArray()).some(item => item.replace)).toBe(true);
    server.client.from = from;
    await syncAll(A, server.client, db);
    expect(server.rows.tasks[0].title).toBe('Work');
    expect(Date.parse(String(server.rows.tasks[0].updated_at))).toBeGreaterThan(Date.parse(at(300)));
  });

  it('F07 two offline generators converge through a canonical UUID without losing sessions, carry references or queued writes', async () => {
    const a = await database(), b = await database(); const server = cloud();
    const rule: RecurringRule = { id: crypto.randomUUID(), user_id: A, title: 'Recurring', notes: null, priority: 'none', tag_ids: [], target_duration_sec: null, scheduled_time: null, is_deadline: false, subtask_templates: [], frequency: 'daily', days_of_week: null, day_of_month: null, is_active: true, updated_at: T0, deleted_at: null };
    await a.recurring_rules.put(rule); await b.recurring_rules.put(rule);
    const [first] = await generateRecurringTasksForDate(A, '2026-12-04', T0, a);
    const [second] = await generateRecurringTasksForDate(A, '2026-12-04', T0, b);
    await startTimer({ taskId: first.id, now: T0, database: a });
    await pauseTimer({ taskId: first.id, now: at(10), database: a });
    await startTimer({ taskId: second.id, mode: 'pomodoro', now: T0, database: b });
    const child = await task(b, A, { carried_from_task_id: second.id });
    await flushOutbox(A, server.client, a);
    // No pull before push: this exercises the unique conflict path itself.
    await flushOutbox(A, server.client, b);
    await syncAll(A, server.client, b); await syncAll(A, server.client, a);
    expect(server.rows.tasks.filter(r => r.recurring_rule_id === rule.id)).toHaveLength(1);
    expect((await b.tasks.get(child.id))?.carried_from_task_id).toBe(first.id);
    expect((await b.pomo_runtime_state.get(first.id))?.user_id).toBe(A);
    expect(server.rows.time_sessions).toHaveLength(2);
    expect(server.rows.time_sessions.every(r => r.task_id === first.id)).toBe(true);
    expect(await b.tasks.get(second.id)).toBeUndefined();
    expect(await b.sync_outbox.count()).toBe(0);
  });

  it('F08 A → B → Guest never resumes/ticks another owner; runtime persists separately across DB connections', async () => {
    const db = await database(); await db.user_settings.put(createDefaultUserSettings(B, T0));
    const first = await task(db); await startTimer({ taskId: first.id, mode: 'pomodoro', now: T0, database: db });
    await startStretchBreak(A, at(10), db);
    const secondConnection = new CadenceDB(db.name); databases.push(secondConnection);
    expect((await resumeFromStretchBreak(B, at(20), secondConnection)).resumedTaskIds).toEqual([]);
    expect((await resumeFromStretchBreak('local_guest', at(20), secondConnection)).resumedTaskIds).toEqual([]);
    const before = await db.tasks.get(first.id);
    expect((await evaluateTimerTick(first.id, at(5000), db, B)).event).toBe('none');
    expect(await db.tasks.get(first.id)).toEqual(before);
    expect((await db.stretch_runtime_state.get(A))?.paused_task_ids).toEqual([first.id]);
    expect((await evaluateStretchTick(B, at(20), db)).state.user_id).toBe(B);
    expect((await resumeFromStretchBreak(A, at(30), db)).resumedTaskIds).toEqual([first.id]);
  });

  it('F08 upgrades a populated v1 DB safely and transfers Guest runtime only with the Guest graph', async () => {
    const name = `wave1-upgrade-${crypto.randomUUID()}`; const old = new Dexie(name);
    const reference = new CadenceDB('schema-reference');
    const stores = Object.fromEntries(reference.tables.map(t => [t.name, t.schema.primKey.src + (t.schema.indexes.length ? ',' + t.schema.indexes.map(i => i.src).join(',') : '')]));
    // Recreate the actual v1 index declarations.
    stores.sync_outbox = '++id, table_name, record_id, [table_name+record_id], updated_at';
    stores.stretch_runtime_state = '&id'; stores.pomo_runtime_state = '&task_id';
    old.version(1).stores(stores); await old.open();
    const source = await database(); const row = await task(source, 'local_guest');
    await old.table('tasks').put(row);
    await old.table('pomo_runtime_state').put({ task_id: row.id, phase: 'short_break', cycle: 1, phase_started_at: T0, phase_target_sec: 60, updated_at: T0 });
    await old.table('sync_outbox').put({ table_name: 'tasks', record_id: row.id, operation: 'upsert', updated_at: T0 });
    old.close(); const upgraded = new CadenceDB(name); databases.push(upgraded); await upgraded.open();
    expect(await upgraded.tasks.get(row.id)).toEqual(row);
    expect((await upgraded.sync_outbox.toArray())[0].revision).toBeTruthy();
    expect((await upgraded.pomo_runtime_state.get(row.id))?.user_id).toBe('local_guest');
    await mergeGuestDataToUser(A, upgraded);
    expect((await upgraded.pomo_runtime_state.get(row.id))?.user_id).toBe(A);
    expect(await upgraded.pomo_runtime_state.where('user_id').equals('local_guest').count()).toBe(0);
    reference.close();
  });

  it('F08 account switch/sign-out during a delayed cloud pull cannot claim Guest data or seed the stale account', async () => {
    let current = A;
    let release!: () => void;
    const mergeGuest = vi.fn(), seed = vi.fn(), push = vi.fn();
    const pending = bootstrapAccountData({
      isCurrent: () => current === A,
      pull: () => new Promise<void>(resolve => { release = resolve; }),
      mergeGuest, seed, push,
    });
    current = B; release();
    expect(await pending).toBe(false);
    expect(mergeGuest).not.toHaveBeenCalled(); expect(seed).not.toHaveBeenCalled(); expect(push).not.toHaveBeenCalled();
  });

  it('F09 flush(A) never sends or ACKs B deletion; flush(B) retains its tombstone on cloud', async () => {
    const db = await database(); const row = await task(db, B); const server = cloud();
    await softDeleteTask(row.id, db, at(10));
    const before = await db.sync_outbox.toArray();
    await flushOutbox(A, server.client, db);
    expect(server.sent).toHaveLength(0); expect(await db.sync_outbox.toArray()).toEqual(before);
    await flushOutbox(B, server.client, db);
    expect(server.rows.tasks[0].deleted_at).toBe(at(10)); expect(await db.sync_outbox.count()).toBe(0);
  });

  it.each(['merge', 'replace'] as const)('F10 %s rejects a UUID owned by B atomically; B data and queue stay intact', async mode => {
    const db = await database(); const foreign = await task(db, B);
    const own = await task(db); const backup = await exportBackupJson(A, db, T0);
    backup.tasks.push({ ...foreign, user_id: A });
    const before = await Promise.all(db.tables.map(t => t.toArray()));
    await expect(importBackupJson(A, backup, mode, db)).rejects.toThrow('Foreign account UUID');
    expect(await Promise.all(db.tables.map(t => t.toArray()))).toEqual(before);
    expect(await db.tasks.get(own.id)).toEqual(own);
  });

  it.each([130, 86400 * 3])('F11 sleep %ss stops work at +60 before target +120, never logs break time', async sleep => {
    const db = await database(); await db.user_settings.update(A, { pomo_work_min: 1, pomo_short_break_min: 1 });
    const row = await task(db, A, { target_duration_sec: 120 });
    await startTimer({ taskId: row.id, mode: 'pomodoro', now: T0, database: db });
    expect(await getTaskElapsedSec(row.id, at(sleep), db)).toBe(60);
    const result = await evaluateTimerTick(row.id, at(sleep), db);
    expect(result.event).toBe('pomo_work_completed');
    expect(result.pomoState?.phase_started_at).toBe(at(60));
    expect((await db.tasks.get(row.id))?.status).toBe('in_progress');
    expect(await getTaskElapsedSec(row.id, at(sleep), db)).toBe(60);
    expect((await db.time_sessions.toArray()).every(s => s.ended_at !== null)).toBe(true);
  });

  it.each([30, 60, 90])('F11 resolves target %ss against the earlier work/cutoff boundary and pause after sleep is capped', async target => {
    const db = await database(); await db.user_settings.update(A, { pomo_work_min: 1, day_cutoff_minutes: 120 });
    const row = await task(db, A, { target_duration_sec: target });
    const start = '2026-12-04T01:59:30';
    await startTimer({ taskId: row.id, mode: 'pomodoro', now: start, database: db });
    const wake = new Date(new Date(start).getTime() + 130000);
    await pauseTimer({ taskId: row.id, now: wake, database: db });
    expect(await getTaskElapsedSec(row.id, wake, db)).toBe(Math.min(target, 60));
    expect((await db.tasks.get(row.id))?.status).toBe(target <= 60 ? 'completed' : 'in_progress');
    expect(await db.time_sessions.count()).toBe(target <= 30 ? 1 : 2);
  });
});
