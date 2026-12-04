import type { SupabaseClient } from '@supabase/supabase-js';
import { type CadenceDB, db } from '../db/dexie';
import { DEFAULT_SEED_UPDATED_AT } from '../db/seed';
import type {
  RecurringRule,
  StretchLog,
  SyncTableName,
  Tag,
  Task,
  TimeSession,
  UserSettings,
} from '../types/models';
import { supabase } from './supabaseClient';

export const SYNC_TABLE_ORDER: readonly SyncTableName[] = [
  'user_settings',
  'tags',
  'recurring_rules',
  'tasks',
  'time_sessions',
  'stretch_logs',
] as const;

type SyncRecordMap = {
  user_settings: UserSettings;
  tags: Tag;
  recurring_rules: RecurringRule;
  tasks: Task;
  time_sessions: TimeSession;
  stretch_logs: StretchLog;
};

export interface SyncClientLike {
  from: (table: string) => {
    upsert: (
      values: unknown,
      options?: { onConflict?: string },
    ) => Promise<{ error: { message: string } | null }>;
    delete: () => {
      eq: (col: string, val: string) => Promise<{ error: { message: string } | null }>;
    };
    select: (columns?: string) => {
      eq: (col: string, val: string) => PromiseLike<{
        data: unknown[] | null;
        error: { message: string } | null;
      }> & {
        gte: (
          col2: string,
          val2: string,
        ) => Promise<{ data: unknown[] | null; error: { message: string } | null }>;
      };
    };
  };
  channel?: SupabaseClient['channel'];
  removeChannel?: SupabaseClient['removeChannel'];
}

const LAST_SYNCED_KEY_PREFIX = 'cadence_last_synced_at_';
const syncLocks = new Map<string, Promise<void>>();
const LWW_TABLES = new Set<SyncTableName>([
  'user_settings',
  'tags',
  'recurring_rules',
  'tasks',
]);

export function getLastSyncedAt(userId: string): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    return window.localStorage.getItem(`${LAST_SYNCED_KEY_PREFIX}${userId}`);
  } catch {
    return null;
  }
}

export function setLastSyncedAt(userId: string, iso: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(`${LAST_SYNCED_KEY_PREFIX}${userId}`, iso);
  } catch {
    // Ignore storage quota errors
  }
}

function getRecordId(tableName: SyncTableName, record: SyncRecordMap[SyncTableName]): string {
  if (tableName === 'user_settings') {
    return (record as UserSettings).user_id;
  }
  return (record as Exclude<SyncRecordMap[SyncTableName], UserSettings>).id;
}

/**
 * Applies a remote record into IndexedDB without writing to `sync_outbox`
 * (prevents infinite sync loops).
 * - LWW (`remote.updated_at > local.updated_at`) for user_settings, tags, recurring_rules, tasks
 * - Append-only / UUID merge (`remote.updated_at > local.updated_at` if exists) for time_sessions, stretch_logs
 */
export async function applyRemoteRecord<T extends SyncTableName>(
  tableName: T,
  remote: SyncRecordMap[T],
  database: CadenceDB = db,
): Promise<boolean> {
  const key = getRecordId(tableName, remote);

  return database.transaction('rw', [database.table(tableName)], async () => {
    const table = database.table<SyncRecordMap[T], string>(tableName);
    const local = await table.get(key);

    if (!local) {
      await table.put(remote);
      return true;
    }

    const remoteTime = Date.parse(remote.updated_at);
    const localTime = Date.parse(local.updated_at);

    if (remoteTime > localTime) {
      await table.put(remote);
      return true;
    }

    return false;
  });
}

export async function applyRemoteDelete(
  tableName: SyncTableName,
  recordId: string,
  database: CadenceDB = db,
): Promise<void> {
  await database.table(tableName).delete(recordId);
}

/**
 * Pushes pending `sync_outbox` items to Supabase in dependency order:
 * user_settings -> tags -> recurring_rules -> tasks -> time_sessions -> stretch_logs.
 * Deletes outbox entries only after successful remote push.
 */
export async function flushOutbox(
  userId: string,
  client: SyncClientLike | null = supabase as unknown as SyncClientLike | null,
  database: CadenceDB = db,
): Promise<{ pushedCount: number }> {
  if (!client) {
    return { pushedCount: 0 };
  }

  const allItems = await database.sync_outbox.toArray();
  if (allItems.length === 0) {
    return { pushedCount: 0 };
  }

  let pushedCount = 0;
  const errors: string[] = [];

  for (const tableName of SYNC_TABLE_ORDER) {
    const items = allItems.filter((item) => item.table_name === tableName);
    if (items.length === 0) continue;

    for (const item of items) {
      if (item.operation === 'delete') {
        const pkCol = tableName === 'user_settings' ? 'user_id' : 'id';
        const { error } = await client
          .from(tableName)
          .delete()
          .eq(pkCol, item.record_id);

        if (error) {
          console.error('[Cadence Sync]', tableName, error);
          errors.push(`Sync delete failed (${tableName}): ${error.message}`);
          continue;
        }
      } else {
        const record = await database.table(tableName).get(item.record_id);
        if (!record) {
          if (item.id !== undefined) {
            await database.sync_outbox.delete(item.id);
          }
          continue;
        }
        if (record.user_id !== userId) {
          continue;
        }

        const onConflict = tableName === 'user_settings' ? 'user_id' : 'id';
        const { error } = await client
          .from(tableName)
          .upsert(record, { onConflict });

        if (error) {
          console.error('[Cadence Sync]', tableName, error);
          errors.push(`Sync upsert failed (${tableName}): ${error.message}`);
          continue;
        }
      }

      if (item.id !== undefined) {
        await database.sync_outbox.delete(item.id);
      }
      pushedCount += 1;
    }
  }

  if (errors.length > 0) {
    throw new Error(errors.join('; '));
  }

  return { pushedCount };
}

