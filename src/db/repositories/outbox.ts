import {
  LOCAL_GUEST_USER_ID,
  type SyncOperation,
  type SyncTableName,
} from '../../types/models';
import type { CadenceDB } from '../dexie';

export interface EnqueueOutboxInput {
  userId: string;
  tableName: SyncTableName;
  recordId: string;
  operation: SyncOperation;
  updatedAt: string;
}

type OutboxEnqueuedListener = (userId: string) => void;
const outboxListeners = new Set<OutboxEnqueuedListener>();

export function subscribeOutboxEnqueued(
  listener: OutboxEnqueuedListener,
): () => void {
  outboxListeners.add(listener);
  return () => {
    outboxListeners.delete(listener);
  };
}

export async function enqueueOutbox(
  database: CadenceDB,
  input: EnqueueOutboxInput,
): Promise<void> {
  if (input.userId === LOCAL_GUEST_USER_ID) {
    return;
  }

  await database.transaction('rw', database.sync_outbox, async () => {
    const existing = await database.sync_outbox
      .where('[table_name+record_id]')
      .equals([input.tableName, input.recordId])
      .first();

    if (existing && existing.id !== undefined) {
      if (input.updatedAt >= existing.updated_at) {
        await database.sync_outbox.update(existing.id, {
          user_id: input.userId,
          revision: crypto.randomUUID(),
          operation: input.operation,
          updated_at: input.updatedAt,
        });
      }
      return;
    }

    await database.sync_outbox.add({
      user_id: input.userId,
      revision: crypto.randomUUID(),
      table_name: input.tableName,
      record_id: input.recordId,
      operation: input.operation,
      updated_at: input.updatedAt,
    });
  });

  for (const listener of outboxListeners) {
    listener(input.userId);
  }
}

export async function restoreSoftDeletedRecord(
  tableName: 'tasks' | 'time_sessions' | 'tags' | 'recurring_rules',
  recordId: string,
  database: CadenceDB,
): Promise<void> {
  const nowIso = new Date().toISOString();
  const table = database[tableName];
  await database.transaction('rw', table, database.sync_outbox, async () => {
    const existing = await table.get(recordId);
    if (!existing) return;
    await table.update(recordId, {
      deleted_at: null,
      updated_at: nowIso,
    } as never);
    await enqueueOutbox(database, {
      userId: existing.user_id,
      tableName,
      recordId,
      operation: 'upsert',
      updatedAt: nowIso,
    });
  });
}
