import { assertBackupPayload } from './backupValidation';
import { createDefaultUserSettings } from '../db/seed';
import type { SyncTableName, SyncOutboxItem } from '../types/models';
import { type CadenceDB, db } from '../db/dexie';
import { enqueueOutbox } from '../db/repositories/outbox';
import type {
  RecurringRule,
  StretchLog,
  Tag,
  Task,
  TimeSession,
  UserSettings,
} from '../types/models';

export const UTF8_BOM = '\uFEFF';
export const BACKUP_SCHEMA_VERSION = 1;

export interface CadenceBackupPayload {
  schema_version: 1;
  exported_at: string;
  settings: UserSettings | null;
  tags: Tag[];
  recurring_rules: RecurringRule[];
  tasks: Task[];
  time_sessions: TimeSession[];
  stretch_logs: StretchLog[];
}

export type BackupValidationResult =
  | { valid: true; data: CadenceBackupPayload }
  | { valid: false; error: string };

export type ImportMode = 'merge' | 'replace';

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  const raw = String(value);
  const str = typeof value === 'string' && /^[\s\u0000-\u001f]*[=+@-]/u.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return `${UTF8_BOM}${lines.join('\r\n')}`;
}

export async function exportTasksCsv(
  userId: string,
  database: CadenceDB = db,
): Promise<string> {
  const tasks = (await database.tasks.where('user_id').equals(userId).toArray())
    .filter((t) => t.deleted_at === null)
    .sort((a, b) => a.logical_date.localeCompare(b.logical_date));

  const headers = [
    'id',
    'logical_date',
    'title',
    'status',
    'priority',
    'target_duration_sec',
    'scheduled_time',
    'is_deadline',
    'is_overtime',
    'carry_over_count',
    'previous_logged_sec',
    'completed_at',
    'notes',
  ];

  const rows = tasks.map((t) => [
    t.id,
    t.logical_date,
    t.title,
    t.status,
    t.priority,
    t.target_duration_sec,
    t.scheduled_time,
    t.is_deadline,
    t.is_overtime,
    t.carry_over_count,
    t.previous_logged_sec,
    t.completed_at,
    t.notes,
  ]);

  return toCsv(headers, rows);
}

export async function exportSessionsCsv(
  userId: string,
  database: CadenceDB = db,
): Promise<string> {
  const sessions = (
    await database.time_sessions.where('user_id').equals(userId).toArray()
  )
    .filter((s) => s.deleted_at === null)
    .sort((a, b) => a.started_at.localeCompare(b.started_at));

  const headers = [
    'id',
    'task_id',
    'logical_date',
    'started_at',
    'ended_at',
    'duration_sec',
    'mode',
    'is_manual',
  ];

  const rows = sessions.map((s) => [
    s.id,
    s.task_id,
    s.logical_date,
    s.started_at,
    s.ended_at,
    s.duration_sec,
    s.mode,
    s.is_manual,
  ]);

  return toCsv(headers, rows);
}

export async function exportStretchLogsCsv(
  userId: string,
  database: CadenceDB = db,
): Promise<string> {
  const logs = (
    await database.stretch_logs.where('user_id').equals(userId).toArray()
  )
    .filter((l) => l.deleted_at === null)
    .sort((a, b) => a.triggered_at.localeCompare(b.triggered_at));

  const headers = [
    'id',
    'logical_date',
    'triggered_at',
    'action',
    'break_duration_sec',
  ];

  const rows = logs.map((l) => [
    l.id,
    l.logical_date,
    l.triggered_at,
    l.action,
    l.break_duration_sec,
  ]);

  return toCsv(headers, rows);
}

export async function exportBackupJson(
  userId: string,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<CadenceBackupPayload> {
  const [settings, tags, recurringRules, tasks, timeSessions, stretchLogs] =
    await Promise.all([
      database.user_settings.get(userId),
      database.tags.where('user_id').equals(userId).toArray(),
      database.recurring_rules.where('user_id').equals(userId).toArray(),
      database.tasks.where('user_id').equals(userId).toArray(),
      database.time_sessions.where('user_id').equals(userId).toArray(),
      database.stretch_logs.where('user_id').equals(userId).toArray(),
    ]);

  return {
    schema_version: BACKUP_SCHEMA_VERSION,
    exported_at: nowIso,
    settings: settings ?? null,
    tags,
    recurring_rules: recurringRules,
    tasks,
    time_sessions: timeSessions,
    stretch_logs: stretchLogs,
  };
}

export function validateBackupJson(input: unknown): BackupValidationResult {
  let parsed: unknown = input;
  if (typeof input === 'string') {
    try { parsed = JSON.parse(input); }
    catch { return { valid: false, error: 'Invalid JSON syntax' }; }
  }
  try {
    assertBackupPayload(parsed);
    return { valid: true, data: structuredClone(parsed) };
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : 'Invalid backup' };
  }
}