/**
 * Pulls remote changes from Supabase for `userId` (full or incremental via `last_synced_at`)
 * and applies them using Spec v1.1 merge rules.
 */
export async function pullRemoteChanges(
  userId: string,
  client: SyncClientLike | null = supabase as unknown as SyncClientLike | null,
  database: CadenceDB = db,
  options?: { fullSync?: boolean },
): Promise<{ appliedCount: number }> {
  if (!client) {
    return { appliedCount: 0 };
  }

  const since = options?.fullSync ? null : getLastSyncedAt(userId);
  let appliedCount = 0;

  for (const tableName of SYNC_TABLE_ORDER) {
    const query = client.from(tableName).select('*').eq('user_id', userId);
    const { data, error } = since
      ? await query.gte('updated_at', since)
      : await query;

    if (error) {
      console.error('[Cadence Sync]', tableName, error);
      throw new Error(`Sync pull failed (${tableName}): ${error.message}`);
    }

    if (data && data.length > 0) {
      for (const row of data) {
        const applied = await applyRemoteRecord(
          tableName,
          row as SyncRecordMap[typeof tableName],
          database,
        );
        if (applied) appliedCount += 1;
      }
    }
  }

  setLastSyncedAt(userId, new Date().toISOString());
  return { appliedCount };
}

/**
 * Reconciles all local records belonging to `userId` against Supabase,
 * pushing any missing or newer local records that were missed by `sync_outbox`.
 */
export async function reconcileLocalToRemote(
  userId: string,
  client: SyncClientLike | null = supabase as unknown as SyncClientLike | null,
  database: CadenceDB = db,
): Promise<{ pushedCount: number }> {
  if (!client) {
    return { pushedCount: 0 };
  }

  let pushedCount = 0;
  const errors: string[] = [];

  for (const tableName of SYNC_TABLE_ORDER) {
    let localRecords: SyncRecordMap[typeof tableName][];
    if (tableName === 'user_settings') {
      const settings = await database.user_settings.get(userId);
      localRecords = settings ? [settings] : [];
    } else {
      localRecords = (await database
        .table(tableName)
        .where('user_id')
        .equals(userId)
        .toArray()) as SyncRecordMap[typeof tableName][];
    }

    if (localRecords.length === 0) {
      continue;
    }

    const { data, error } = await client
      .from(tableName)
      .select('*')
      .eq('user_id', userId);

    if (error) {
      console.error('[Cadence Sync]', tableName, error);
      errors.push(`Sync reconcile fetch failed (${tableName}): ${error.message}`);
      continue;
    }

    const remoteById = new Map<string, SyncRecordMap[typeof tableName]>();
    if (data) {
      for (const row of data) {
        const typedRow = row as SyncRecordMap[typeof tableName];
        remoteById.set(getRecordId(tableName, typedRow), typedRow);
      }
    }
    const remoteHasData = remoteById.size > 0;

    for (const local of localRecords) {
      const key = getRecordId(tableName, local);
      const remote = remoteById.get(key);

      if (
        LWW_TABLES.has(tableName) &&
        local.updated_at === DEFAULT_SEED_UPDATED_AT &&
        remoteHasData
      ) {
        continue;
      }

      const shouldPush =
        !remote ||
        Date.parse(local.updated_at) > Date.parse(remote.updated_at);

      if (!shouldPush) {
        continue;
      }

      const onConflict = tableName === 'user_settings' ? 'user_id' : 'id';
      const { error: upsertError } = await client
        .from(tableName)
        .upsert(local, { onConflict });

      if (upsertError) {
        console.error('[Cadence Sync]', tableName, upsertError);
        errors.push(
          `Sync reconcile upsert failed (${tableName}): ${upsertError.message}`,
        );
        continue;
      }

      pushedCount += 1;

      const outboxEntry = await database.sync_outbox
        .where('[table_name+record_id]')
        .equals([tableName, key])
        .first();
      if (
        outboxEntry &&
        outboxEntry.id !== undefined &&
        outboxEntry.updated_at <= local.updated_at
      ) {
        await database.sync_outbox.delete(outboxEntry.id);
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(errors.join('; '));
  }

  return { pushedCount };
}

/**
 * Runs bidirectional sync (pull then flush outbox, plus full reconcile when `fullSync` is set)
 * with a per-user concurrency lock.
 */
export async function syncAll(
  userId: string,
  client: SyncClientLike | null = supabase as unknown as SyncClientLike | null,
  database: CadenceDB = db,
  options?: { fullSync?: boolean },
): Promise<void> {
  if (!client) return;

  const existing = syncLocks.get(userId);
  if (existing) {
    return existing;
  }

  const run = (async () => {
    await pullRemoteChanges(userId, client, database, options);
    await flushOutbox(userId, client, database);
    if (options?.fullSync) {
      await reconcileLocalToRemote(userId, client, database);
    }
  })().finally(() => {
    syncLocks.delete(userId);
  });

  syncLocks.set(userId, run);
  return run;
}

/**
 * Subscribes to Supabase Realtime postgres_changes on all 6 synced tables
 * for `userId`. Returns an unsubscribe function.
 */
export function subscribeRealtimeChanges(
  userId: string,
  onApplied?: (tableName: SyncTableName) => void,
  client: SupabaseClient | null = supabase,
  database: CadenceDB = db,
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
