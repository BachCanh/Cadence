import { addDays, addMinutes, format, subMinutes } from 'date-fns';

export interface SessionCutoffSegment {
  logical_date: string;
  started_at: string;
  ended_at: string;
  duration_sec: number;
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? new Date(value.getTime()) : new Date(value);
}

function getNextCutoffBoundary(logicalDate: string, cutoffMinutes: number): Date {
  const [yearStr, monthStr, dayStr] = logicalDate.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  // Local midnight of logicalDate + 1 day, shifted forward by cutoffMinutes
  const logicalDayMidnight = new Date(year, month - 1, day, 0, 0, 0, 0);
  const nextDayMidnight = addDays(logicalDayMidnight, 1);
  return addMinutes(nextDayMidnight, cutoffMinutes);
}

/**
 * Computes the logical date (YYYY-MM-DD) for a timestamp by subtracting
 * `cutoffMinutes` and reading the local calendar date.
 */
export function getLogicalDate(
  timestamp: Date | string,
  cutoffMinutes: number,
): string {
  const date = toDate(timestamp);
  const shifted = subMinutes(date, cutoffMinutes);
  return format(shifted, 'yyyy-MM-dd');
}

/**
 * Splits a time interval [startedAt, endedAt] at every `cutoffMinutes` boundary
 * (supporting multi-day spans). Zero-second segments are omitted.
 */
export function splitSessionAcrossCutoffs(
  startedAt: Date | string,
  endedAt: Date | string,
  cutoffMinutes: number,
): SessionCutoffSegment[] {
  const start = toDate(startedAt);
  const end = toDate(endedAt);

  if (end.getTime() <= start.getTime()) {
    return [];
  }

  const segments: SessionCutoffSegment[] = [];
  let cursor = start;

  while (cursor.getTime() < end.getTime()) {
    const logicalDate = getLogicalDate(cursor, cutoffMinutes);
    const nextBoundary = getNextCutoffBoundary(logicalDate, cutoffMinutes);
    const segmentEnd =
      nextBoundary.getTime() < end.getTime() ? nextBoundary : end;

    const durationSec = Math.floor(
      (segmentEnd.getTime() - cursor.getTime()) / 1000,
    );

    if (durationSec > 0) {
      segments.push({
        logical_date: logicalDate,
        started_at: cursor.toISOString(),
        ended_at: segmentEnd.toISOString(),
        duration_sec: durationSec,
      });
    }

    // Safeguard against infinite loop if boundary does not advance
    if (segmentEnd.getTime() <= cursor.getTime()) {
      break;
    }

    cursor = segmentEnd;
  }

  return segments;
}
