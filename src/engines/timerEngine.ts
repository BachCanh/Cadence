import { sessionElapsedSec } from '../utils/sessionElapsed';
import { type CadenceDB, db } from '../db/dexie';
import { enqueueOutbox } from '../db/repositories/outbox';
import { dismissAlarms, enqueueAlarm } from '../db/repositories/audioRepo';
import type {
  PomoRuntimeState,
  Task,
  TimeSession,
  TimerMode,
} from '../types/models';
import {
  getLogicalDate,
  splitSessionAcrossCutoffs,
} from '../utils/logicalDate';

export interface StartTimerInput {
  taskId: string;
  mode?: TimerMode;
  now?: Date | string;
  database?: CadenceDB;
}

export interface StartTimerResult {
  task: Task;
  session: TimeSession;
  pomoState: PomoRuntimeState | null;
}

export interface PauseTimerInput {
  taskId: string;
  now?: Date | string;
  database?: CadenceDB;
}

export type TimerTickEvent =
  | 'none'
  | 'target_reached'
  | 'pomo_work_completed'
  | 'pomo_break_completed';

export interface EvaluateTimerTickResult {
  event: TimerTickEvent;
  task?: Task;
  sessions?: TimeSession[];
  pomoState?: PomoRuntimeState | null;
}

export interface PomodoroBreakResolution {
  shouldResetStretch: boolean;
}

function toDate(value?: Date | string): Date {
  if (value === undefined) return new Date();
  return value instanceof Date ? new Date(value.getTime()) : new Date(value);
}

async function closeActiveSessionInTx(
  database: CadenceDB,
  activeSession: TimeSession,
  endDate: Date,
  cutoffMinutes: number,
  nowIso: string,
): Promise<TimeSession[]> {
  const segments = splitSessionAcrossCutoffs(
    activeSession.started_at,
    endDate,
    cutoffMinutes,
  );

  if (segments.length === 0) {
    const closedZero: TimeSession = {
      ...activeSession,
      ended_at: endDate.toISOString(),
      duration_sec: 0,
      updated_at: nowIso,
    };
    await database.time_sessions.put(closedZero);
    await enqueueOutbox(database, {
      userId: activeSession.user_id,
      tableName: 'time_sessions',
      recordId: closedZero.id,
      operation: 'upsert',
      updatedAt: nowIso,
    });
    return [closedZero];
  }

  const [first, ...rest] = segments;
  const updatedFirst: TimeSession = {
    ...activeSession,
    logical_date: first.logical_date,
    started_at: first.started_at,
    ended_at: first.ended_at,
    duration_sec: first.duration_sec,
    updated_at: nowIso,
  };

  await database.time_sessions.put(updatedFirst);
  await enqueueOutbox(database, {
    userId: activeSession.user_id,
    tableName: 'time_sessions',
    recordId: updatedFirst.id,
    operation: 'upsert',
    updatedAt: nowIso,
  });

  const saved: TimeSession[] = [updatedFirst];

  if (rest.length > 0) {
    const splitSessions: TimeSession[] = rest.map((seg) => ({
      id: crypto.randomUUID(),
      user_id: activeSession.user_id,
      task_id: activeSession.task_id,
      logical_date: seg.logical_date,
      started_at: seg.started_at,
      ended_at: seg.ended_at,
      duration_sec: seg.duration_sec,
      mode: activeSession.mode,
      pomo_state: activeSession.pomo_state,
      is_manual: false,
      updated_at: nowIso,
      deleted_at: null,
    }));

    await database.time_sessions.bulkAdd(splitSessions);
    for (const s of splitSessions) {
      await enqueueOutbox(database, {
        userId: activeSession.user_id,
        tableName: 'time_sessions',
        recordId: s.id,
        operation: 'upsert',
        updatedAt: nowIso,
      });
    }
    saved.push(...splitSessions);
  }

  return saved;
}

/**
 * Starts a Stopwatch or Pomodoro timer for a task. Supports multiple tasks running in parallel.
 * Follows Spec Patch v1.1 for Overtime transitions and local-only `pomo_runtime_state`.
 */
