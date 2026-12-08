import { type CadenceDB, db } from '../db/dexie';
import { listActiveSessions, listSessionsByTask } from '../db/repositories/sessionRepo';
import { createStretchLog } from '../db/repositories/stretchLogRepo';
import { dismissAlarms, enqueueAlarm } from '../db/repositories/audioRepo';
import { LOCAL_GUEST_USER_ID, type StretchRuntimeState, type TimerMode } from '../types/models';
import { getLogicalDate } from '../utils/logicalDate';
import { pauseTimer, startTimer } from './timerEngine';

export type StretchTickEvent = 'none' | 'stretch_prompt' | 'stretch_break_completed';

export interface EvaluateStretchTickResult {
  event: StretchTickEvent;
  state: StretchRuntimeState;
}

export interface ResumeStretchResult {
  state: StretchRuntimeState;
  resumedTaskIds: string[];
}

function toDate(value?: Date | string): Date {
  if (value === undefined) return new Date();
  return value instanceof Date ? new Date(value.getTime()) : new Date(value);
}

export function createInitialStretchRuntimeState(
  nowIso: string = new Date().toISOString(),
  userId: string = LOCAL_GUEST_USER_ID,
): StretchRuntimeState {
  return {
    id: userId,
    user_id: userId,
    status: 'idle',
    accumulated_active_sec: 0,
    last_tick_at: null,
    idle_since: null,
    snooze_until: null,
    break_started_at: null,
    break_target_sec: null,
    paused_task_ids: [],
    scheduled_alert_receipts: [],
    updated_at: nowIso,
  };
}

export async function getStretchRuntimeState(
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
  userId: string = LOCAL_GUEST_USER_ID,
): Promise<StretchRuntimeState> {
  const existing = await database.stretch_runtime_state.get(userId);
  return existing ?? createInitialStretchRuntimeState(nowIso, userId);
}

async function saveStretchState(database: CadenceDB, next: StretchRuntimeState): Promise<void> {
  const previous = await database.stretch_runtime_state.get(next.id);
  const content = (row: StretchRuntimeState) => JSON.stringify(Object.entries(row).filter(([key]) => key !== 'updated_at').sort(([a], [b]) => a.localeCompare(b)));
  if (!previous || content(previous) !== content(next)) await database.stretch_runtime_state.put(next);
}

/**
 * Evaluates continuous sitting time (Union Time 1x across all active timers),
 * idle reset, snooze wakeups, and resting break countdown completion.
 * Runs independently of the 100% daily task completion rule (works during Overtime).
 */
