import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CadenceDB } from '../../db/dexie';
import { createRecurringRule } from '../../db/repositories/recurringRuleRepo';
import { addManualSession } from '../../db/repositories/sessionRepo';
import { createTask, getTaskById, listTasksByDate } from '../../db/repositories/taskRepo';
import { ensureGuestSeed } from '../../db/seed';
import { LOCAL_GUEST_USER_ID } from '../../types/models';
import {
  carryOverTasks,
  generateRecurringTasksForDate,
  getCarryOverCandidates,
} from '../dayLifecycleEngine';
import { getTaskElapsedSec } from '../timerEngine';

describe('dayLifecycleEngine (Recurring Generator & Carry-over)', () => {
  let testDb: CadenceDB;

  beforeEach(async () => {
    testDb = new CadenceDB(`cadence_lifecycle_test_${crypto.randomUUID()}`);
    await ensureGuestSeed(testDb);
  });

  afterEach(async () => {
    testDb.close();
    await testDb.delete();
  });

  it('generates daily, weekly, and monthly (clamped) recurring tasks idempotently', async () => {
    await createRecurringRule(
      LOCAL_GUEST_USER_ID,
      {
        title: 'Daily Standup',
        frequency: 'daily',
        subtask_templates: [{ title: 'Check PRs' }],
      },
      testDb,
    );

    // 2026-12-04 is Friday (ISO day 5)
    await createRecurringRule(
      LOCAL_GUEST_USER_ID,
      {
        title: 'Weekly Review',
        frequency: 'weekly',
        days_of_week: [5],
      },
      testDb,
    );

    await createRecurringRule(
      LOCAL_GUEST_USER_ID,
      {
        title: 'Weekend Prep',
        frequency: 'weekly',
        days_of_week: [6],
      },
      testDb,
    );

    // Monthly day 31 clamped to Feb 28 in 2026
    await createRecurringRule(
      LOCAL_GUEST_USER_ID,
      {
        title: 'Month-end Report',
        frequency: 'monthly',
        day_of_month: 31,
      },
      testDb,
    );

    const dec4First = await generateRecurringTasksForDate(
      LOCAL_GUEST_USER_ID,
      '2026-12-04',
      new Date(2026, 11, 4, 8, 0, 0),
      testDb,
    );
    expect(dec4First.map((t) => t.title).sort()).toEqual([
      'Daily Standup',
      'Weekly Review',
    ]);
    expect(dec4First.find((t) => t.title === 'Daily Standup')?.subtasks).toHaveLength(1);

    // Calling again on the same date MUST NOT create duplicates
    const dec4Second = await generateRecurringTasksForDate(
      LOCAL_GUEST_USER_ID,
      '2026-12-04',
      new Date(2026, 11, 4, 9, 0, 0),
      testDb,
    );
    expect(dec4Second).toHaveLength(0);
    expect(await listTasksByDate(LOCAL_GUEST_USER_ID, '2026-12-04', testDb)).toHaveLength(2);

    // 2026-02-28 (non-leap year) matches monthly day_of_month = 31
    const feb28 = await generateRecurringTasksForDate(
      LOCAL_GUEST_USER_ID,
      '2026-02-28',
      new Date(2026, 1, 28, 8, 0, 0),
      testDb,
    );
    expect(feb28.map((t) => t.title)).toContain('Month-end Report');
  });

  it('carries over only non-recurring incomplete tasks, preserves incomplete subtasks and previous_logged_sec, and resets new timer to 0', async () => {
    const yesterday = '2026-12-03';
    const today = '2026-12-04';

    // Recurring task (must be ignored by carry-over)
    const rule = await createRecurringRule(
      LOCAL_GUEST_USER_ID,
      { title: 'Habit', frequency: 'daily' },
      testDb,
    );
    await generateRecurringTasksForDate(LOCAL_GUEST_USER_ID, yesterday, undefined, testDb);

    // Completed task (must be ignored)
    await createTask(
      LOCAL_GUEST_USER_ID,
      { logical_date: yesterday, title: 'Done yesterday', status: 'completed' },
      testDb,
    );

    // Incomplete normal task with 2 subtasks (1 done, 1 todo) + 25m logged
    const normalTask = await createTask(
      LOCAL_GUEST_USER_ID,
      {
        logical_date: yesterday,
        title: 'Build Sync Layer',
        priority: 'high',
        target_duration_sec: 3600,
        previous_logged_sec: 300, // 5m from an earlier day
        subtasks: [
          { id: 's1', title: 'Schema', completed: true, sort_order: 1000 },
          { id: 's2', title: 'Worker', completed: false, sort_order: 2000 },
        ],
      },
      testDb,
    );

    await addManualSession(
      LOCAL_GUEST_USER_ID,
      {
        taskId: normalTask.id,
        startedAt: new Date(2026, 11, 3, 10, 0, 0),
        endedAt: new Date(2026, 11, 3, 10, 25, 0), // 1500s
      },
      testDb,
    );

    const candidates = await getCarryOverCandidates(LOCAL_GUEST_USER_ID, today, testDb);
    expect(candidates.sourceDate).toBe(yesterday);
    expect(candidates.tasks.map((t) => t.id)).toEqual([normalTask.id]);
    expect(candidates.tasks.some((t) => t.recurring_rule_id === rule.id)).toBe(false);

    const carried = await carryOverTasks(
      LOCAL_GUEST_USER_ID,
      [normalTask.id],
      today,
      new Date(2026, 11, 4, 8, 0, 0),
      testDb,
    );
    expect(carried).toHaveLength(1);

    const oldAfter = await getTaskById(normalTask.id, testDb);
    expect(oldAfter?.status).toBe('carried_over');

    const newTask = carried[0];
    expect(newTask.logical_date).toBe(today);
    expect(newTask.status).toBe('todo');
    expect(newTask.carried_from_task_id).toBe(normalTask.id);
    expect(newTask.carry_over_count).toBe(1);
    expect(newTask.previous_logged_sec).toBe(1800); // 300 + 1500
    expect(newTask.subtasks).toHaveLength(1);
    expect(newTask.subtasks[0].title).toBe('Worker');
    expect(await getTaskElapsedSec(newTask.id, new Date(2026, 11, 4, 8, 0, 0), testDb)).toBe(0);
  });
});
