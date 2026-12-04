import { describe, expect, it } from 'vitest';
import { formatPreviousLogged, getMidSortOrder } from '../format';
import { getLogicalDate, splitSessionAcrossCutoffs } from '../logicalDate';

describe('logicalDate utilities', () => {
  it('computes logical_date with 02:00 (120 min) cutoff', () => {
    const beforeCutoff = new Date(2026, 11, 4, 1, 45, 0); // 2026-12-04 01:45 local
    const atCutoff = new Date(2026, 11, 4, 2, 0, 0); // 2026-12-04 02:00 local
    const afterCutoff = new Date(2026, 11, 4, 2, 15, 0); // 2026-12-04 02:15 local

    expect(getLogicalDate(beforeCutoff, 120)).toBe('2026-12-03');
    expect(getLogicalDate(atCutoff, 120)).toBe('2026-12-04');
    expect(getLogicalDate(afterCutoff, 120)).toBe('2026-12-04');
  });

  it('splits a 01:45–02:15 session across 02:00 cutoff into two 15m segments on 2 logical dates', () => {
    const start = new Date(2026, 11, 4, 1, 45, 0);
    const end = new Date(2026, 11, 4, 2, 15, 0);

    const segments = splitSessionAcrossCutoffs(start, end, 120);

    expect(segments).toHaveLength(2);
    expect(segments[0]).toEqual({
      logical_date: '2026-12-03',
      started_at: new Date(2026, 11, 4, 1, 45, 0).toISOString(),
      ended_at: new Date(2026, 11, 4, 2, 0, 0).toISOString(),
      duration_sec: 900,
    });
    expect(segments[1]).toEqual({
      logical_date: '2026-12-04',
      started_at: new Date(2026, 11, 4, 2, 0, 0).toISOString(),
      ended_at: new Date(2026, 11, 4, 2, 15, 0).toISOString(),
      duration_sec: 900,
    });
  });

  it('splits a multi-day session across multiple cutoff boundaries and omits 0s segments', () => {
    const start = new Date(2026, 11, 4, 1, 0, 0); // logical 2026-12-03
    const end = new Date(2026, 11, 5, 3, 0, 0); // logical 2026-12-05

    const segments = splitSessionAcrossCutoffs(start, end, 120);

    expect(segments).toHaveLength(3);
    expect(segments.map((s) => s.logical_date)).toEqual([
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ]);
    expect(segments.map((s) => s.duration_sec)).toEqual([3600, 86400, 3600]);

    // Zero or negative duration returns empty
    expect(splitSessionAcrossCutoffs(start, start, 120)).toEqual([]);
    expect(splitSessionAcrossCutoffs(end, start, 120)).toEqual([]);
  });
});

describe('format utilities', () => {
  it('formats previous_logged_sec per Spec Patch v1.1', () => {
    expect(formatPreviousLogged(0)).toBeNull();
    expect(formatPreviousLogged(-10)).toBeNull();
    expect(formatPreviousLogged(25)).toBe('Đã làm 1m trước đó');
    expect(formatPreviousLogged(900)).toBe('Đã làm 15m trước đó');
    expect(formatPreviousLogged(3599)).toBe('Đã làm 59m trước đó');
    expect(formatPreviousLogged(3600)).toBe('Đã làm 1h 0m trước đó');
    expect(formatPreviousLogged(5400)).toBe('Đã làm 1h 30m trước đó');
  });

  it('computes fractional sort_order via getMidSortOrder', () => {
    expect(getMidSortOrder(null, null)).toBe(1000);
    expect(getMidSortOrder(1000, null)).toBe(2000);
    expect(getMidSortOrder(null, 1000)).toBe(0);
    expect(getMidSortOrder(1000, 2000)).toBe(1500);
  });
});
