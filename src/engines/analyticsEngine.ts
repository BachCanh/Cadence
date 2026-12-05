import { sessionElapsedSec } from '../utils/sessionElapsed';
import {
  addDays,
  endOfMonth,
  endOfWeek,
  format,
  startOfMonth,
  startOfWeek,
  subDays,
} from 'date-fns';
import { type CadenceDB, db } from '../db/dexie';
import type { Task, TimeSession } from '../types/models';
import { getLogicalDate } from '../utils/logicalDate';

export type AnalyticsPeriod = 'day' | 'week' | 'month';

export interface ComputeAnalyticsInput {
  userId: string;
  period: AnalyticsPeriod;
  anchorDate: string;
  now?: Date | string;
  database?: CadenceDB;
}

export interface DailyPlannedActualItem {
  date: string;
  plannedSec: number;
  actualSec: number;
  overtimeSec: number;
}

export interface TimeByTagItem {
  tagId: string | null;
  tagName: string;
  color: string | null;
  totalSec: number;
  pct: number;
}

export interface HeatmapDayItem {
  date: string;
  totalSec: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface PeakFocusHourItem {
  hour: number;
  totalSec: number;
}

export interface StretchDailyItem {
  date: string;
  completedCount: number;
  snoozedCount: number;
  totalTriggered: number;
}

export interface AnalyticsResult {
  period: AnalyticsPeriod;
  startDate: string;
  endDate: string;
  completion: {
    completedCount: number;
    totalCount: number;
    completionPct: number;
  };
  plannedVsActual: {
    plannedSec: number;
    actualSec: number;
    overtimeSec: number;
    daily: DailyPlannedActualItem[];
  };
  timeByTag: TimeByTagItem[];
  streak: {
    currentStreak: number;
    bestStreak: number;
    thresholdPct: number;
  };
  heatmap: HeatmapDayItem[];
  peakFocusHours: PeakFocusHourItem[];
  mostCarriedOver: Array<{
    taskId: string;
    title: string;
    logical_date: string;
    carry_over_count: number;
  }>;
  stretchAdherence: {
    completedCount: number;
    snoozedCount: number;
    totalTriggered: number;
    adherencePct: number;
    daily: StretchDailyItem[];
  };
}

function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

function enumerateDates(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  let cursor = parseLocalDate(startDate);
  const end = parseLocalDate(endDate);
  while (cursor.getTime() <= end.getTime()) {
    dates.push(format(cursor, 'yyyy-MM-dd'));
    cursor = addDays(cursor, 1);
  }
  return dates;
}

function getPeriodRange(
  period: AnalyticsPeriod,
  anchorDate: string,
): { startDate: string; endDate: string } {
  const anchor = parseLocalDate(anchorDate);
  if (period === 'day') {
    return { startDate: anchorDate, endDate: anchorDate };
  }
  if (period === 'week') {
    const s = startOfWeek(anchor, { weekStartsOn: 1 });
    const e = endOfWeek(anchor, { weekStartsOn: 1 });
    return {
      startDate: format(s, 'yyyy-MM-dd'),
      endDate: format(e, 'yyyy-MM-dd'),
    };
  }
  const s = startOfMonth(anchor);
  const e = endOfMonth(anchor);
  return {
    startDate: format(s, 'yyyy-MM-dd'),
    endDate: format(e, 'yyyy-MM-dd'),
  };
}

function getSessionDurationSec(session: TimeSession, nowMs: number): number {
  return sessionElapsedSec(session, nowMs);
}

function accumulateSessionIntoHours(
  session: TimeSession,
  nowMs: number,
  hourlyTotals: number[],
): void {
  const startMs = Date.parse(session.started_at);
  const endMs =
    session.ended_at !== null
      ? Date.parse(session.ended_at)
      : Math.max(startMs, startMs + getSessionDurationSec(session, nowMs) * 1000);

  if (endMs <= startMs) return;

  let cursor = startMs;
  while (cursor < endMs) {
    const cursorDate = new Date(cursor);
    const hour = cursorDate.getHours();
    const nextHourBoundary = new Date(
      cursorDate.getFullYear(),
      cursorDate.getMonth(),
      cursorDate.getDate(),
      hour + 1,
      0,
      0,
      0,
    ).getTime();

    const segEnd = Math.min(endMs, nextHourBoundary);
    const sec = Math.floor((segEnd - cursor) / 1000);
    if (sec > 0) {
      hourlyTotals[hour] += sec;
    }
    if (segEnd <= cursor) break;
    cursor = segEnd;
  }
}

function getHeatmapLevel(totalSec: number): 0 | 1 | 2 | 3 | 4 {
  if (totalSec <= 0) return 0;
  if (totalSec < 1800) return 1; // < 30m
  if (totalSec < 7200) return 2; // < 2h
  if (totalSec < 14400) return 3; // < 4h
  return 4;
}

export async function computeAnalytics(
  input: ComputeAnalyticsInput,
): Promise<AnalyticsResult> {
  const database = input.database ?? db;
  const nowDate =
    input.now === undefined
      ? new Date()
      : input.now instanceof Date
        ? input.now
        : new Date(input.now);
  const nowMs = nowDate.getTime();

  const { startDate, endDate } = getPeriodRange(input.period, input.anchorDate);
  const periodDates = enumerateDates(startDate, endDate);

  const settings = await database.user_settings.get(input.userId);
  const thresholdPct = settings?.streak_threshold_pct ?? 80;
  const cutoffMinutes = settings?.day_cutoff_minutes ?? 0;

  const todayLogical = getLogicalDate(nowDate, cutoffMinutes);
  const heatmapStart = format(subDays(parseLocalDate(todayLogical), 83), 'yyyy-MM-dd');
  const [periodTaskRows, periodSessionRows, heatmapSessionRows, allTags, allStretchLogs] = await Promise.all([
    database.tasks.where('[user_id+logical_date]').between([input.userId, startDate], [input.userId, endDate], true, true).toArray(),
    database.time_sessions.where('[user_id+logical_date]').between([input.userId, startDate], [input.userId, endDate], true, true).toArray(),
    database.time_sessions.where('[user_id+logical_date]').between([input.userId, heatmapStart], [input.userId, todayLogical], true, true).toArray(),
    database.tags.where('user_id').equals(input.userId).toArray(),
    database.stretch_logs.where('[user_id+logical_date]').between([input.userId, startDate], [input.userId, endDate], true, true).toArray(),
  ]);
  const allSessions = [...new Map([...periodSessionRows, ...heatmapSessionRows].map(row => [row.id, row])).values()];
  const referencedTasks = await database.tasks.bulkGet([...new Set(periodSessionRows.map(row => row.task_id))]);
  const activeTasks = [...new Map([...periodTaskRows, ...referencedTasks.filter((row): row is Task => row !== undefined && row.user_id === input.userId)].map(row => [row.id, row])).values()].filter(row => row.deleted_at === null);
  const activeSessions = allSessions.filter((s) => s.deleted_at === null);
  const activeTags = allTags.filter((t) => t.deleted_at === null);
  const activeStretchLogs = allStretchLogs.filter((l) => l.deleted_at === null);

  const periodTasks = activeTasks.filter(
    (t) =>
      t.logical_date >= startDate &&
      t.logical_date <= endDate &&
      t.status !== 'carried_over',
  );

  // 1. Completion Rate
  const completedCount = periodTasks.filter(
    (t) => t.status === 'completed',
  ).length;
  const totalCount = periodTasks.length;
  const completionPct =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  // Map sessions by task_id for period
  const periodSessions = activeSessions.filter(
    (s) => s.logical_date >= startDate && s.logical_date <= endDate,
  );
  const sessionSecByTask = new Map<string, number>();
  for (const s of periodSessions) {
    const sec = getSessionDurationSec(s, nowMs);
    sessionSecByTask.set(s.task_id, (sessionSecByTask.get(s.task_id) ?? 0) + sec);
  }

  // 2. Planned vs Actual (+ Overtime)
  const taskMap = new Map<string, Task>();
  for (const t of activeTasks) {
    taskMap.set(t.id, t);
  }

  const dailyMap = new Map<string, DailyPlannedActualItem>();
  for (const d of periodDates) {
    dailyMap.set(d, { date: d, plannedSec: 0, actualSec: 0, overtimeSec: 0 });
  }

  let totalPlannedSec = 0;
  let totalActualSec = 0;
  let totalOvertimeSec = 0;

  // Group tasks by logical_date
  for (const task of periodTasks) {
    const entry = dailyMap.get(task.logical_date);
    if (task.target_duration_sec !== null) {
      totalPlannedSec += task.target_duration_sec;
      if (entry) entry.plannedSec += task.target_duration_sec;
    }

    const taskActual = sessionSecByTask.get(task.id) ?? 0;
    if (task.target_duration_sec !== null && taskActual > task.target_duration_sec) {
      const ot = taskActual - task.target_duration_sec;
      totalOvertimeSec += ot;
      if (entry) entry.overtimeSec += ot;
    }
  }

  for (const s of periodSessions) {
    const sec = getSessionDurationSec(s, nowMs);
    totalActualSec += sec;
    const entry = dailyMap.get(s.logical_date);
    if (entry) entry.actualSec += sec;
  }

  // 3. Time by Tag
  const tagInfoMap = new Map(activeTags.map((t) => [t.id, t]));
  const tagSeconds = new Map<string, number>(); // key = tagId or '__untagged__'

  for (const s of periodSessions) {
    const sec = getSessionDurationSec(s, nowMs);
    if (sec <= 0) continue;
    const task = taskMap.get(s.task_id);
    const tagIds = task?.tag_ids ?? [];
    if (tagIds.length === 0) {
      tagSeconds.set('__untagged__', (tagSeconds.get('__untagged__') ?? 0) + sec);
    } else {
      for (const tid of tagIds) {
        tagSeconds.set(tid, (tagSeconds.get(tid) ?? 0) + sec);
      }
    }
  }

  const totalTagSec = Array.from(tagSeconds.values()).reduce(
    (sum, v) => sum + v,
    0,
  );
  const timeByTag: TimeByTagItem[] = Array.from(tagSeconds.entries())
    .map(([key, sec]) => {
      if (key === '__untagged__') {
        return {
          tagId: null,
          tagName: 'Untagged',
          color: null,
          totalSec: sec,
          pct: totalTagSec > 0 ? Math.round((sec / totalTagSec) * 100) : 0,
        };
      }
      const tag = tagInfoMap.get(key);
      return {
        tagId: key,
        tagName: tag?.name ?? 'Unknown',
        color: tag?.color ?? null,
        totalSec: sec,
        pct: totalTagSec > 0 ? Math.round((sec / totalTagSec) * 100) : 0,
      };
    })
    .sort((a, b) => b.totalSec - a.totalSec);

  // 4. Streak & 84-day (12-week) Heatmap
  const tasksByDate = new Map<string, { total: number; completed: number }>();
  // Only compact date counters require all-time tasks; never retain the full history.
  await database.tasks.where('user_id').equals(input.userId).each(t => {
    if (t.deleted_at !== null || t.status === 'carried_over') return;
    const cur = tasksByDate.get(t.logical_date) ?? { total: 0, completed: 0 };
    cur.total += 1;
    if (t.status === 'completed') cur.completed += 1;
    tasksByDate.set(t.logical_date, cur);
  });

  const qualifyingDates = Array.from(tasksByDate.entries())
    .filter(([, counts]) => {
      if (counts.completed < 1 || counts.total === 0) return false;
      const pct = (counts.completed / counts.total) * 100;
      return pct >= thresholdPct;
    })
    .map(([date]) => date)
    .sort();

  const qualifyingSet = new Set(qualifyingDates);

  let bestStreak = 0;
  let running = 0;
  let prevDateStr: string | null = null;
  for (const d of qualifyingDates) {
    if (
      prevDateStr !== null &&
      format(addDays(parseLocalDate(prevDateStr), 1), 'yyyy-MM-dd') === d
    ) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > bestStreak) bestStreak = running;
    prevDateStr = d;
  }

