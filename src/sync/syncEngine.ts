import type { SupabaseClient } from '@supabase/supabase-js';
import { type CadenceDB, db } from '../db/dexie';
import { DEFAULT_SEED_UPDATED_AT } from '../db/seed';
import { enqueueOutbox } from '../db/repositories/outbox';
import type { RecurringRule, StretchLog, SyncTableName, Tag, Task, TimeSession, UserSettings, SyncOutboxItem } from '../types/models';
import { supabase } from './supabaseClient';

export const SYNC_TABLE_ORDER: readonly SyncTableName[] = ['user_settings', 'tags', 'recurring_rules', 'tasks', 'time_sessions', 'stretch_logs'];
type SyncRecordMap = { user_settings: UserSettings; tags: Tag; recurring_rules: RecurringRule; tasks: Task; time_sessions: TimeSession; stretch_logs: StretchLog };
type Row = SyncRecordMap[SyncTableName];
type Result = { data: unknown[] | null; error: { message: string } | null };
type PushResult = { data?: unknown; error: { message: string } | null };
interface Query extends PromiseLike<Result> {
  gte: (column: string, value: string) => PromiseLike<Result>;
  order?: (column: string, options?: { ascending: boolean }) => Query;
  gt?: (column: string, value: string) => Query;
  limit?: (count: number) => Query;
}
export interface SyncClientLike {
  from: (table: string) => {
    upsert: (values: unknown, options?: { onConflict?: string }) => PromiseLike<PushResult> & { select?: () => PromiseLike<PushResult> };
    delete: () => { eq: (col: string, val: string) => Promise<{ error: { message: string } | null }> };
    select: (columns?: string) => { eq: (col: string, val: string) => Query };
  };
  rpc?: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  channel?: SupabaseClient['channel'];
  removeChannel?: SupabaseClient['removeChannel'];
}
const LAST_SYNCED_KEY_PREFIX = 'cadence_last_synced_at_';
const syncLocks = new Map<string, Promise<unknown>>();
export interface SyncOptions {
  fullSync?: boolean;
  skipPull?: boolean;
  isCurrent?: () => boolean;
}
export class SyncCancelledError extends Error {
  constructor() { super('Sync deferred until the current account is active'); this.name = 'SyncCancelledError'; }
}
function checkCurrent(options?: SyncOptions): void {
  if (options?.isCurrent && !options.isCurrent()) throw new SyncCancelledError();
}
interface SyncRun { fullSync: boolean; finished: boolean; client: SyncClientLike; options?: SyncOptions; promise: Promise<void> }
const syncRuns = new WeakMap<CadenceDB, Map<string, SyncRun>>();

// All entry points (including debounce/reconcile) share one worker, also across tabs.
async function locked<T>(userId: string, database: CadenceDB, work: () => Promise<T>): Promise<T> {
  const key = `cadence-sync:${database.name}:${userId}`;
  const previous = syncLocks.get(key) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(() =>
    typeof navigator !== 'undefined' && navigator.locks
      ? navigator.locks.request(key, work) : work());
  syncLocks.set(key, next);
  try { return await next; }
  finally { if (syncLocks.get(key) === next) syncLocks.delete(key); }
}
export function getLastSyncedAt(userId: string): string | null {
  try { return typeof window === 'undefined' ? null : window.localStorage.getItem(`${LAST_SYNCED_KEY_PREFIX}${userId}`); }
  catch { return null; }
}
export function setLastSyncedAt(userId: string, iso: string): void {
  try { if (typeof window !== 'undefined') window.localStorage.setItem(`${LAST_SYNCED_KEY_PREFIX}${userId}`, iso); }
  catch { /* storage can be disabled */ }
}
function getRecordId(table: SyncTableName, row: Row): string {
  return table === 'user_settings' ? row.user_id : (row as Task).id;
}
async function pendingReplace(userId: string, database: CadenceDB) {
  return (await database.sync_outbox.where('user_id').equals(userId).toArray()).find(r => r.replace);
}

