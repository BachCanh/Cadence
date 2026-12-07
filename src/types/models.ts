export const LOCAL_GUEST_USER_ID = 'local_guest' as const;

export type ThemeMode = 'system' | 'light' | 'dark';
export type VoiceLang = 'vi-VN' | 'en-US';
export type Priority = 'none' | 'low' | 'medium' | 'high';
export type RecurringFrequency = 'daily' | 'weekly' | 'monthly';
export type TaskStatus = 'todo' | 'in_progress' | 'completed' | 'carried_over';
export type TimerMode = 'stopwatch' | 'pomodoro';
export type StretchAction = 'completed' | 'quick_done' | 'snoozed';

export type SyncTableName =
  | 'user_settings'
  | 'tags'
  | 'recurring_rules'
  | 'tasks'
  | 'time_sessions'
  | 'stretch_logs';

export type SyncOperation = 'upsert' | 'delete';

export type StretchRuntimeStatus =
  | 'idle'
  | 'tracking'
  | 'prompting'
  | 'resting'
  | 'ready_to_resume';

export type PomoPhase = 'work' | 'short_break' | 'long_break';

export interface StretchChecklistItem {
  id: string;
  text: string;
  sort_order: number;
}

export interface SubtaskTemplate {
  title: string;
}

export interface Subtask {
  id: string;
  title: string;
  completed: boolean;
  sort_order: number;
}

export interface PomoSessionState {
  cycle: number;
  work_target_sec: number;
}

// --- 6 Synced Tables (Dexie + Supabase) ---

export interface UserSettings {
  user_id: string;
  theme: ThemeMode;
  day_cutoff_minutes: number;
  pomo_work_min: number;
  pomo_short_break_min: number;
  pomo_long_break_min: number;
  pomo_cycles_before_long: number;
  alert_enabled: boolean;
  alert_interval_min: number;
  sound_enabled: boolean;
  streak_threshold_pct: number;
  voice_lang: VoiceLang;
  stretch_enabled: boolean;
  stretch_interval_min: number;
  stretch_duration_min: number;
  stretch_idle_reset_min: number;
  stretch_snooze_min: number;
  stretch_checklist: StretchChecklistItem[];
  updated_at: string;
}

export interface Tag {
  id: string;
  user_id: string;
  name: string;
  color: string;
  is_default: boolean;
  updated_at: string;
  deleted_at: string | null;
}

export interface RecurringRule {
  id: string;
  user_id: string;
  title: string;
  notes: string | null;
  priority: Priority;
  tag_ids: string[];
  target_duration_sec: number | null;
  scheduled_time: string | null;
  is_deadline: boolean;
  subtask_templates: SubtaskTemplate[];
  frequency: RecurringFrequency;
  days_of_week: number[] | null;
  day_of_month: number | null;
  is_active: boolean;
  updated_at: string;
  deleted_at: string | null;
}

export interface Task {
  id: string;
  user_id: string;
  logical_date: string;
  title: string;
  notes: string | null;
  priority: Priority;
  tag_ids: string[];
  subtasks: Subtask[];
  target_duration_sec: number | null;
  scheduled_time: string | null;
  is_deadline: boolean;
  status: TaskStatus;
  completed_at: string | null;
  is_overtime: boolean;
  sort_order: number;
  recurring_rule_id: string | null;
  carried_from_task_id: string | null;
  carry_over_count: number;
  previous_logged_sec: number;
  updated_at: string;
  deleted_at: string | null;
}

export interface TimeSession {
  id: string;
  user_id: string;
  task_id: string;
  logical_date: string;
  started_at: string;
  ended_at: string | null;
  duration_sec: number;
  mode: TimerMode;
  pomo_state: PomoSessionState | null;
  is_manual: boolean;
  updated_at: string;
  deleted_at: string | null;
}

export interface StretchLog {
  id: string;
  user_id: string;
  logical_date: string;
  triggered_at: string;
  action: StretchAction;
  break_duration_sec: number;
  updated_at: string;
  deleted_at: string | null;
}

// --- Local-Only Tables (IndexedDB only, never synced; audio types in audio.ts) ---

export interface SyncOutboxItem {
  id?: number;
  user_id: string;
  revision: string;
  replace?: { ids: Partial<Record<SyncTableName, string[]>> };
  table_name: SyncTableName;
  record_id: string;
  operation: SyncOperation;
  updated_at: string;
}

export interface StretchRuntimeState {
  id: string;
  user_id: string;
  status: StretchRuntimeStatus;
  accumulated_active_sec: number;
  last_tick_at: string | null;
  idle_since: string | null;
  snooze_until: string | null;
  break_started_at: string | null;
  break_target_sec: number | null;
  paused_task_ids: string[];
  updated_at: string;
  scheduled_alert_receipts?: string[];
}

export interface PomoRuntimeState {
  task_id: string;
  user_id: string;
  phase: PomoPhase;
  cycle: number;
  phase_started_at: string;
  phase_target_sec: number;
  updated_at: string;
  break_notified_at?: string;
}