export async function startTimer(
  input: StartTimerInput,
): Promise<StartTimerResult> {
  const database = input.database ?? db;
  const mode: TimerMode = input.mode ?? 'stopwatch';
  const nowDate = toDate(input.now);
  const nowIso = nowDate.toISOString();

  return database.transaction(
    'rw',
    [
      database.tasks,
      database.time_sessions,
      database.user_settings,
      database.pomo_runtime_state,
      database.sync_outbox,
      database.audio_runtime_state,
    ],
    async () => {
      const task = await database.tasks.get(input.taskId);
      if (!task || task.deleted_at !== null) {
        throw new Error(`Task not found: ${input.taskId}`);
      }

      await dismissAlarms(task.user_id, { taskId: task.id }, database, nowDate.getTime());

      const taskSessions = (
        await database.time_sessions
          .where('task_id')
          .equals(input.taskId)
          .toArray()
      ).filter((s) => s.deleted_at === null);

      const existingActive = taskSessions.find((s) => s.ended_at === null);
      if (existingActive) {
        const existingPomo =
          (await database.pomo_runtime_state.get(input.taskId)) ?? null;
        return { task, session: existingActive, pomoState: existingPomo };
      }

      const settings = await database.user_settings.get(task.user_id);
      const cutoffMinutes = settings?.day_cutoff_minutes ?? 0;
      const pomoWorkSec = (settings?.pomo_work_min ?? 25) * 60;

      const closedElapsedSec = taskSessions
        .filter((s) => s.ended_at !== null)
        .reduce((sum, s) => sum + s.duration_sec, 0);

      const reachedTargetBefore =
        task.target_duration_sec !== null &&
        closedElapsedSec >= task.target_duration_sec;

      const nextIsOvertime =
        task.is_overtime ||
        (task.status === 'completed' && reachedTargetBefore) ||
        reachedTargetBefore;

      const updatedTask: Task = {
        ...task,
        status: 'in_progress',
        completed_at: null,
        is_overtime: nextIsOvertime,
        updated_at: nowIso,
      };

      await database.tasks.put(updatedTask);
      await enqueueOutbox(database, {
        userId: task.user_id,
        tableName: 'tasks',
        recordId: task.id,
        operation: 'upsert',
        updatedAt: nowIso,
      });

      let pomoSessionState: TimeSession['pomo_state'] = null;
      let pomoRuntime: PomoRuntimeState | null = null;

      if (mode === 'pomodoro') {
        const maxCycle = taskSessions.reduce((max, s) => {
          const c = s.pomo_state?.cycle ?? 0;
          return c > max ? c : max;
        }, 0);
        const nextCycle = maxCycle + 1;

        pomoSessionState = {
          cycle: nextCycle,
          work_target_sec: pomoWorkSec,
        };

        pomoRuntime = {
          task_id: task.id,
          user_id: task.user_id,
          phase: 'work',
          cycle: nextCycle,
          phase_started_at: nowIso,
          phase_target_sec: pomoWorkSec,
          updated_at: nowIso,
        };
        await database.pomo_runtime_state.put(pomoRuntime);
      }

      const newSession: TimeSession = {
        id: crypto.randomUUID(),
        user_id: task.user_id,
        task_id: task.id,
        logical_date: getLogicalDate(nowDate, cutoffMinutes),
        started_at: nowIso,
        ended_at: null,
        duration_sec: 0,
        mode,
        pomo_state: pomoSessionState,
        is_manual: false,
        updated_at: nowIso,
        deleted_at: null,
      };

      await database.time_sessions.add(newSession);
      await enqueueOutbox(database, {
        userId: task.user_id,
        tableName: 'time_sessions',
        recordId: newSession.id,
        operation: 'upsert',
        updatedAt: nowIso,
      });

      return {
        task: updatedTask,
        session: newSession,
        pomoState: pomoRuntime,
      };
    },
  );
}

/**
 * Pauses the active timer for a task, closing its open session and splitting
 * across `day_cutoff_minutes` if necessary.
 */
export async function pauseTimer(
  input: PauseTimerInput,
): Promise<TimeSession[]> {
  const database = input.database ?? db;
  const nowDate = toDate(input.now);
  await evaluateTimerTick(input.taskId, nowDate, database);
  const nowIso = nowDate.toISOString();

  return database.transaction(
    'rw',
    [
      database.time_sessions,
      database.user_settings,
      database.pomo_runtime_state,
      database.sync_outbox,
    ],
    async () => {
      const taskSessions = await database.time_sessions
        .where('task_id')
        .equals(input.taskId)
        .toArray();

      const active = taskSessions.find(
        (s) => s.deleted_at === null && s.ended_at === null,
      );
      if (!active) {
        return [];
      }

      const settings = await database.user_settings.get(active.user_id);
      const cutoffMinutes = settings?.day_cutoff_minutes ?? 0;

      const saved = await closeActiveSessionInTx(
        database,
        active,
        nowDate,
        cutoffMinutes,
        nowIso,
      );

      const pomoState = await database.pomo_runtime_state.get(input.taskId);
      if (pomoState && pomoState.phase === 'work') {
        await database.pomo_runtime_state.delete(input.taskId);
      }

      return saved;
    },
  );
}