// UUID keyset pagination avoids PostgREST's default row cap. Revisit every key on
// the next pass: updated_at is client supplied, so it cannot be a lossless cursor.
// last_synced_at is display-only and never excludes unread/backdated changes.
async function readRemoteTable(table: SyncTableName, userId: string, client: SyncClientLike, options?: SyncOptions): Promise<Row[]> {
  const pk = table === 'user_settings' ? 'user_id' : 'id';
  const rows: Row[] = [];
  let after: string | null = null;
  while (true) {
    checkCurrent(options);
    let query = client.from(table).select('*').eq('user_id', userId);
    const paged = Boolean(query.order && query.limit && query.gt);
    if (paged) {
      query = query.order!(pk, { ascending: true });
      if (after) query = query.gt!(pk, after);
      query = query.limit!(500);
    }
    const { data, error } = await query;
    checkCurrent(options);
    if (error) throw new Error(`Sync pull failed (${table}): ${error.message}`);
    const page = (data ?? []) as Row[];
    if (page.some(row => row.user_id !== userId)) throw new Error('Foreign sync record');
    rows.push(...page);
    if (!paged || page.length === 0) break;
    const last = getRecordId(table, page[page.length - 1]);
    if (after !== null && last <= after) throw new Error('Sync pagination did not advance');
    after = last;
  }
  return rows;
}

/** Repoint a losing recurring UUID without dropping work history or pending writes. */
async function remapTask(loser: Task, winnerId: string, database: CadenceDB): Promise<void> {
  for (const session of await database.time_sessions.where('task_id').equals(loser.id).toArray()) {
    if (session.user_id !== loser.user_id) continue;
    const updated = { ...session, task_id: winnerId, updated_at: new Date(Math.max(Date.now(), Date.parse(session.updated_at) + 1)).toISOString() };
    await database.time_sessions.put(updated);
    await enqueueOutbox(database, { userId: updated.user_id, tableName: 'time_sessions', recordId: updated.id, operation: updated.deleted_at ? 'delete' : 'upsert', updatedAt: updated.updated_at });
  }
  for (const task of await database.tasks.where('user_id').equals(loser.user_id).toArray()) {
    if (task.carried_from_task_id !== loser.id) continue;
    const updated_at = new Date(Math.max(Date.now(), Date.parse(task.updated_at) + 1)).toISOString();
    await database.tasks.update(task.id, { carried_from_task_id: winnerId, updated_at });
    await enqueueOutbox(database, { userId: task.user_id, tableName: 'tasks', recordId: task.id, operation: task.deleted_at ? 'delete' : 'upsert', updatedAt: updated_at });
  }
  const runtime = await database.pomo_runtime_state.get(loser.id);
  if (runtime) {
    if (!await database.pomo_runtime_state.get(winnerId)) await database.pomo_runtime_state.put({ ...runtime, task_id: winnerId });
    await database.pomo_runtime_state.delete(loser.id);
  }
  const stretch = await database.stretch_runtime_state.get(loser.user_id);
  if (stretch) await database.stretch_runtime_state.update(stretch.id, { paused_task_ids: [...new Set(stretch.paused_task_ids.map(id => id === loser.id ? winnerId : id))] });
  await database.sync_outbox.where('[table_name+record_id]').equals(['tasks', loser.id]).delete();
  await database.tasks.delete(loser.id);
}

