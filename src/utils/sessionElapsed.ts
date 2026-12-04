import type { TimeSession } from '../types/models';

/** A sleeping tab can pass the work boundary; Pomodoro break is never work. */
export function sessionElapsedSec(session: TimeSession, nowMs: number): number {
  if (session.ended_at !== null) return session.duration_sec;
  const elapsed = Math.max(0, Math.floor((nowMs - Date.parse(session.started_at)) / 1000));
  return session.mode === 'pomodoro' && session.pomo_state
    ? Math.min(elapsed, session.pomo_state.work_target_sec) : elapsed;
}
