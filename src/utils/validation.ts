/** Numeric settings use minutes, bounded to one day; cycles are bounded to 100. */
export const SETTINGS_NUMBER_LIMITS = {
  day_cutoff_minutes: [0, 1439], pomo_work_min: [1, 1440], pomo_short_break_min: [1, 1440],
  pomo_long_break_min: [1, 1440], pomo_cycles_before_long: [1, 100], alert_interval_min: [1, 1440],
  streak_threshold_pct: [0, 100], stretch_interval_min: [1, 1440], stretch_duration_min: [1, 10],
  stretch_idle_reset_min: [1, 1440], stretch_snooze_min: [1, 1440],
} as const;

export function isValidSessionRange(start: Date | string, end: Date | string): boolean {
  const a = new Date(start).getTime(), b = new Date(end).getTime();
  return Number.isFinite(a) && Number.isFinite(b) && b > a && (b - a) / 1000 <= 2147483647;
}