export async function applyRemoteRecord<T extends SyncTableName>(tableName: T, remote: SyncRecordMap[T], database: CadenceDB = db, sentRevision?: string): Promise<boolean> {
  const tables = tableName === 'tasks' && (remote as Task).recurring_rule_id
    ? [database.tasks, database.time_sessions, database.pomo_runtime_state, database.stretch_runtime_state, database.sync_outbox]
    : [database.table(tableName), database.sync_outbox];
  return database.transaction('rw', tables, async () => {
    if (await pendingReplace(remote.user_id, database)) return false;
    const key = getRecordId(tableName, remote);
    const table = database.table<Row, string>(tableName);
    const local = await table.get(key);
    if (local && local.user_id !== remote.user_id) throw new Error('Foreign account UUID');
    if (tableName === 'tasks') {
      const task = remote as Task;
      if (task.recurring_rule_id) {
        const duplicates = await database.tasks.where('[user_id+recurring_rule_id+logical_date]').equals([task.user_id, task.recurring_rule_id, task.logical_date]).toArray();
        for (const loser of duplicates.filter(t => t.id !== key)) {
          const pending = await database.sync_outbox.where('[table_name+record_id]').equals(['tasks', loser.id]).first();
          if (loser.deleted_at !== null && !pending) continue;
          await remapTask(loser, key, database);
          // Preserve newer local edits under the server's canonical UUID.
          if (Date.parse(loser.updated_at) > Date.parse(task.updated_at)) {
            await table.put({ ...loser, id: key });
            await enqueueOutbox(database, { userId: loser.user_id, tableName, recordId: key, operation: loser.deleted_at ? 'delete' : 'upsert', updatedAt: loser.updated_at });
          }
        }
      }
    }
    const current = await table.get(key);
    const pending = await database.sync_outbox.where('[table_name+record_id]').equals([tableName, key]).first();
    const serverWinsTie = !pending || (sentRevision !== undefined && pending.revision === sentRevision);
    if (!current || Date.parse(remote.updated_at) > Date.parse(current.updated_at) ||
      (serverWinsTie && remote.updated_at === current.updated_at && JSON.stringify(remote) !== JSON.stringify(current))) {
      await table.put(remote); return true;
    }
    return false;
  });
}

// Physical Realtime DELETE lacks a revision; it cannot safely remove newer local
// writes. Synced deletions arrive as normal UPDATE tombstones instead.
export async function applyRemoteDelete(_table: SyncTableName, _id: string, _database: CadenceDB = db): Promise<void> {}

async function ack(item: SyncOutboxItem, database: CadenceDB) {
  if (item.id === undefined) return;
  await database.transaction('rw', database.sync_outbox, async () => {
    const current = await database.sync_outbox.get(item.id!);
    if (current?.revision === item.revision && current.user_id === item.user_id && current.operation === item.operation && !current.replace) {
      await database.sync_outbox.delete(item.id!);
    }
  });
}

async function prepareReplace(userId: string, client: SyncClientLike, database: CadenceDB, options?: SyncOptions) {
  checkCurrent(options);
  const marker = await pendingReplace(userId, database);
  if (!marker?.replace) return;
  const remote = await Promise.all(SYNC_TABLE_ORDER.map(name => readRemoteTable(name, userId, client, options)));
  checkCurrent(options);
  await database.transaction('rw', database.tables, async () => {
    const current = marker.id === undefined ? undefined : await database.sync_outbox.get(marker.id);
    if (current?.revision !== marker.revision) return;
    const local = (await Promise.all(SYNC_TABLE_ORDER.map(name => database.table<Row, string>(name).where('user_id').equals(userId).toArray()))).flat();
    const maxTime = [...remote.flat(), ...local].reduce((max, r) => Math.max(max, Date.parse(r.updated_at)), Date.now());
    const stamp = new Date(maxTime + 1).toISOString();
    for (let i = 0; i < SYNC_TABLE_ORDER.length; i++) {
      const name = SYNC_TABLE_ORDER[i];
      const table = database.table<Row, string>(name);
      const keep = new Set(marker.replace!.ids[name] ?? []);
      for (const row of remote[i]) {
        const id = getRecordId(name, row);
        if (name === 'user_settings' || keep.has(id) || await table.get(id)) continue;
        await table.put({ ...row, deleted_at: stamp, updated_at: stamp } as Row);
      }
      for (const row of await table.where('user_id').equals(userId).toArray()) {
        const id = getRecordId(name, row);
        // Local writes made after Replace remain intentional. Rebase all retained
        // records/tombstones above the cloud snapshot, atomically with the queue.
        const next = { ...row, updated_at: stamp };
        await table.put(next);
        await enqueueOutbox(database, { userId, tableName: name, recordId: id, operation: 'deleted_at' in next && next.deleted_at ? 'delete' : 'upsert', updatedAt: stamp });
      }
    }
    await database.sync_outbox.update(marker.id!, { replace: undefined, revision: crypto.randomUUID() });
  });
}

