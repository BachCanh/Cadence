export type AlarmTone = 'classic' | 'digital' | 'chime';
export type FocusPreset = 'off' | 'rain' | 'ocean' | 'brown' | 'lofi' | 'piano' | 'ambient';
export type AlarmKind = 'target_reached' | 'pomo_work_completed' | 'pomo_break_completed' | 'stretch_prompt' | 'stretch_break_completed';

export interface AudioPreferences {
  alarmTone: AlarmTone;
  alarmVolume: number;
  focusPreset: FocusPreset;
  focusVolume: number;
}

export interface AlarmEvent {
  id: string;
  kind: AlarmKind;
  task_id: string | null;
  message: string;
  created_at: number;
  ring_until: number;
  acknowledged_at: number | null;
}

export interface AudioRuntimeState {
  user_id: string;
  preferences: AudioPreferences;
  alarms: AlarmEvent[];
  lease: { owner: string; until: number } | null;
}
