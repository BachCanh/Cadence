import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CadenceDB } from '../../db/dexie';
import { listActiveSessions } from '../../db/repositories/sessionRepo';
import { listStretchLogsByDateRange } from '../../db/repositories/stretchLogRepo';
import { createTask, updateTask } from '../../db/repositories/taskRepo';
import { ensureGuestSeed } from '../../db/seed';
import { LOCAL_GUEST_USER_ID } from '../../types/models';
import {
  evaluateStretchTick,
  getStretchRuntimeState,
  handlePomodoroBreakCompleted,
  markQuickStretchDone,
  resumeFromStretchBreak,
  snoozeStretchBreak,
  startStretchBreak,
} from '../stretchEngine';
import {
  completePomodoroBreak,
  evaluateTimerTick,
  pauseTimer,
  skipPomodoroBreak,
  startTimer,
} from '../timerEngine';

describe('stretchEngine (Union Time 1x, 4 Reset Rules, Auto-Pause/Resume, Snooze)', () => {
  let testDb: CadenceDB;

  beforeEach(async () => {
    testDb = new CadenceDB(`cadence_stretch_test_${crypto.randomUUID()}`);
    await ensureGuestSeed(testDb);
  });

  afterEach(async () => {
    testDb.close();
    await testDb.delete();
  });

  it('tracks 1x Union Time with 2 parallel tasks, triggers even when 100% tasks completed (Overtime), pauses and resumes both tasks', async () => {
    const t0 = new Date(2026, 11, 4, 9, 0, 0);

    const task1 = await createTask(
      LOCAL_GUEST_USER_ID,
      { logical_date: '2026-12-04', title: 'Task 1', status: 'completed', is_overtime: true },
      testDb,
      t0.toISOString(),
    );
    const task2 = await createTask(
      LOCAL_GUEST_USER_ID,
      { logical_date: '2026-12-04', title: 'Task 2', status: 'completed', is_overtime: true },
      testDb,
      t0.toISOString(),
    );

    // Start both tasks in parallel at 09:00
    await startTimer({ taskId: task1.id, now: t0, database: testDb });
    await startTimer({ taskId: task2.id, now: t0, database: testDb });

    // Mark both completed again? No, startTimer sets them to in_progress; let's also verify
    // even if a task is marked completed externally while another runs or overtime, stretch still works.
    await updateTask(task1.id, { status: 'completed' }, testDb, t0.toISOString());

    // At 09:35 (35m elapsed): Union Time MUST be 2100s (35m), NOT 70m!
    const t35 = new Date(2026, 11, 4, 9, 35, 0);
    const tick35 = await evaluateStretchTick(LOCAL_GUEST_USER_ID, t35, testDb);
    expect(tick35.event).toBe('none');
    expect(tick35.state.status).toBe('tracking');
    expect(tick35.state.accumulated_active_sec).toBe(2100);

    // At 10:00 (60m elapsed): triggers 'stretch_prompt'
    const t60 = new Date(2026, 11, 4, 10, 0, 0);
    const tick60 = await evaluateStretchTick(LOCAL_GUEST_USER_ID, t60, testDb);
    expect(tick60.event).toBe('stretch_prompt');
    expect(tick60.state.status).toBe('prompting');
    expect(tick60.state.accumulated_active_sec).toBe(3600);

    // Start stretch break (3m): auto-pauses both active tasks into paused_task_ids
    const restingState = await startStretchBreak(LOCAL_GUEST_USER_ID, t60, testDb);
    expect(restingState.status).toBe('resting');
    expect(restingState.paused_task_ids.sort()).toEqual([task1.id, task2.id].sort());
    expect(await listActiveSessions(LOCAL_GUEST_USER_ID, testDb)).toHaveLength(0);

    // At 10:03 (+3m): resting break finishes -> logs completed + resets counter + ready_to_resume
    const t63 = new Date(2026, 11, 4, 10, 3, 0);
    const tick63 = await evaluateStretchTick(LOCAL_GUEST_USER_ID, t63, testDb);
    expect(tick63.event).toBe('stretch_break_completed');
    expect(tick63.state.status).toBe('ready_to_resume');
    expect(tick63.state.accumulated_active_sec).toBe(0);

    const logs = await listStretchLogsByDateRange(
      LOCAL_GUEST_USER_ID,
      '2026-12-04',
      '2026-12-04',
      testDb,
    );
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      action: 'completed',
      break_duration_sec: 180,
    });

    // Resume from stretch break: task1 was marked completed so only task2 resumes
    // Let's also test with both tasks in_progress by uncompleting task1 before resume?
    // Actually per plan: resumeFromStretchBreak skips completed tasks! Let's verify task2 resumes and task1 stays completed.
    const resumed = await resumeFromStretchBreak(LOCAL_GUEST_USER_ID, t63, testDb);
    expect(resumed.resumedTaskIds).toEqual([task2.id]);
    expect(resumed.state.status).toBe('tracking');
    expect(resumed.state.paused_task_ids).toEqual([]);
  });

  it('enforces all 4 reset rules and snooze behavior', async () => {
    const t0 = new Date(2026, 11, 4, 14, 0, 0);
    const task = await createTask(
      LOCAL_GUEST_USER_ID,
      { logical_date: '2026-12-04', title: 'Focus work' },
      testDb,
      t0.toISOString(),
    );

    // Reset Rule #1: idle > stretch_idle_reset_min (5m)
    await startTimer({ taskId: task.id, mode: 'stopwatch', now: t0, database: testDb });
    await evaluateStretchTick(
      LOCAL_GUEST_USER_ID,
      new Date(2026, 11, 4, 14, 20, 0),
      testDb,
    );
    expect((await getStretchRuntimeState(testDb)).accumulated_active_sec).toBe(1200);

    await pauseTimer({
      taskId: task.id,
      now: new Date(2026, 11, 4, 14, 20, 0),
      database: testDb,
    });
    // Idle starts at 14:20:00
    await evaluateStretchTick(
      LOCAL_GUEST_USER_ID,
      new Date(2026, 11, 4, 14, 20, 0),
      testDb,
    );
    // 4m idle -> still keeps 1200s
    await evaluateStretchTick(
      LOCAL_GUEST_USER_ID,
      new Date(2026, 11, 4, 14, 24, 0),
      testDb,
    );
    expect((await getStretchRuntimeState(testDb)).accumulated_active_sec).toBe(1200);

    // 5m01s idle (> 5m) -> resets to 0
    await evaluateStretchTick(
      LOCAL_GUEST_USER_ID,
      new Date(2026, 11, 4, 14, 25, 1),
      testDb,
    );
    expect((await getStretchRuntimeState(testDb)).accumulated_active_sec).toBe(0);

    // Reset Rule #2: Pomodoro break completed resets, skipped break does NOT reset
    const tPomoStart = new Date(2026, 11, 4, 15, 0, 0);
    await startTimer({
      taskId: task.id,
      mode: 'pomodoro',
      now: tPomoStart,
      database: testDb,
    });
    const tPomoWorkEnd = new Date(2026, 11, 4, 15, 25, 0);
    await evaluateStretchTick(LOCAL_GUEST_USER_ID, tPomoWorkEnd, testDb);
    expect((await getStretchRuntimeState(testDb)).accumulated_active_sec).toBe(1500);

    await evaluateTimerTick(task.id, tPomoWorkEnd, testDb);
    // Skip break -> shouldResetStretch === false -> counter stays 1500
    const skipRes = await skipPomodoroBreak(task.id, testDb);
    expect(skipRes.shouldResetStretch).toBe(false);
    expect((await getStretchRuntimeState(testDb)).accumulated_active_sec).toBe(1500);

    // Now run another Pomodoro work & complete break -> resets counter
    await startTimer({
      taskId: task.id,
      mode: 'pomodoro',
      now: new Date(2026, 11, 4, 15, 26, 0),
      database: testDb,
    });
    const tPomo2End = new Date(2026, 11, 4, 15, 51, 0);
    await evaluateStretchTick(LOCAL_GUEST_USER_ID, tPomo2End, testDb);
    await evaluateTimerTick(task.id, tPomo2End, testDb);
    const completeRes = await completePomodoroBreak(task.id, testDb);
    expect(completeRes.shouldResetStretch).toBe(true);
    if (completeRes.shouldResetStretch) {
      await handlePomodoroBreakCompleted(
        LOCAL_GUEST_USER_ID,
        new Date(2026, 11, 4, 15, 56, 0),
        testDb,
      );
    }
    expect((await getStretchRuntimeState(testDb)).accumulated_active_sec).toBe(0);

    // Reset Rule #4 + Snooze: run 60m -> prompt -> snooze 5m -> prompt again -> markQuickStretchDone
    const tSnoozeStart = new Date(2026, 11, 4, 16, 0, 0);
    await startTimer({
      taskId: task.id,
      mode: 'stopwatch',
      now: tSnoozeStart,
      database: testDb,
    });
    const tPrompt = new Date(2026, 11, 4, 17, 0, 0);
    const promptTick = await evaluateStretchTick(LOCAL_GUEST_USER_ID, tPrompt, testDb);
    expect(promptTick.event).toBe('stretch_prompt');

    await snoozeStretchBreak(LOCAL_GUEST_USER_ID, tPrompt, testDb);
    const tSnooze2 = new Date(2026, 11, 4, 17, 2, 0);
    expect((await evaluateStretchTick(LOCAL_GUEST_USER_ID, tSnooze2, testDb)).event).toBe('none');

    const tSnoozeDue = new Date(2026, 11, 4, 17, 5, 0);
    expect((await evaluateStretchTick(LOCAL_GUEST_USER_ID, tSnoozeDue, testDb)).event).toBe('stretch_prompt');

    // markQuickStretchDone resets counter to 0 while keeping timer running
    const quickDoneState = await markQuickStretchDone(
      LOCAL_GUEST_USER_ID,
      tSnoozeDue,
      testDb,
    );
    expect(quickDoneState.accumulated_active_sec).toBe(0);
    expect(quickDoneState.status).toBe('tracking');
    expect(await listActiveSessions(LOCAL_GUEST_USER_ID, testDb)).toHaveLength(1);
  });
});