  let currentStreak = 0;
  let streakCursor = qualifyingSet.has(todayLogical)
    ? parseLocalDate(todayLogical)
    : subDays(parseLocalDate(todayLogical), 1);

  while (qualifyingSet.has(format(streakCursor, 'yyyy-MM-dd'))) {
    currentStreak += 1;
    streakCursor = subDays(streakCursor, 1);
  }

  const sessionSecByDate = new Map<string, number>();
  for (const s of activeSessions) {
    const sec = getSessionDurationSec(s, nowMs);
    sessionSecByDate.set(
      s.logical_date,
      (sessionSecByDate.get(s.logical_date) ?? 0) + sec,
    );
  }

  const heatmapDates = enumerateDates(heatmapStart, todayLogical);
  const heatmap: HeatmapDayItem[] = heatmapDates.map((d) => {
    const totalSec = sessionSecByDate.get(d) ?? 0;
    return {
      date: d,
      totalSec,
      level: getHeatmapLevel(totalSec),
    };
  });

  // 5. Peak Focus Hours (24h)
  const hourlyTotals = new Array<number>(24).fill(0);
  for (const s of periodSessions) {
    accumulateSessionIntoHours(s, nowMs, hourlyTotals);
  }
  const peakFocusHours: PeakFocusHourItem[] = hourlyTotals.map((totalSec, hour) => ({
    hour,
    totalSec,
  }));

