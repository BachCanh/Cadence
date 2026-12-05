import type { TimeSession, TimerMode } from '../../types/models';
import { splitSessionAcrossCutoffs } from '../../utils/logicalDate';
import { type CadenceDB, db } from '../dexie';
import { enqueueOutbox } from './outbox';
import { assertTimeSession } from '../../engines/backupValidation';
import { isValidSessionRange } from '../../utils/validation';

export interface AddManualSessionInput {
  taskId: string;
  startedAt: Date | string;
  endedAt: Date | string;
  mode?: TimerMode;
}

export interface UpdateManualSessionPatch {
  startedAt?: Date | string;
  endedAt?: Date | string;
  mode?: TimerMode;
}

export async function listSessionsByTask(
  taskId: string,
  database: CadenceDB = db,
): Promise<TimeSession[]> {
  const rows = await database.time_sessions
    .where('task_id')
    .equals(taskId)
    .toArray();
  return rows
    .filter((s) => s.deleted_at === null)
    .sort((a, b) => a.started_at.localeCompare(b.started_at));
}

export async function listSessionsByDate(
  userId: string,
  logicalDate: string,
  database: CadenceDB = db,
): Promise<TimeSession[]> {
  const rows = await database.time_sessions
    .where('[user_id+logical_date]')
    .equals([userId, logicalDate])
    .toArray();
  return rows
    .filter((s) => s.deleted_at === null)
    .sort((a, b) => a.started_at.localeCompare(b.started_at));
}

export async function getActiveSessionForTask(
  taskId: string,
  database: CadenceDB = db,
): Promise<TimeSession | undefined> {
  const rows = await database.time_sessions
    .where('task_id')
    .equals(taskId)
    .toArray();
  return rows.find((s) => s.deleted_at === null && s.ended_at === null);
}

export async function listActiveSessions(
  userId: string,
  database: CadenceDB = db,
): Promise<TimeSession[]> {
  const rows = await database.time_sessions
    .where('user_id')
    .equals(userId)
    .toArray();
  return rows.filter((s) => s.deleted_at === null && s.ended_at === null);
}

/**
 * Adds a manual time session (`is_manual = true`), automatically splitting it
 * across `day_cutoff_minutes` boundaries if needed.
 */
export async function addManualSession(
  userId: string,
  input: AddManualSessionInput,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<TimeSession[]> {
  return database.transaction(
    'rw',
    [database.tasks, database.user_settings, database.time_sessions, database.sync_outbox],
    async () => {
      const task = await database.tasks.get(input.taskId);
      if (!task || task.user_id !== userId || task.deleted_at !== null || !isValidSessionRange(input.startedAt, input.endedAt)) return [];
      const settings = await database.user_settings.get(userId);
      const cutoffMinutes = settings?.day_cutoff_minutes ?? 0;

      const segments = splitSessionAcrossCutoffs(
        input.startedAt,
        input.endedAt,
        cutoffMinutes,
      );

      if (segments.length === 0) {
        return [];
      }

      const mode: TimerMode = input.mode ?? 'stopwatch';
      const created: TimeSession[] = segments.map((seg) => ({
        id: crypto.randomUUID(),
        user_id: userId,
        task_id: input.taskId,
        logical_date: seg.logical_date,
        started_at: seg.started_at,
        ended_at: seg.ended_at,
        duration_sec: seg.duration_sec,
        mode,
        pomo_state: null,
        is_manual: true,
        updated_at: nowIso,
        deleted_at: null,
      }));

      created.forEach(assertTimeSession);
      await database.time_sessions.bulkAdd(created);
      for (const session of created) {
        await enqueueOutbox(database, {
          userId,
          tableName: 'time_sessions',
          recordId: session.id,
          operation: 'upsert',
          updatedAt: nowIso,
        });
      }

      return created;
    },
  );
}

/**
 * Updates an existing session manually (`is_manual = true`), re-splitting across
 * `day_cutoff_minutes` if the edited range crosses a cutoff boundary.
 */
export async function updateManualSession(
  sessionId: string,
  patch: UpdateManualSessionPatch,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<TimeSession[]> {
  return database.transaction(
    'rw',
    [database.tasks, database.user_settings, database.time_sessions, database.sync_outbox],
    async () => {
      const existing = await database.time_sessions.get(sessionId);
      if (!existing || existing.deleted_at !== null) {
        return [];
      }

      const settings = await database.user_settings.get(existing.user_id);
      const cutoffMinutes = settings?.day_cutoff_minutes ?? 0;

      const nextStart = patch.startedAt ?? existing.started_at;
      const nextEnd = patch.endedAt ?? existing.ended_at;
      const parent = await database.tasks.get(existing.task_id);
      if (!nextEnd || !parent || parent.user_id !== existing.user_id || !isValidSessionRange(nextStart, nextEnd)) {
        return [];
      }

      const segments = splitSessionAcrossCutoffs(
        nextStart,
        nextEnd,
        cutoffMinutes,
      );
      if (segments.length === 0) {
        return [];
      }

      const mode = patch.mode ?? existing.mode;
      const [first, ...rest] = segments;

      const updatedFirst: TimeSession = {
        ...existing,
        logical_date: first.logical_date,
        started_at: first.started_at,
        ended_at: first.ended_at,
        duration_sec: first.duration_sec,
        mode,
        pomo_state: mode === 'stopwatch' ? null : existing.pomo_state,
        is_manual: true,
        updated_at: nowIso,
      };

      assertTimeSession(updatedFirst);
      await database.time_sessions.put(updatedFirst);
      await enqueueOutbox(database, {
        userId: existing.user_id,
        tableName: 'time_sessions',
        recordId: updatedFirst.id,
        operation: 'upsert',
        updatedAt: nowIso,
      });

      const results: TimeSession[] = [updatedFirst];

      if (rest.length > 0) {
        const extraSessions: TimeSession[] = rest.map((seg) => ({
          id: crypto.randomUUID(),
          user_id: existing.user_id,
          task_id: existing.task_id,
          logical_date: seg.logical_date,
          started_at: seg.started_at,
          ended_at: seg.ended_at,
          duration_sec: seg.duration_sec,
          mode,
          pomo_state: null,
          is_manual: true,
          updated_at: nowIso,
          deleted_at: null,
        }));

        await database.time_sessions.bulkAdd(extraSessions);
        for (const s of extraSessions) {
          await enqueueOutbox(database, {
            userId: existing.user_id,
            tableName: 'time_sessions',
            recordId: s.id,
            operation: 'upsert',
            updatedAt: nowIso,
          });
        }
        results.push(...extraSessions);
      }

      return results;
    },
  );
}

export async function softDeleteSession(
  sessionId: string,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<boolean> {
  return database.transaction(
    'rw',
    [database.time_sessions, database.sync_outbox],
    async () => {
      const existing = await database.time_sessions.get(sessionId);
      if (!existing || existing.deleted_at !== null) {
        return false;
      }

      await database.time_sessions.update(sessionId, {
        deleted_at: nowIso,
        updated_at: nowIso,
      });

      await enqueueOutbox(database, {
        userId: existing.user_id,
        tableName: 'time_sessions',
        recordId: sessionId,
        operation: 'delete',
        updatedAt: nowIso,
      });

      return true;
    },
  );
}
