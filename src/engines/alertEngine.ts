import { getStretchRuntimeState } from './stretchEngine';
import { addDays, addMinutes } from 'date-fns';
import { type CadenceDB, db } from '../db/dexie';
import { listTasksByDate } from '../db/repositories/taskRepo';
import type { Priority, Task } from '../types/models';

export interface EvaluatePeriodicAlertInput {
  userId: string;
  logicalDate: string;
  lastAlertAt: Date | string | null;
  now?: Date | string;
  database?: CadenceDB;
}

export interface EvaluatePeriodicAlertResult {
  shouldAlert: boolean;
  remainingCount: number;
  totalCount: number;
  topTasks: Task[];
}

export interface EvaluateScheduledTimeAlertsInput {
  userId: string;
  logicalDate: string;
  notifiedTaskIds: ReadonlySet<string> | ReadonlyArray<string>;
  now?: Date | string;
  database?: CadenceDB;
}

export interface ScheduledTimeAlertItem {
  task: Task;
  scheduled_time: string;
  is_deadline: boolean;
}

const PRIORITY_RANK: Record<Priority, number> = {
  high: 0,
  medium: 1,
  low: 2,
  none: 3,
};

function toDate(value?: Date | string): Date {
  if (value === undefined) return new Date();
  return value instanceof Date ? new Date(value.getTime()) : new Date(value);
}

function getScheduledTimestampMs(
  logicalDate: string,
  scheduledTime: string,
  cutoffMinutes: number,
): number {
  const [y, m, d] = logicalDate.split('-').map(Number);
  const [hh, mm] = scheduledTime.split(':').map(Number);

  const scheduledMinOfDay = hh * 60 + mm;
  const baseMidnight = new Date(y, m - 1, d, 0, 0, 0, 0);
  const dayShifted =
    scheduledMinOfDay < cutoffMinutes ? addDays(baseMidnight, 1) : baseMidnight;

  return addMinutes(dayShifted, scheduledMinOfDay).getTime();
}

/**
 * Evaluates periodic task reminders.
 * Hard invariants:
 * - No Quiet Hours.
 * - Automatically stops when 100% of daily tasks are completed (or total === 0).
 */
export async function evaluatePeriodicAlert(
  input: EvaluatePeriodicAlertInput,
): Promise<EvaluatePeriodicAlertResult> {
  const database = input.database ?? db;
  const nowDate = toDate(input.now);
  const nowMs = nowDate.getTime();

  const settings = await database.user_settings.get(input.userId);
  const alertEnabled = settings?.alert_enabled ?? true;
  const intervalMs = (settings?.alert_interval_min ?? 60) * 60 * 1000;

  const dayTasks = (
    await listTasksByDate(input.userId, input.logicalDate, database)
  ).filter((t) => t.status !== 'carried_over');

  const totalCount = dayTasks.length;
  const incompleteTasks = dayTasks.filter((t) => t.status !== 'completed');
  const remainingCount = incompleteTasks.length;

  if (!alertEnabled || totalCount === 0 || remainingCount === 0) {
    return {
      shouldAlert: false,
      remainingCount,
      totalCount,
      topTasks: [],
    };
  }

  const lastMs =
    input.lastAlertAt === null ? null : toDate(input.lastAlertAt).getTime();
  if (lastMs !== null && nowMs - lastMs < intervalMs) {
    return {
      shouldAlert: false,
      remainingCount,
      totalCount,
      topTasks: [],
    };
  }

  const sortedTop = [...incompleteTasks].sort((a, b) => {
    const pDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (pDiff !== 0) return pDiff;
    if (a.status !== b.status) {
      if (a.status === 'in_progress') return -1;
      if (b.status === 'in_progress') return 1;
    }
    return a.sort_order - b.sort_order;
  });

  return {
    shouldAlert: true,
    remainingCount,
    totalCount,
    topTasks: sortedTop.slice(0, 5),
  };
}

/**
 * Returns incomplete tasks whose `scheduled_time` has been reached/passed and
 * which have not yet been notified.
 */
export async function evaluateScheduledTimeAlerts(
  input: EvaluateScheduledTimeAlertsInput,
): Promise<ScheduledTimeAlertItem[]> {
  const database = input.database ?? db;
  const nowMs = toDate(input.now).getTime();
  return database.transaction('rw', [database.tasks, database.user_settings, database.stretch_runtime_state], async () => {
    const notified =
      input.notifiedTaskIds instanceof Set
        ? input.notifiedTaskIds
        : new Set(input.notifiedTaskIds);

    const settings = await database.user_settings.get(input.userId);
    const cutoffMinutes = settings?.day_cutoff_minutes ?? 0;

    const dayTasks = await listTasksByDate(
      input.userId,
      input.logicalDate,
      database,
    );

    const due: ScheduledTimeAlertItem[] = [];
    for (const task of dayTasks) {
      if (
        task.status === 'completed' ||
        task.status === 'carried_over' ||
        task.scheduled_time === null ||
        notified.has(task.id)
      ) {
        continue;
      }

      const dueMs = getScheduledTimestampMs(
        input.logicalDate,
        task.scheduled_time,
        cutoffMinutes,
      );
      if (nowMs >= dueMs) {
        const state = await getStretchRuntimeState(database, new Date(nowMs).toISOString(), input.userId);
        const receipt = `${input.logicalDate}/${task.id}/${task.scheduled_time}`;
        if (state.scheduled_alert_receipts?.includes(receipt)) continue;
        await database.stretch_runtime_state.put({ ...state,
          scheduled_alert_receipts: [...(state.scheduled_alert_receipts ?? []).filter(key => key.startsWith(`${input.logicalDate}/`)), receipt],
        });
        due.push({
          task,
          scheduled_time: task.scheduled_time,
          is_deadline: task.is_deadline,
        });
      }
    }

    return due;
  });
}