export async function evaluateStretchTick(
  userId: string,
  now: Date | string = new Date(),
  database: CadenceDB = db,
): Promise<EvaluateStretchTickResult> {
  const nowDate = toDate(now);
  const nowMs = nowDate.getTime();
  const nowIso = nowDate.toISOString();
  const settings = await database.user_settings.get(userId);
  const stretchEnabled = settings?.stretch_enabled ?? true;
  const intervalSec = (settings?.stretch_interval_min ?? 60) * 60;
  const idleResetSec = (settings?.stretch_idle_reset_min ?? 5) * 60;
  const cutoffMinutes = settings?.day_cutoff_minutes ?? 0;
  const snapshot = await getStretchRuntimeState(database, nowIso, userId);
  if (!stretchEnabled || snapshot.status === 'prompting' || snapshot.status === 'ready_to_resume' ||
      (snapshot.status === 'resting' && snapshot.break_started_at !== null && snapshot.break_target_sec !== null &&
       nowMs - Date.parse(snapshot.break_started_at) < snapshot.break_target_sec * 1000)) {
    return { event: 'none', state: snapshot };
  }

  return database.transaction('rw', [database.time_sessions, database.stretch_runtime_state, database.stretch_logs, database.sync_outbox, database.audio_runtime_state], async () => {

    let state = await getStretchRuntimeState(database, nowIso, userId);

    if (!stretchEnabled) {
      return { event: 'none', state };
    }

    // 1. Resting countdown completion check
    if (state.status === 'resting') {
      if (state.break_started_at !== null && state.break_target_sec !== null) {
        const elapsedBreakSec = Math.max(
          0,
          Math.floor((nowMs - Date.parse(state.break_started_at)) / 1000),
        );
        if (elapsedBreakSec >= state.break_target_sec) {
          await enqueueAlarm(database, userId, {
            id: `stretch-end/${state.break_started_at}`, kind: 'stretch_break_completed', task_id: null,
            message: 'Hết giờ nghỉ giãn cơ — sẵn sàng quay lại làm việc', created_at: nowMs,
          });
          await createStretchLog(
            userId,
            {
              logical_date: getLogicalDate(nowDate, cutoffMinutes),
              triggered_at: state.break_started_at,
              action: 'completed',
              break_duration_sec: state.break_target_sec,
            },
            database,
            nowIso,
          );

          state = {
            ...state,
            status: 'ready_to_resume',
            accumulated_active_sec: 0,
            last_tick_at: null,
            idle_since: null,
            snooze_until: null,
            break_started_at: null,
            break_target_sec: null,
            updated_at: nowIso,
          };
          await saveStretchState(database, state);
          return { event: 'stretch_break_completed', state };
        }
      }
      return { event: 'none', state };
    }

    // 2. Waiting on user modal interaction
    if (state.status === 'prompting' || state.status === 'ready_to_resume') {
      return { event: 'none', state };
    }

    // 3. Union Time tracking across all active sessions
    const activeSessions = await listActiveSessions(userId, database);
    const hasActiveTimer = activeSessions.length > 0;

    if (hasActiveTimer) {
      const anchorMs =
        state.last_tick_at !== null
          ? Date.parse(state.last_tick_at)
          : Math.min(...activeSessions.map((s) => Date.parse(s.started_at)));

      const deltaSec = Math.max(0, Math.floor((nowMs - anchorMs) / 1000));
      const nextAccumulated = state.accumulated_active_sec + deltaSec;

      const shouldTrigger =
        state.snooze_until !== null
          ? nowMs >= Date.parse(state.snooze_until)
          : nextAccumulated >= intervalSec;

      if (shouldTrigger) {
        await enqueueAlarm(database, userId, {
          id: `stretch-prompt/${nowIso}`, kind: 'stretch_prompt', task_id: null,
          message: 'Đã đến lúc đứng dậy giãn cơ', created_at: nowMs,
        });
        state = {
          ...state,
          status: 'prompting',
          accumulated_active_sec: nextAccumulated,
          last_tick_at: new Date(anchorMs + deltaSec * 1000).toISOString(),
          idle_since: null,
          snooze_until: null,
          updated_at: nowIso,
        };
        await saveStretchState(database, state);
        return { event: 'stretch_prompt', state };
      }

      state = {
        ...state,
        status: 'tracking',
        accumulated_active_sec: nextAccumulated,
        last_tick_at: new Date(anchorMs + deltaSec * 1000).toISOString(),
        idle_since: null,
        updated_at: nowIso,
      };
      await saveStretchState(database, state);
      return { event: 'none', state };
    }

    // 4. No active timers: track idle duration & reset if > stretch_idle_reset_min
    const idleSince = state.idle_since ?? nowIso;
    const idleElapsedSec = Math.max(
      0,
      Math.floor((nowMs - Date.parse(idleSince)) / 1000),
    );

    if (idleElapsedSec > idleResetSec) {
      state = {
        ...state,
        status: 'idle',
        accumulated_active_sec: 0,
        last_tick_at: null,
        idle_since: null,
        snooze_until: null,
        updated_at: nowIso,
      };
    } else {
      state = {
        ...state,
        status: 'idle',
        last_tick_at: null,
        idle_since: idleSince,
        updated_at: nowIso,
      };
    }

    await saveStretchState(database, state);
    return { event: 'none', state };
  });
}

/**
 * Reset rule #2: called only when a Pomodoro break finishes completely (not skipped).
 */
export async function handlePomodoroBreakCompleted(
  userId: string,
  now: Date | string = new Date(),
  database: CadenceDB = db,
): Promise<StretchRuntimeState> {
  const nowIso = toDate(now).toISOString();

  return database.transaction('rw', database.stretch_runtime_state, async () => {
    const state = await getStretchRuntimeState(database, nowIso, userId);

    const next: StretchRuntimeState = {
      ...state,
      status: state.status === 'resting' ? state.status : 'idle',
      accumulated_active_sec: 0,
      last_tick_at: nowIso,
      idle_since: null,
      snooze_until: null,
      updated_at: nowIso,
    };

    await saveStretchState(database, next);
    return next;
  });
}