/**
 * Drift-free elapsed work seconds for a task:
 * sum(closed sessions) + floor((now - active.started_at) / 1000).
 * Pomodoro break time is never stored in `time_sessions` and never counted here.
 */
export async function getTaskElapsedSec(
  taskId: string,
  now: Date | string = new Date(),
  database: CadenceDB = db,
): Promise<number> {
  const nowMs = toDate(now).getTime();
  const rows = await database.time_sessions
    .where('task_id')
    .equals(taskId)
    .toArray();

  return rows.filter(s => s.deleted_at === null).reduce((total, s) => total + sessionElapsedSec(s, nowMs), 0);
}

/**
 * Deterministic tick evaluation for a task's timer/Pomodoro state:
 * - Auto-completes the task the first time it reaches `target_duration_sec` (never if `is_overtime === true`).
 * - Transitions Pomodoro work -> short_break / long_break in `pomo_runtime_state` (no break row in `time_sessions`).
 * - Signals when a Pomodoro break finishes.
 */
export async function evaluateTimerTick(
  taskId: string,
  now: Date | string = new Date(),
  database: CadenceDB = db,
  userId?: string,
): Promise<EvaluateTimerTickResult> {
  const nowDate = toDate(now);
  const nowMs = nowDate.getTime();
  const nowIso = nowDate.toISOString();
  const snapshot = await database.tasks.get(taskId);
  if (!snapshot || snapshot.deleted_at !== null || (userId !== undefined && snapshot.user_id !== userId)) {
    return { event: 'none' };
  }
  const settings = await database.user_settings.get(snapshot.user_id);
  const cutoffMinutes = settings?.day_cutoff_minutes ?? 0;

  return database.transaction(
    'rw',
    [
      database.tasks,
      database.time_sessions,
      database.pomo_runtime_state,
      database.sync_outbox,
      database.audio_runtime_state,
    ],
    async () => {
      const task = await database.tasks.get(taskId);
      if (!task || task.user_id !== snapshot.user_id || (userId !== undefined && task.user_id !== userId) || task.deleted_at !== null) {
        return { event: 'none' };
      }

      const taskSessions = (
        await database.time_sessions.where('task_id').equals(taskId).toArray()
      ).filter((s) => s.deleted_at === null);

      const active = taskSessions.find((s) => s.ended_at === null);
      if (active) {
        const startedMs = Date.parse(active.started_at);
        const closedElapsedSec = taskSessions
          .filter((s) => s.ended_at !== null)
          .reduce((sum, s) => sum + s.duration_sec, 0);
        const activeElapsedSec = Math.max(
          0,
          Math.floor((nowMs - startedMs) / 1000),
        );
        const workLimitSec = active.mode === 'pomodoro' && active.pomo_state
          ? active.pomo_state.work_target_sec : Infinity;
        const totalElapsedSec = closedElapsedSec + Math.min(activeElapsedSec, workLimitSec);

        // 1. Auto-complete check (first time only — never when is_overtime === true)
        if (
          task.target_duration_sec !== null &&
          !task.is_overtime &&
          task.status !== 'completed' &&
          totalElapsedSec >= task.target_duration_sec
        ) {
          const remainingNeededSec = Math.max(
            0,
            task.target_duration_sec - closedElapsedSec,
          );
          const closeAt = new Date(
            Math.min(nowMs, startedMs + remainingNeededSec * 1000),
          );

          const sessions = await closeActiveSessionInTx(
            database,
            active,
            closeAt,
            cutoffMinutes,
            nowIso,
          );

          const updatedTask: Task = {
            ...task,
            status: 'completed',
            completed_at: closeAt.toISOString(),
            updated_at: nowIso,
          };

          await database.tasks.put(updatedTask);
          await enqueueOutbox(database, {
            userId: task.user_id,
            tableName: 'tasks',
            recordId: task.id,
            operation: 'upsert',
            updatedAt: nowIso,
          });

          await database.pomo_runtime_state.delete(taskId);

          await enqueueAlarm(database, task.user_id, {
            id: `target/${active.id}`, kind: 'target_reached', task_id: taskId,
            message: `Đã đạt mục tiêu: ${task.title}`, created_at: nowMs,
          });

          return {
            event: 'target_reached',
            task: updatedTask,
            sessions,
            pomoState: null,
          };
        }

        // 2. Pomodoro work -> break transition
        if (active.mode === 'pomodoro' && active.pomo_state !== null) {
          const { cycle, work_target_sec } = active.pomo_state;
          if (activeElapsedSec >= work_target_sec) {
            const closeAt = new Date(
              Math.min(nowMs, startedMs + work_target_sec * 1000),
            );
            const sessions = await closeActiveSessionInTx(
              database,
              active,
              closeAt,
              cutoffMinutes,
              nowIso,
            );

            const cyclesBeforeLong = settings?.pomo_cycles_before_long ?? 4;
            const shortBreakMin = settings?.pomo_short_break_min ?? 5;
            const longBreakMin = settings?.pomo_long_break_min ?? 15;

            const isLongBreak = cycle % cyclesBeforeLong === 0;
            const nextPomoState: PomoRuntimeState = {
              task_id: taskId,
              user_id: task.user_id,
              phase: isLongBreak ? 'long_break' : 'short_break',
              cycle,
              phase_started_at: closeAt.toISOString(),
              phase_target_sec: (isLongBreak ? longBreakMin : shortBreakMin) * 60,
              updated_at: nowIso,
            };

            await database.pomo_runtime_state.put(nextPomoState);

            await enqueueAlarm(database, task.user_id, {
              id: `pomo-work/${active.id}`, kind: 'pomo_work_completed', task_id: taskId,
              message: `Đến giờ ${isLongBreak ? 'nghỉ dài' : 'nghỉ ngắn'}: ${task.title}`, created_at: nowMs,
            });

            return {
              event: 'pomo_work_completed',
              task,
              sessions,
              pomoState: nextPomoState,
            };
          }
        }

        const currentPomo =
          (await database.pomo_runtime_state.get(taskId)) ?? null;
        return { event: 'none', task, pomoState: currentPomo };
      }

      // 3. No active work session: check if a Pomodoro break has completed
      const pomoState = await database.pomo_runtime_state.get(taskId);
      if (
        pomoState &&
        (pomoState.phase === 'short_break' || pomoState.phase === 'long_break')
      ) {
        const breakElapsed = Math.max(
          0,
          Math.floor((nowMs - Date.parse(pomoState.phase_started_at)) / 1000),
        );
        if (breakElapsed >= pomoState.phase_target_sec && !pomoState.break_notified_at) {
          await database.pomo_runtime_state.update(taskId, { break_notified_at: nowIso });
          await enqueueAlarm(database, task.user_id, {
            id: `pomo-break/${taskId}/${pomoState.phase_started_at}`, kind: 'pomo_break_completed', task_id: taskId,
            message: `Hết giờ nghỉ Pomodoro: ${task.title}`, created_at: nowMs,
          });
          return {
            event: 'pomo_break_completed',
            task,
            pomoState,
          };
        }
      }

      return { event: 'none', task, pomoState: pomoState ?? null };
    },
  );
}

