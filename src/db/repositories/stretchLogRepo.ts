import type { StretchAction, StretchLog } from '../../types/models';
import { type CadenceDB, db } from '../dexie';
import { enqueueOutbox } from './outbox';

export interface CreateStretchLogInput {
  id?: string;
  logical_date: string;
  triggered_at: string;
  action: StretchAction;
  break_duration_sec: number;
}

export async function createStretchLog(
  userId: string,
  input: CreateStretchLogInput,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<StretchLog> {
  const log: StretchLog = {
    id: input.id ?? crypto.randomUUID(),
    user_id: userId,
    logical_date: input.logical_date,
    triggered_at: input.triggered_at,
    action: input.action,
    break_duration_sec: Math.max(0, Math.floor(input.break_duration_sec)),
    updated_at: nowIso,
    deleted_at: null,
  };

  await database.transaction(
    'rw',
    [database.stretch_logs, database.sync_outbox],
    async () => {
      await database.stretch_logs.add(log);
      await enqueueOutbox(database, {
        userId,
        tableName: 'stretch_logs',
        recordId: log.id,
        operation: 'upsert',
        updatedAt: nowIso,
      });
    },
  );

  return log;
}

export async function listStretchLogsByDateRange(
  userId: string,
  startLogicalDate: string,
  endLogicalDate: string,
  database: CadenceDB = db,
): Promise<StretchLog[]> {
  const rows = await database.stretch_logs
    .where('[user_id+logical_date]')
    .between([userId, startLogicalDate], [userId, endLogicalDate], true, true)
    .toArray();

  return rows
    .filter((l) => l.deleted_at === null)
    .sort((a, b) => a.triggered_at.localeCompare(b.triggered_at));
}