/**
 * Reset rule #4: user confirms "Đã giãn cơ xong" without pausing active timers.
 */
export async function markQuickStretchDone(
  userId: string,
  now: Date | string = new Date(),
  database: CadenceDB = db,
): Promise<StretchRuntimeState> {
  const nowDate = toDate(now);
  const nowIso = nowDate.toISOString();
  const settings = await database.user_settings.get(userId);
  const cutoffMinutes = settings?.day_cutoff_minutes ?? 0;

  return database.transaction('rw', [database.audio_runtime_state, database.stretch_runtime_state, database.time_sessions, database.stretch_logs, database.sync_outbox], async () => {

    await dismissAlarms(userId, { stretch: true }, database, nowDate.getTime());

    await createStretchLog(
      userId,
      {
        logical_date: getLogicalDate(nowDate, cutoffMinutes),
        triggered_at: nowIso,
        action: 'quick_done',
        break_duration_sec: 0,
      },
      database,
      nowIso,
    );

    const activeSessions = await listActiveSessions(userId, database);
    const hasActive = activeSessions.length > 0;

    const previous = await getStretchRuntimeState(database, nowIso, userId);
    const next: StretchRuntimeState = {
      ...previous,
      id: userId,
      user_id: userId,
      status: hasActive ? 'tracking' : 'idle',
      accumulated_active_sec: 0,
      last_tick_at: hasActive ? nowIso : null,
      idle_since: null,
      snooze_until: null,
      break_started_at: null,
      break_target_sec: null,
      paused_task_ids: [],
      updated_at: nowIso,
    };

    await saveStretchState(database, next);
    return next;
  });
}

/**
 * Auto-pauses all currently running tasks into `paused_task_ids` and enters `'resting'`.
 */
export async function startStretchBreak(
  userId: string,
  now: Date | string = new Date(),
  database: CadenceDB = db,
): Promise<StretchRuntimeState> {
  const nowDate = toDate(now);
  const nowIso = nowDate.toISOString();

  return database.transaction('rw', [database.tasks, database.time_sessions, database.user_settings, database.pomo_runtime_state, database.sync_outbox, database.audio_runtime_state, database.stretch_runtime_state], async () => {

    await dismissAlarms(userId, { stretch: true }, database, nowDate.getTime());

    const settings = await database.user_settings.get(userId);
    const breakTargetSec = (settings?.stretch_duration_min ?? 3) * 60;

    const state = await getStretchRuntimeState(database, nowIso, userId);
    if (state.status === 'resting' || state.status === 'ready_to_resume') return state;

    const activeSessions = await listActiveSessions(userId, database);
    const pausedTaskIds = Array.from(new Set(activeSessions.map((s) => s.task_id)));

    for (const taskId of pausedTaskIds) {
      await pauseTimer({ taskId, now: nowDate, database });
    }


    const next: StretchRuntimeState = {
      ...state,
      status: 'resting',
      last_tick_at: null,
      idle_since: null,
      snooze_until: null,
      break_started_at: nowIso,
      break_target_sec: breakTargetSec,
      paused_task_ids: pausedTaskIds,
      updated_at: nowIso,
    };

    await saveStretchState(database, next);
    return next;
  });
}

/**
 * Resumes eligible tasks from `paused_task_ids`.
 * If called early while `'resting'`, logs actual break seconds and resets the counter.
 */
