import { getDaysInMonth, getISODay } from 'date-fns';
import { type CadenceDB, db } from '../db/dexie';
import { enqueueOutbox } from '../db/repositories/outbox';
import type { RecurringRule, Subtask, Task } from '../types/models';
import { getMidSortOrder } from '../utils/format';
import { pauseTimer } from './timerEngine';

export interface CarryOverCandidatesResult {
  sourceDate: string | null;
  tasks: Task[];
}

function parseLogicalDateLocal(logicalDate: string): Date {
  const [y, m, d] = logicalDate.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

function doesRuleMatchDate(rule: RecurringRule, logicalDate: string): boolean {
  const date = parseLogicalDateLocal(logicalDate);

  if (rule.frequency === 'daily') {
    return true;
  }

  if (rule.frequency === 'weekly') {
    const isoDay = getISODay(date); // 1 (Mon) .. 7 (Sun)
    return (rule.days_of_week ?? []).includes(isoDay);
  }

  if (rule.frequency === 'monthly') {
    if (rule.day_of_month === null) return false;
    const daysInMonth = getDaysInMonth(date);
    const targetDay = Math.min(Math.max(1, rule.day_of_month), daysInMonth);
    return date.getDate() === targetDay;
  }

  return false;
}

/**
 * Generates recurring tasks for `logicalDate` idempotently inside a Dexie transaction.
 */
export async function generateRecurringTasksForDate(
  userId: string,
  logicalDate: string,
  now: Date | string = new Date(),
  database: CadenceDB = db,
): Promise<Task[]> {
  const nowIso =
    now instanceof Date ? now.toISOString() : new Date(now).toISOString();

  return database.transaction(
    'rw',
    [database.recurring_rules, database.tasks, database.sync_outbox],
    async () => {
      const rules = (
        await database.recurring_rules
          .where('user_id')
          .equals(userId)
          .toArray()
      ).filter((r) => r.deleted_at === null && r.is_active);

      const matchingRules = rules.filter((r) =>
        doesRuleMatchDate(r, logicalDate),
      );
      if (matchingRules.length === 0) {
        return [];
      }

      const existingForDay = (
        await database.tasks
          .where('[user_id+logical_date]')
          .equals([userId, logicalDate])
          .toArray()
      ).filter((t) => t.deleted_at === null);

      let maxSortOrder = existingForDay.reduce<number | null>(
        (max, t) => (max === null || t.sort_order > max ? t.sort_order : max),
        null,
      );

      const createdTasks: Task[] = [];

      for (const rule of matchingRules) {
        const existingMatches = await database.tasks
          .where('[user_id+recurring_rule_id+logical_date]')
          .equals([userId, rule.id, logicalDate])
          .toArray();

        const alreadyExists = existingMatches.some((t) => t.deleted_at === null);
        if (alreadyExists) {
          continue;
        }

        const nextSortOrder = getMidSortOrder(maxSortOrder, null);
        maxSortOrder = nextSortOrder;

        const subtasks: Subtask[] = rule.subtask_templates.map((tpl, idx) => ({
          id: crypto.randomUUID(),
          title: tpl.title,
          completed: false,
          sort_order: (idx + 1) * 1000,
        }));

        const task: Task = {
          id: crypto.randomUUID(),
          user_id: userId,
          logical_date: logicalDate,
          title: rule.title,
          notes: rule.notes,
          priority: rule.priority,
          tag_ids: [...rule.tag_ids],
          subtasks,
          target_duration_sec: rule.target_duration_sec,
          scheduled_time: rule.scheduled_time,
          is_deadline: rule.is_deadline,
          status: 'todo',
          completed_at: null,
          is_overtime: false,
          sort_order: nextSortOrder,
          recurring_rule_id: rule.id,
          carried_from_task_id: null,
          carry_over_count: 0,
          previous_logged_sec: 0,
          updated_at: nowIso,
          deleted_at: null,
        };

        await database.tasks.add(task);
        await enqueueOutbox(database, {
          userId,
          tableName: 'tasks',
          recordId: task.id,
          operation: 'upsert',
          updatedAt: nowIso,
        });
        createdTasks.push(task);
      }

      return createdTasks;
    },
  );
}

/**
 * Finds the most recent previous logical_date with tasks and returns incomplete
 * non-recurring tasks (`status IN ('todo', 'in_progress') && recurring_rule_id === null`).
 */
export async function getCarryOverCandidates(
  userId: string,
  todayLogicalDate: string,
  database: CadenceDB = db,
): Promise<CarryOverCandidatesResult> {
  const allUserTasks = (
    await database.tasks.where('user_id').equals(userId).toArray()
  ).filter((t) => t.deleted_at === null && t.logical_date < todayLogicalDate);

  if (allUserTasks.length === 0) {
    return { sourceDate: null, tasks: [] };
  }

  let latestDate = allUserTasks[0].logical_date;
  for (const t of allUserTasks) {
    if (t.logical_date > latestDate) {
      latestDate = t.logical_date;
    }
  }

  const candidates = allUserTasks
    .filter(
      (t) =>
        t.logical_date === latestDate &&
        t.recurring_rule_id === null &&
        (t.status === 'todo' || t.status === 'in_progress'),
    )
    .sort((a, b) => a.sort_order - b.sort_order);

  return { sourceDate: latestDate, tasks: candidates };
}

/**
 * Carries over selected tasks to `todayLogicalDate`:
 * - Pauses active timers first
 * - Marks old task `status = 'carried_over'`
 * - Creates new task keeping only incomplete subtasks, accumulating `previous_logged_sec`,
 *   incrementing `carry_over_count`, and starting today's timer at 00:00.
 */
export async function carryOverTasks(
  userId: string,
  taskIds: string[],
  todayLogicalDate: string,
  now: Date | string = new Date(),
  database: CadenceDB = db,
): Promise<Task[]> {
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowIso = nowDate.toISOString();

  // Pause any running timers before computing logged totals
  for (const taskId of taskIds) {
    await pauseTimer({ taskId, now: nowDate, database });
  }

  return database.transaction(
    'rw',
    [database.tasks, database.time_sessions, database.sync_outbox],
    async () => {
      const existingToday = (
        await database.tasks
          .where('[user_id+logical_date]')
          .equals([userId, todayLogicalDate])
          .toArray()
      ).filter((t) => t.deleted_at === null);

      let maxSortOrder = existingToday.reduce<number | null>(
        (max, t) => (max === null || t.sort_order > max ? t.sort_order : max),
        null,
      );

      const created: Task[] = [];

      for (const taskId of taskIds) {
        const oldTask = await database.tasks.get(taskId);
        if (
          !oldTask ||
          oldTask.deleted_at !== null ||
          oldTask.user_id !== userId ||
          oldTask.recurring_rule_id !== null ||
          (oldTask.status !== 'todo' && oldTask.status !== 'in_progress')
        ) {
          continue;
        }

        const sessions = (
          await database.time_sessions
            .where('task_id')
            .equals(oldTask.id)
            .toArray()
        ).filter((s) => s.deleted_at === null);

        const loggedFromSessions = sessions.reduce(
          (sum, s) => sum + s.duration_sec,
          0,
        );
        const totalPreviousLoggedSec =
          oldTask.previous_logged_sec + loggedFromSessions;

        const updatedOldTask: Task = {
          ...oldTask,
          status: 'carried_over',
          updated_at: nowIso,
        };
        await database.tasks.put(updatedOldTask);
        await enqueueOutbox(database, {
          userId,
          tableName: 'tasks',
          recordId: updatedOldTask.id,
          operation: 'upsert',
          updatedAt: nowIso,
        });

        const nextSortOrder = getMidSortOrder(maxSortOrder, null);
        maxSortOrder = nextSortOrder;

        const incompleteSubtasks: Subtask[] = oldTask.subtasks
          .filter((s) => !s.completed)
          .map((s) => ({ ...s }));

        const newTask: Task = {
          id: crypto.randomUUID(),
          user_id: userId,
          logical_date: todayLogicalDate,
          title: oldTask.title,
          notes: oldTask.notes,
          priority: oldTask.priority,
          tag_ids: [...oldTask.tag_ids],
          subtasks: incompleteSubtasks,
          target_duration_sec: oldTask.target_duration_sec,
          scheduled_time: oldTask.scheduled_time,
          is_deadline: oldTask.is_deadline,
          status: 'todo',
          completed_at: null,
          is_overtime: false,
          sort_order: nextSortOrder,
          recurring_rule_id: null,
          carried_from_task_id: oldTask.id,
          carry_over_count: oldTask.carry_over_count + 1,
          previous_logged_sec: totalPreviousLoggedSec,
          updated_at: nowIso,
          deleted_at: null,
        };

        await database.tasks.add(newTask);
        await enqueueOutbox(database, {
          userId,
          tableName: 'tasks',
          recordId: newTask.id,
          operation: 'upsert',
          updatedAt: nowIso,
        });

        created.push(newTask);
      }

      return created;
    },
  );
}