async function pushRow(name: SyncTableName, row: Row, client: SyncClientLike, database: CadenceDB, revision: string, options?: SyncOptions) {
  checkCurrent(options);
  if (name === 'tasks' && client.rpc) {
    const result = await client.rpc('cadence_upsert_task', { record: row });
    checkCurrent(options);
    if (!result.error && result.data) {
      const winner = (Array.isArray(result.data) ? result.data[0] : result.data) as Task;
      const task = row as Task;
      if (winner.id !== task.id) {
        await database.transaction('rw', [database.tasks, database.time_sessions, database.pomo_runtime_state, database.stretch_runtime_state, database.sync_outbox], async () => {
          const latest = await database.tasks.get(task.id);
          if (latest?.user_id === winner.user_id) {
            await remapTask(latest, winner.id, database);
            await database.tasks.put({ ...latest, id: winner.id });
            await enqueueOutbox(database, { userId: latest.user_id, tableName: 'tasks', recordId: winner.id, operation: latest.deleted_at ? 'delete' : 'upsert', updatedAt: latest.updated_at });
          }
        });
      }
      await applyRemoteRecord('tasks', winner, database, revision);
    }
    return result.error;
  }
  const request = client.from(name).upsert(row, { onConflict: name === 'user_settings' ? 'user_id' : 'id' });
  const result = await (request.select ? request.select() : request);
  checkCurrent(options);
  if (!result.error && Array.isArray(result.data) && result.data[0]) {
    await applyRemoteRecord(name, result.data[0] as Row, database, revision);
  }
  return result.error;
}