const RECORD_TABLES = ['tags', 'recurring_rules', 'tasks', 'time_sessions', 'stretch_logs'] as const;
type BackupRecord = Tag | RecurringRule | Task | TimeSession | StretchLog;

export async function importBackupJson(
  userId: string,
  payload: unknown,
  mode: ImportMode,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  const validation = validateBackupJson(payload);
  if (!validation.valid) throw new Error(validation.error);
  if (mode !== 'merge' && mode !== 'replace') throw new Error('Invalid import mode');
  const data = validation.data;
  await database.transaction('rw', database.tables, async () => {
    // Validate ownership for the whole graph BEFORE any mutation (including Replace).
    for (const name of RECORD_TABLES) {
      for (const row of data[name]) {
        const existing = await database.table<BackupRecord, string>(name).get(row.id);
        if (existing && existing.user_id !== userId) throw new Error(`Foreign account UUID: ${name}.${row.id}`);
      }
    }
    const oldRows = await Promise.all(RECORD_TABLES.map(name =>
      database.table<BackupRecord, string>(name).where('user_id').equals(userId).toArray()));
    const revisionTime = new Date(Math.max(Date.parse(nowIso), ...oldRows.flat().map(r => Date.parse(r.updated_at) + 1),
      ...RECORD_TABLES.flatMap(name => data[name].map(r => Date.parse(r.updated_at) + 1)))).toISOString();
    const ids: Partial<Record<SyncTableName, string[]>> = {};
    for (let i = 0; i < RECORD_TABLES.length; i++) {
      const name = RECORD_TABLES[i];
      const table = database.table<BackupRecord, string>(name);
      ids[name] = data[name].map(r => r.id);
      if (mode === 'replace') {
        const keep = new Set(ids[name]);
        for (const row of oldRows[i]) {
          if (!keep.has(row.id)) {
            await table.put({ ...row, deleted_at: revisionTime, updated_at: revisionTime });
            await enqueueOutbox(database, { userId, tableName: name, recordId: row.id, operation: 'delete', updatedAt: revisionTime });
          }
        }
      }
      for (const row of data[name]) {
        const existing = await table.get(row.id);
        if (mode === 'replace' || !existing || Date.parse(row.updated_at) > Date.parse(existing.updated_at)) {
          const next = { ...row, user_id: userId, ...(mode === 'replace' ? { updated_at: revisionTime } : {}) };
          await table.put(next);
          await enqueueOutbox(database, { userId, tableName: name, recordId: row.id,
            operation: next.deleted_at ? 'delete' : 'upsert', updatedAt: next.updated_at });
        }
      }
    }
    const settings = data.settings ?? (mode === 'replace' ? createDefaultUserSettings(userId, revisionTime) : null);
    if (settings) {
      const existing = await database.user_settings.get(userId);
      if (mode === 'replace' || !existing || Date.parse(settings.updated_at) > Date.parse(existing.updated_at)) {
        const next = { ...settings, user_id: userId, ...(mode === 'replace' ? { updated_at: revisionTime } : {}) };
        await database.user_settings.put(next);
        await enqueueOutbox(database, { userId, tableName: 'user_settings', recordId: userId, operation: 'upsert', updatedAt: next.updated_at });
      }
    }
    if (mode === 'replace') {
      await database.pomo_runtime_state.where('user_id').equals(userId).delete();
      await database.stretch_runtime_state.where('user_id').equals(userId).delete();
      // Retain device preferences, but never replay alarms for the replaced work graph.
      const audio = await database.audio_runtime_state.get(userId);
      if (audio) await database.audio_runtime_state.put({ ...audio, alarms: [], lease: null });
      // Durable offline intent: enumerate even cloud-only IDs before the next pull.
      const marker = await database.sync_outbox.where('[table_name+record_id]').equals(['user_settings', userId]).first();
      if (marker?.id !== undefined) {
        await database.sync_outbox.update(marker.id, { replace: { ids }, revision: crypto.randomUUID() } satisfies Partial<SyncOutboxItem>);
      }
    }
  });
}
