import type { AlarmEvent, AudioPreferences, AudioRuntimeState } from '../types/audio';

export const ALARM_MAX_MS = 60_000;
export const AUDIO_LEASE_MS = 6_000;
export const DEFAULT_AUDIO_PREFERENCES: Readonly<AudioPreferences> = {
  alarmTone: 'classic', alarmVolume: 0.65, focusPreset: 'off', focusVolume: 0.35,
};

export function initialAudioState(userId: string): AudioRuntimeState {
  return { user_id: userId, preferences: { ...DEFAULT_AUDIO_PREFERENCES }, alarms: [], lease: null };
}

export function pendingAlarms(alarms: readonly AlarmEvent[]): AlarmEvent[] {
  return alarms.filter(alarm => alarm.acknowledged_at === null);
}

export function alarmDeadline(alarms: readonly AlarmEvent[], now: number): number | null {
  const audible = pendingAlarms(alarms).filter(alarm => alarm.ring_until > now);
  return audible.length ? Math.min(...audible.map(alarm => alarm.ring_until)) : null;
}

export function appendAlarm(state: AudioRuntimeState, event: Omit<AlarmEvent, 'ring_until' | 'acknowledged_at'>): AudioRuntimeState {
  if (state.alarms.some(alarm => alarm.id === event.id)) return state;
  const deadline = alarmDeadline(state.alarms, event.created_at) ?? event.created_at + ALARM_MAX_MS;
  return { ...state, alarms: [...state.alarms.slice(-49), { ...event, ring_until: deadline, acknowledged_at: null }] };
}

export function acknowledgeAlarms(state: AudioRuntimeState, now: number, matches: (alarm: AlarmEvent) => boolean): AudioRuntimeState {
  return { ...state, alarms: state.alarms.map(alarm =>
    alarm.acknowledged_at === null && matches(alarm) ? { ...alarm, acknowledged_at: now } : alarm) };
}

export function validateAudioPreferences(preferences: AudioPreferences): void {
  if (!['classic', 'digital', 'chime'].includes(preferences.alarmTone) ||
      !['off', 'rain', 'ocean', 'brown', 'lofi', 'piano', 'ambient'].includes(preferences.focusPreset) ||
      ![preferences.alarmVolume, preferences.focusVolume].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
    throw new Error('Invalid audio preferences');
  }
}
