import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CadenceDB } from '../../db/dexie';
import {
  addManualSession,
  listActiveSessions,
  listSessionsByTask,
} from '../../db/repositories/sessionRepo';
import { updateUserSettings } from '../../db/repositories/settingsRepo';
import {
  addSubtask,
  createTask,
  getTaskById,
  toggleSubtask,
} from '../../db/repositories/taskRepo';
import { ensureGuestSeed } from '../../db/seed';
import { LOCAL_GUEST_USER_ID } from '../../types/models';
import {
  completePomodoroBreak,
  evaluateTimerTick,
  getTaskElapsedSec,
  pauseTimer,
  skipPomodoroBreak,
  startTimer,
} from '../timerEngine';

describe('timerEngine (Parallel Timers, Pomodoro, Subtasks, Overtime, Cutoff)', () => {
  let testDb: CadenceDB;

  beforeEach(async () => {
    testDb = new CadenceDB(`cadence_timer_test_${crypto.randomUUID()}`);
    await ensureGuestSeed(testDb);
  });

  afterEach(async () => {
    testDb.close();
    await testDb.delete();
  });

  it('runs Task A (Pomodoro) and Task B (Stopwatch 30m) in parallel, isolates break from time_sessions, enforces subtask & overtime invariants', async () => {
    const t0 = new Date(2026, 11, 4, 9, 0, 0); // 09:00:00

    const taskA = await createTask(
      LOCAL_GUEST_USER_ID,
      { logical_date: '2026-12-04', title: 'Task A (Pomodoro)' },
      testDb,
      t0.toISOString(),
    );

    let taskB = await createTask(
      LOCAL_GUEST_USER_ID,
      {
        logical_date: '2026-12-04',
        title: 'Task B (Stopwatch 30m)',
        target_duration_sec: 1800,
      },
      testDb,
      t0.toISOString(),
    );

    // Add 2 subtasks to Task B
    taskB = (await addSubtask(taskB.id, 'Sub 1', testDb, t0.toISOString()))!;
    taskB = (await addSubtask(taskB.id, 'Sub 2', testDb, t0.toISOString()))!;

    // Start both timers in parallel
    await startTimer({
      taskId: taskA.id,
      mode: 'pomodoro',
      now: t0,
      database: testDb,
    });
    await startTimer({
      taskId: taskB.id,
      mode: 'stopwatch',
      now: t0,
      database: testDb,
    });

    const activeSessions = await listActiveSessions(LOCAL_GUEST_USER_ID, testDb);
    expect(activeSessions).toHaveLength(2);

    // Tick 100% subtasks of Task B -> MUST NOT auto-complete parent task
    for (const sub of taskB.subtasks) {
      await toggleSubtask(taskB.id, sub.id, testDb, t0.toISOString());
    }
    const taskBAfterSubs = await getTaskById(taskB.id, testDb);
    expect(taskBAfterSubs?.subtasks.every((s) => s.completed)).toBe(true);
    expect(taskBAfterSubs?.status).toBe('in_progress');
    expect(taskBAfterSubs?.completed_at).toBeNull();

    // At 09:25:00 (+25m): Task A finishes Pomodoro work -> moves to short_break in pomo_runtime_state
    const t25 = new Date(2026, 11, 4, 9, 25, 0);
    const tickA25 = await evaluateTimerTick(taskA.id, t25, testDb);
    expect(tickA25.event).toBe('pomo_work_completed');
    expect(tickA25.pomoState?.phase).toBe('short_break');
    expect(tickA25.pomoState?.phase_target_sec).toBe(300);

    // Verify break is in pomo_runtime_state and NOT in time_sessions
    const pomoRuntime = await testDb.pomo_runtime_state.get(taskA.id);
    expect(pomoRuntime?.phase).toBe('short_break');

    const sessionsA = await listSessionsByTask(taskA.id, testDb);
    expect(sessionsA).toHaveLength(1);
    expect(sessionsA[0].duration_sec).toBe(1500);
    expect(sessionsA[0].pomo_state).toEqual({ cycle: 1, work_target_sec: 1500 });

    // At 09:30:00 (+30m): Task A finishes 5m break; elapsed work time MUST still be 1500s (break excluded)
    const t30 = new Date(2026, 11, 4, 9, 30, 0);
    expect(await getTaskElapsedSec(taskA.id, t30, testDb)).toBe(1500);

    const tickA30 = await evaluateTimerTick(taskA.id, t30, testDb);
    expect(tickA30.event).toBe('pomo_break_completed');

    const breakDone = await completePomodoroBreak(taskA.id, testDb);
    expect(breakDone.shouldResetStretch).toBe(true);
    expect(await testDb.pomo_runtime_state.get(taskA.id)).toBeUndefined();

    // Skipping a break does not reset stretch
    const skipRes = await skipPomodoroBreak(taskA.id, testDb);
    expect(skipRes.shouldResetStretch).toBe(false);

    // At 09:30:00 (+30m): Task B reaches target_duration_sec (1800s) -> auto-completes
    const tickB30 = await evaluateTimerTick(taskB.id, t30, testDb);
    expect(tickB30.event).toBe('target_reached');
    expect(tickB30.task?.status).toBe('completed');
    expect(tickB30.task?.completed_at).toBe(t30.toISOString());
    expect(await getTaskElapsedSec(taskB.id, t30, testDb)).toBe(1800);

    // Overtime: user clicks "Làm thêm (Overtime)" -> startTimer again
    const overtimeStart = await startTimer({
      taskId: taskB.id,
      mode: 'stopwatch',
      now: t30,
      database: testDb,
    });
    expect(overtimeStart.task.status).toBe('in_progress');
    expect(overtimeStart.task.completed_at).toBeNull();
    expect(overtimeStart.task.is_overtime).toBe(true);

    // At 09:35:00 (+35m total): MUST NOT auto-complete a second time
    const t35 = new Date(2026, 11, 4, 9, 35, 0);
    const tickB35 = await evaluateTimerTick(taskB.id, t35, testDb);
    expect(tickB35.event).toBe('none');

    const taskBAt35 = await getTaskById(taskB.id, testDb);
    expect(taskBAt35?.status).toBe('in_progress');
    expect(taskBAt35?.is_overtime).toBe(true);
    expect(await getTaskElapsedSec(taskB.id, t35, testDb)).toBe(2100);
  });

  it('splits both live paused sessions and manual sessions crossing the 02:00 cutoff', async () => {
    await updateUserSettings(
      LOCAL_GUEST_USER_ID,
      { day_cutoff_minutes: 120 },
      testDb,
    );

    const task = await createTask(
      LOCAL_GUEST_USER_ID,
      { logical_date: '2026-12-03', title: 'Late night coding' },
      testDb,
    );

    // Live timer: 01:45 -> 02:15
    const liveStart = new Date(2026, 11, 4, 1, 45, 0);
    const liveEnd = new Date(2026, 11, 4, 2, 15, 0);

    await startTimer({
      taskId: task.id,
      mode: 'stopwatch',
      now: liveStart,
      database: testDb,
    });

    const pausedSegments = await pauseTimer({
      taskId: task.id,
      now: liveEnd,
      database: testDb,
    });

    expect(pausedSegments).toHaveLength(2);
    expect(pausedSegments.map((s) => s.logical_date)).toEqual([
      '2026-12-03',
      '2026-12-04',
    ]);
    expect(pausedSegments.map((s) => s.duration_sec)).toEqual([900, 900]);

    // Manual session crossing cutoff: 01:30 -> 02:30 (30m + 30m)
    const manualSegments = await addManualSession(
      LOCAL_GUEST_USER_ID,
      {
        taskId: task.id,
        startedAt: new Date(2026, 11, 4, 1, 30, 0),
        endedAt: new Date(2026, 11, 4, 2, 30, 0),
      },
      testDb,
    );

    expect(manualSegments).toHaveLength(2);
    expect(manualSegments.every((s) => s.is_manual)).toBe(true);
    expect(manualSegments.map((s) => s.logical_date)).toEqual([
      '2026-12-03',
      '2026-12-04',
    ]);
    expect(manualSegments.map((s) => s.duration_sec)).toEqual([1800, 1800]);
  });
});