async function flush(userId: string, client: SyncClientLike, database: CadenceDB, options?: SyncOptions): Promise<{ pushedCount: number }> {
  await prepareReplace(userId, client, database, options);
  let pushedCount = 0;
  const errors: string[] = [];
  for (const name of SYNC_TABLE_ORDER) {
    // Take a fresh snapshot per table: canonicalizing tasks can remap sessions.
    const items = (await database.sync_outbox.where('user_id').equals(userId).toArray()).filter(r => r.table_name === name).sort((a, b) => Number(b.operation === 'delete') - Number(a.operation === 'delete'));
    for (const item of items) {
      checkCurrent(options);
      const row = await database.table<Row, string>(name).get(item.record_id);
      if (!row || row.user_id !== userId) continue; // Never discard unverifiable writes.
      const error = await pushRow(name, row, client, database, item.revision, options);
      checkCurrent(options);
      if (error) {
        console.error('[Cadence Sync]', name, error);
        errors.push(`Sync upsert failed (${name}): ${error.message}`); continue;
      }
      await ack(item, database);
      pushedCount++;
    }
  }
  if (errors.length) throw new Error(errors.join('; '));
  return { pushedCount };
}
export async function flushOutbox(userId: string, client: SyncClientLike | null = supabase as unknown as SyncClientLike | null, database: CadenceDB = db, options?: SyncOptions) {
  return client ? locked(userId, database, () => flush(userId, client, database, options)) : { pushedCount: 0 };
}
async function pull(userId: string, client: SyncClientLike, database: CadenceDB, options?: SyncOptions) {
  await prepareReplace(userId, client, database, options);
  let appliedCount = 0;
  let latest: string | null = null;
  for (const name of SYNC_TABLE_ORDER) {
    for (const row of await readRemoteTable(name, userId, client, options)) {
      checkCurrent(options);
      if (await applyRemoteRecord(name, row, database)) appliedCount++;
      if (!latest || Date.parse(row.updated_at) > Date.parse(latest)) latest = row.updated_at;
    }
  }
  if (latest) setLastSyncedAt(userId, latest);
  return { appliedCount };
}
export async function pullRemoteChanges(userId: string, client: SyncClientLike | null = supabase as unknown as SyncClientLike | null, database: CadenceDB = db, options?: SyncOptions) {
  return client ? locked(userId, database, () => pull(userId, client, database, options)) : { appliedCount: 0 };
}
async function reconcile(userId: string, client: SyncClientLike, database: CadenceDB, options?: SyncOptions) {
  for (const name of SYNC_TABLE_ORDER) {
    const remote = await readRemoteTable(name, userId, client, options);
    const byId = new Map(remote.map(row => [getRecordId(name, row), row]));
    for (const row of await database.table<Row, string>(name).where('user_id').equals(userId).toArray()) {
      checkCurrent(options);
      if (row.updated_at === DEFAULT_SEED_UPDATED_AT && remote.length) continue;
      const cloud = byId.get(getRecordId(name, row));
      if (!cloud || Date.parse(row.updated_at) > Date.parse(cloud.updated_at)) {
        await enqueueOutbox(database, { userId, tableName: name, recordId: getRecordId(name, row), operation: 'deleted_at' in row && row.deleted_at ? 'delete' : 'upsert', updatedAt: row.updated_at });
      }
    }
  }
  return flush(userId, client, database, options);
}
export async function reconcileLocalToRemote(userId: string, client: SyncClientLike | null = supabase as unknown as SyncClientLike | null, database: CadenceDB = db) {
  return client ? locked(userId, database, () => reconcile(userId, client, database)) : { pushedCount: 0 };
}
export function syncAll(userId: string, client: SyncClientLike | null = supabase as unknown as SyncClientLike | null, database: CadenceDB = db, options?: SyncOptions): Promise<void> {
  if (!client) return Promise.resolve();
  let runs = syncRuns.get(database);
  if (!runs) { runs = new Map(); syncRuns.set(database, runs); }
  const key = `${userId}/${Boolean(options?.skipPull)}`;
  const active = runs.get(key);
  if (active && active.client === client && !active.finished && (!active.options?.isCurrent || active.options.isCurrent())) {
    active.fullSync ||= Boolean(options?.fullSync);
    return active.promise;
  }
  const run: SyncRun = { fullSync: Boolean(options?.fullSync), finished: false, client, options, promise: Promise.resolve() };
  run.promise = locked(userId, database, async () => {
    try {
      checkCurrent(options);
      if (!options?.skipPull) await pull(userId, client, database, options);
      await flush(userId, client, database, options);
      if (run.fullSync) await reconcile(userId, client, database, options);
    } finally { run.finished = true; }
  }).finally(() => { if (runs.get(key) === run) runs.delete(key); });
  runs.set(key, run);
  return run.promise;
}

export function subscribeRealtimeChanges(
  userId: string,
  onApplied?: (tableName: SyncTableName) => void,
  client: SupabaseClient | null = supabase,
  database: CadenceDB = db,
  isCurrent: () => boolean = () => true,
): () => void {
  if (!client) {
    return () => {};
  }

  const channel = client.channel(`cadence-sync-${userId}`);

  for (const tableName of SYNC_TABLE_ORDER) {
    channel.on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: tableName,
        filter: `user_id=eq.${userId}`,
      },
      async (payload) => {
        if (!isCurrent()) return;
        if (payload.eventType === 'DELETE') {
          const oldRecord = payload.old as Record<string, unknown> | null;
          const id =
            tableName === 'user_settings'
              ? (oldRecord?.user_id as string | undefined)
              : (oldRecord?.id as string | undefined);
          if (id) {
            await applyRemoteDelete(tableName, id, database);
            onApplied?.(tableName);
          }
          return;
        }

        if (payload.new) {
          const applied = await applyRemoteRecord(
            tableName,
            payload.new as SyncRecordMap[typeof tableName],
            database,
          );
          if (applied) {
            onApplied?.(tableName);
          }
        }
      },
    );
  }

  channel.subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}
