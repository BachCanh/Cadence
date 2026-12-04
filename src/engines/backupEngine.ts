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
  const str = String(value);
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

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateBackupJson(input: unknown): BackupValidationResult {
  let parsed: unknown = input;
  if (typeof input === 'string') {
    try {
      parsed = JSON.parse(input);
    } catch {
      return { valid: false, error: 'Invalid JSON syntax' };
    }
  }

  if (!isObjectRecord(parsed)) {
    return { valid: false, error: 'Backup root must be an object' };
  }

  if (parsed.schema_version !== BACKUP_SCHEMA_VERSION) {
    return {
      valid: false,
      error: `Unsupported schema_version: ${String(parsed.schema_version)}`,
    };
  }

  if (typeof parsed.exported_at !== 'string') {
    return { valid: false, error: 'Missing or invalid exported_at timestamp' };
  }

  if (parsed.settings !== null && !isObjectRecord(parsed.settings)) {
    return { valid: false, error: 'Invalid settings object' };
  }

  const requiredArrays = [
    'tags',
    'recurring_rules',
    'tasks',
    'time_sessions',
    'stretch_logs',
  ] as const;

  for (const key of requiredArrays) {
    if (!Array.isArray(parsed[key])) {
      return { valid: false, error: `Missing or invalid array: ${key}` };
    }
  }

  return {
    valid: true,
    data: parsed as unknown as CadenceBackupPayload,
  };
}

export async function importBackupJson(
  userId: string,
  payload: unknown,
  mode: ImportMode,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  const validation = validateBackupJson(payload);
  if (!validation.valid) {
    throw new Error(validation.error);
  }
  const data = validation.data;

  await database.transaction(
    'rw',
    [
      database.user_settings,
      database.tags,
      database.recurring_rules,
      database.tasks,
      database.time_sessions,
      database.stretch_logs,
      database.sync_outbox,
    ],
    async () => {
      if (mode === 'replace') {
        await Promise.all([
          database.user_settings.where('user_id').equals(userId).delete(),
          database.tags.where('user_id').equals(userId).delete(),
          database.recurring_rules.where('user_id').equals(userId).delete(),
          database.tasks.where('user_id').equals(userId).delete(),
          database.time_sessions.where('user_id').equals(userId).delete(),
          database.stretch_logs.where('user_id').equals(userId).delete(),
        ]);

        if (data.settings) {
          const s: UserSettings = {
            ...data.settings,
            user_id: userId,
            updated_at: nowIso,
          };
          await database.user_settings.put(s);
          await enqueueOutbox(database, {
            userId,
            tableName: 'user_settings',
            recordId: userId,
            operation: 'upsert',
            updatedAt: nowIso,
          });
        }

        const tags = data.tags.map((t) => ({ ...t, user_id: userId }));
        const rules = data.recurring_rules.map((r) => ({ ...r, user_id: userId }));
        const tasks = data.tasks.map((t) => ({ ...t, user_id: userId }));
        const sessions = data.time_sessions.map((s) => ({ ...s, user_id: userId }));
        const logs = data.stretch_logs.map((l) => ({ ...l, user_id: userId }));

        if (tags.length) await database.tags.bulkPut(tags);
        if (rules.length) await database.recurring_rules.bulkPut(rules);
        if (tasks.length) await database.tasks.bulkPut(tasks);
        if (sessions.length) await database.time_sessions.bulkPut(sessions);
        if (logs.length) await database.stretch_logs.bulkPut(logs);

        for (const t of tags) {
          await enqueueOutbox(database, {
            userId,
            tableName: 'tags',
            recordId: t.id,
            operation: t.deleted_at ? 'delete' : 'upsert',
            updatedAt: t.updated_at,
          });
        }
        for (const r of rules) {
          await enqueueOutbox(database, {
            userId,
            tableName: 'recurring_rules',
            recordId: r.id,
            operation: r.deleted_at ? 'delete' : 'upsert',
            updatedAt: r.updated_at,
          });
        }
        for (const t of tasks) {
          await enqueueOutbox(database, {
            userId,
            tableName: 'tasks',
            recordId: t.id,
            operation: t.deleted_at ? 'delete' : 'upsert',
            updatedAt: t.updated_at,
          });
        }
        for (const s of sessions) {
          await enqueueOutbox(database, {
            userId,
            tableName: 'time_sessions',
            recordId: s.id,
            operation: s.deleted_at ? 'delete' : 'upsert',
            updatedAt: s.updated_at,
          });
        }
        for (const l of logs) {
          await enqueueOutbox(database, {
            userId,
            tableName: 'stretch_logs',
            recordId: l.id,
            operation: l.deleted_at ? 'delete' : 'upsert',
            updatedAt: l.updated_at,
          });
        }
        return;
      }

      // Merge mode: LWW by updated_at for settings/tags/recurring_rules/tasks;
      // Append-only / UUID merge for time_sessions & stretch_logs.
      if (data.settings) {
        const existing = await database.user_settings.get(userId);
        if (!existing || data.settings.updated_at > existing.updated_at) {
          const merged: UserSettings = { ...data.settings, user_id: userId };
          await database.user_settings.put(merged);
          await enqueueOutbox(database, {
            userId,
            tableName: 'user_settings',
            recordId: userId,
            operation: 'upsert',
            updatedAt: merged.updated_at,
          });
        }
      }

      for (const item of data.tags) {
        const existing = await database.tags.get(item.id);
        if (!existing || item.updated_at > existing.updated_at) {
          const next = { ...item, user_id: userId };
          await database.tags.put(next);
          await enqueueOutbox(database, {
            userId,
            tableName: 'tags',
            recordId: next.id,
            operation: next.deleted_at ? 'delete' : 'upsert',
            updatedAt: next.updated_at,
          });
        }
      }

      for (const item of data.recurring_rules) {
        const existing = await database.recurring_rules.get(item.id);
        if (!existing || item.updated_at > existing.updated_at) {
          const next = { ...item, user_id: userId };
          await database.recurring_rules.put(next);
          await enqueueOutbox(database, {
            userId,
            tableName: 'recurring_rules',
            recordId: next.id,
            operation: next.deleted_at ? 'delete' : 'upsert',
            updatedAt: next.updated_at,
          });
        }
      }

      for (const item of data.tasks) {
        const existing = await database.tasks.get(item.id);
        if (!existing || item.updated_at > existing.updated_at) {
          const next = { ...item, user_id: userId };
          await database.tasks.put(next);
          await enqueueOutbox(database, {
            userId,
            tableName: 'tasks',
            recordId: next.id,
            operation: next.deleted_at ? 'delete' : 'upsert',
            updatedAt: next.updated_at,
          });
        }
      }

      for (const item of data.time_sessions) {
        const existing = await database.time_sessions.get(item.id);
        if (!existing || item.updated_at > existing.updated_at) {
          const next = { ...item, user_id: userId };
          await database.time_sessions.put(next);
          await enqueueOutbox(database, {
            userId,
            tableName: 'time_sessions',
            recordId: next.id,
            operation: next.deleted_at ? 'delete' : 'upsert',
            updatedAt: next.updated_at,
          });
        }
      }

      for (const item of data.stretch_logs) {
        const existing = await database.stretch_logs.get(item.id);
        if (!existing || item.updated_at > existing.updated_at) {
          const next = { ...item, user_id: userId };
          await database.stretch_logs.put(next);
          await enqueueOutbox(database, {
            userId,
            tableName: 'stretch_logs',
            recordId: next.id,
            operation: next.deleted_at ? 'delete' : 'upsert',
            updatedAt: next.updated_at,
          });
        }
      }
    },
  );
}