  // 6. Most Carried-Over Tasks
  const mostCarriedOver = periodTasks
    .filter((t) => t.carry_over_count > 0)
    .sort((a, b) => b.carry_over_count - a.carry_over_count)
    .map((t) => ({
      taskId: t.id,
      title: t.title,
      logical_date: t.logical_date,
      carry_over_count: t.carry_over_count,
    }));

  // 7. Stretch Adherence
  const periodStretch = activeStretchLogs.filter(
    (l) => l.logical_date >= startDate && l.logical_date <= endDate,
  );
  const stretchDailyMap = new Map<string, StretchDailyItem>();
  for (const d of periodDates) {
    stretchDailyMap.set(d, {
      date: d,
      completedCount: 0,
      snoozedCount: 0,
      totalTriggered: 0,
    });
  }

  let stretchCompleted = 0;
  let stretchSnoozed = 0;
  for (const log of periodStretch) {
    const dayEntry = stretchDailyMap.get(log.logical_date);
    if (log.action === 'completed' || log.action === 'quick_done') {
      stretchCompleted += 1;
      if (dayEntry) {
        dayEntry.completedCount += 1;
        dayEntry.totalTriggered += 1;
      }
    } else if (log.action === 'snoozed') {
      stretchSnoozed += 1;
      if (dayEntry) {
        dayEntry.snoozedCount += 1;
        dayEntry.totalTriggered += 1;
      }
    }
  }

  const totalTriggered = stretchCompleted + stretchSnoozed;
  const adherencePct =
    totalTriggered > 0
      ? Math.round((stretchCompleted / totalTriggered) * 100)
      : 0;

  return {
    period: input.period,
    startDate,
    endDate,
    completion: {
      completedCount,
      totalCount,
      completionPct,
    },
    plannedVsActual: {
      plannedSec: totalPlannedSec,
      actualSec: totalActualSec,
      overtimeSec: totalOvertimeSec,
      daily: periodDates.map((d) => dailyMap.get(d)!),
    },
    timeByTag,
    streak: {
      currentStreak,
      bestStreak,
      thresholdPct,
    },
    heatmap,
    peakFocusHours,
    mostCarriedOver,
    stretchAdherence: {
      completedCount: stretchCompleted,
      snoozedCount: stretchSnoozed,
      totalTriggered,
      adherencePct,
      daily: periodDates.map((d) => stretchDailyMap.get(d)!),
    },
  };
}