/**
 * Skips an ongoing Pomodoro break. Does NOT trigger Stretch Break reset.
 */
export async function skipPomodoroBreak(
  taskId: string,
  database: CadenceDB = db,
): Promise<PomodoroBreakResolution> {
  await database.transaction('rw', [database.tasks, database.pomo_runtime_state, database.audio_runtime_state], async () => {
    const task = await database.tasks.get(taskId);
    await database.pomo_runtime_state.delete(taskId);
    if (task) await dismissAlarms(task.user_id, { taskId }, database);
  });
  return { shouldResetStretch: false };
}

/**
 * Completes a Pomodoro break normally. Signals Stretch Break Engine to reset.
 */
export async function completePomodoroBreak(
  taskId: string,
  database: CadenceDB = db,
  now: Date | string = new Date(),
): Promise<PomodoroBreakResolution> {
  return database.transaction('rw', [database.tasks, database.pomo_runtime_state, database.audio_runtime_state], async () => {
    const existing = await database.pomo_runtime_state.get(taskId);
    const wasBreak =
      existing !== undefined &&
      (existing.phase === 'short_break' || existing.phase === 'long_break') &&
      toDate(now).getTime() >= Date.parse(existing.phase_started_at) + existing.phase_target_sec * 1000;

    if (wasBreak) {
      await database.pomo_runtime_state.delete(taskId);
      const task = await database.tasks.get(taskId);
      if (task) await dismissAlarms(task.user_id, { taskId }, database, toDate(now).getTime());
    }

    return { shouldResetStretch: wasBreak };
  });
}