export async function resumeFromStretchBreak(
  userId: string,
  now: Date | string = new Date(),
  database: CadenceDB = db,
): Promise<ResumeStretchResult> {
  const nowDate = toDate(now);
  const nowMs = nowDate.getTime();
  const nowIso = nowDate.toISOString();

  return database.transaction('rw', [database.tasks, database.time_sessions, database.user_settings, database.pomo_runtime_state, database.sync_outbox, database.audio_runtime_state, database.stretch_runtime_state, database.stretch_logs], async () => {

    await dismissAlarms(userId, { stretch: true }, database, nowDate.getTime());

    const settings = await database.user_settings.get(userId);
    const cutoffMinutes = settings?.day_cutoff_minutes ?? 0;

    const state = await getStretchRuntimeState(database, nowIso, userId);
    if (state.status !== 'resting' && state.status !== 'ready_to_resume') return { state, resumedTaskIds: [] };
    let nextAccumulated = state.accumulated_active_sec;

    if (state.status === 'resting') {
      const actualBreakSec =
        state.break_started_at !== null
          ? Math.max(0, Math.floor((nowMs - Date.parse(state.break_started_at)) / 1000))
          : 0;

      await createStretchLog(
        userId,
        {
          logical_date: getLogicalDate(nowDate, cutoffMinutes),
          triggered_at: state.break_started_at ?? nowIso,
          action: 'completed',
          break_duration_sec: actualBreakSec,
        },
        database,
        nowIso,
      );
      nextAccumulated = 0;
    }

    const resumedTaskIds: string[] = [];
    for (const taskId of state.paused_task_ids) {
      const task = await database.tasks.get(taskId);
      if (!task || task.user_id !== userId || task.deleted_at !== null || task.status === 'completed') {
        continue;
      }

      const prevSessions = await listSessionsByTask(taskId, database);
      const lastMode: TimerMode =
        prevSessions.length > 0
          ? prevSessions[prevSessions.length - 1].mode
          : 'stopwatch';

      await startTimer({
        taskId,
        mode: lastMode,
        now: nowDate,
        database,
      });
      resumedTaskIds.push(taskId);
    }

    const hasResumed = resumedTaskIds.length > 0;
    const previous = await getStretchRuntimeState(database, nowIso, userId);
    const next: StretchRuntimeState = {
      ...previous,
      id: userId,
      user_id: userId,
      status: hasResumed ? 'tracking' : 'idle',
      accumulated_active_sec: nextAccumulated,
      last_tick_at: hasResumed ? nowIso : null,
      idle_since: null,
      snooze_until: null,
      break_started_at: null,
      break_target_sec: null,
      paused_task_ids: [],
      updated_at: nowIso,
    };

    await saveStretchState(database, next);
    return { state: next, resumedTaskIds };
  });
}

/**
 * Closes the stretch break modal without resuming paused tasks.
 */
export async function closeStretchWithoutResume(
  userId: string,
  now: Date | string = new Date(),
  database: CadenceDB = db,
): Promise<StretchRuntimeState> {
  const nowIso = toDate(now).toISOString();

  return database.transaction('rw', [database.audio_runtime_state, database.stretch_runtime_state], async () => {
    await dismissAlarms(userId, { stretch: true }, database, Date.parse(nowIso));
    const state = await getStretchRuntimeState(database, nowIso, userId);

    const next: StretchRuntimeState = {
      ...state,
      status: 'idle',
      last_tick_at: null,
      break_started_at: null,
      break_target_sec: null,
      paused_task_ids: [],
      updated_at: nowIso,
    };

    await saveStretchState(database, next);
    return next;
  });
}

/**
 * Snoozes the stretch reminder for `stretch_snooze_min` minutes.
 */
export async function snoozeStretchBreak(
  userId: string,
  now: Date | string = new Date(),
  database: CadenceDB = db,
): Promise<StretchRuntimeState> {
  const nowDate = toDate(now);
  const nowMs = nowDate.getTime();
  const nowIso = nowDate.toISOString();
  const settings = await database.user_settings.get(userId);
  const snoozeMin = settings?.stretch_snooze_min ?? 5;
  const cutoffMinutes = settings?.day_cutoff_minutes ?? 0;

  return database.transaction('rw', [database.audio_runtime_state, database.time_sessions, database.stretch_runtime_state, database.stretch_logs, database.sync_outbox], async () => {

    await dismissAlarms(userId, { stretch: true }, database, nowMs);

    await createStretchLog(
      userId,
      {
        logical_date: getLogicalDate(nowDate, cutoffMinutes),
        triggered_at: nowIso,
        action: 'snoozed',
        break_duration_sec: 0,
      },
      database,
      nowIso,
    );

    const activeSessions = await listActiveSessions(userId, database);
    const hasActive = activeSessions.length > 0;
    const state = await getStretchRuntimeState(database, nowIso, userId);

    const next: StretchRuntimeState = {
      ...state,
      status: hasActive ? 'tracking' : 'idle',
      last_tick_at: hasActive ? nowIso : null,
      snooze_until: new Date(nowMs + snoozeMin * 60 * 1000).toISOString(),
      updated_at: nowIso,
    };

    await saveStretchState(database, next);
    return next;
  });
}
