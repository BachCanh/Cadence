import type { CadenceBackupPayload } from './backupEngine';
import type { Tag, TimeSession, UserSettings } from '../types/models';
import { SETTINGS_NUMBER_LIMITS } from '../utils/validation';

type Check = (value: unknown, path: string) => void;
const fail = (path: string): never => { throw new Error(`Invalid backup field: ${path}`); };
const text: Check = (v, p) => { if (typeof v !== 'string') fail(p); };
const nonempty: Check = (v, p) => { text(v, p); if (!(v as string).trim()) fail(p); };
const bool: Check = (v, p) => { if (typeof v !== 'boolean') fail(p); };
const num: Check = (v, p) => { if (typeof v !== 'number' || !Number.isFinite(v)) fail(p); };
const int = (min = 0, max = 2147483647): Check => (v, p) => {
  num(v, p); if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) fail(p);
};
const oneOf = (...values: unknown[]): Check => (v, p) => { if (!values.includes(v)) fail(p); };
const nullable = (check: Check): Check => (v, p) => { if (v !== null) check(v, p); };
const uuid: Check = (v, p) => {
  if (typeof v !== 'string' || !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(v)) fail(p);
};
const timestamp: Check = (v, p) => {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v) || !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0, 19) !== v.slice(0, 19)) fail(p);
};
const date: Check = (v, p) => {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v) ||
    !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v) fail(p);
};
const time: Check = (v, p) => { if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) fail(p); };
const color: Check = (v, p) => { if (typeof v !== 'string' || !/^#[\da-f]{6}$/i.test(v)) fail(p); };
const object = (fields: Record<string, Check>): Check => (v, p) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail(p);
  const row = v as Record<string, unknown>;
  for (const [key, check] of Object.entries(fields)) check(row[key], `${p}.${key}`);
  for (const key of Object.keys(row)) if (!(key in fields)) fail(`${p}.${key}`);
};
const array = (check: Check): Check => (v, p) => {
  if (!Array.isArray(v)) fail(p);
  for (let i = 0; i < (v as unknown[]).length; i++) check((v as unknown[])[i], `${p}[${i}]`);
};
const common = { id: uuid, user_id: nonempty, updated_at: timestamp, deleted_at: nullable(timestamp) };
const priority = oneOf('none', 'low', 'medium', 'high');
const planning = {
  title: nonempty, notes: nullable(text), priority, tag_ids: array(uuid),
  target_duration_sec: nullable(int(1)), scheduled_time: nullable(time), is_deadline: bool,
};
const settings = object({
  user_id: nonempty, theme: oneOf('system', 'light', 'dark'), day_cutoff_minutes: int(0, 1439),
  ...Object.fromEntries(Object.entries(SETTINGS_NUMBER_LIMITS).map(([key, [min, max]]) => [key, int(min, max)])),
  alert_enabled: bool, sound_enabled: bool,
  voice_lang: oneOf('vi-VN', 'en-US'), stretch_enabled: bool,
  stretch_checklist: array(object({ id: nonempty, text: nonempty, sort_order: num })), updated_at: timestamp,
});
const sessionShape = object({
  ...common, task_id: uuid, logical_date: date, started_at: timestamp, ended_at: nullable(timestamp),
  duration_sec: int(), mode: oneOf('stopwatch', 'pomodoro'),
  pomo_state: nullable(object({ cycle: int(1), work_target_sec: int(1) })), is_manual: bool,
});
const tagShape = object({ ...common, name: nonempty, color, is_default: bool });
export function assertTag(value: unknown): asserts value is Tag { tagShape(value, 'tag'); }
export function assertUserSettings(value: unknown): asserts value is UserSettings { settings(value, 'settings'); }
export function assertTimeSession(value: unknown): asserts value is TimeSession {
  sessionShape(value, 'time_session');
  const row = value as TimeSession;
  if (row.mode === 'stopwatch' && row.pomo_state !== null) fail('time_session.pomo_state');
  if (row.ended_at === null) {
    if (row.duration_sec !== 0 || row.is_manual) fail('time_session.ended_at');
  } else if (Date.parse(row.ended_at) < Date.parse(row.started_at) ||
    row.duration_sec > Math.floor((Date.parse(row.ended_at) - Date.parse(row.started_at)) / 1000)) fail('time_session.duration_sec');
}
const schema = object({
  schema_version: oneOf(1), exported_at: timestamp, settings: nullable(settings),
  tags: array(assertTag),
  recurring_rules: array(object({
    ...common, ...planning, subtask_templates: array(object({ title: nonempty })),
    frequency: oneOf('daily', 'weekly', 'monthly'), days_of_week: nullable(array(int(1, 7))),
    day_of_month: nullable(int(1, 31)), is_active: bool,
  })),
  tasks: array(object({
    ...common, ...planning, logical_date: date,
    subtasks: array(object({ id: nonempty, title: nonempty, completed: bool, sort_order: num })),
    status: oneOf('todo', 'in_progress', 'completed', 'carried_over'), completed_at: nullable(timestamp),
    is_overtime: bool, sort_order: num, recurring_rule_id: nullable(uuid), carried_from_task_id: nullable(uuid),
    carry_over_count: int(), previous_logged_sec: int(),
  })),
  time_sessions: array(assertTimeSession),
  stretch_logs: array(object({
    ...common, logical_date: date, triggered_at: timestamp,
    action: oneOf('completed', 'quick_done', 'snoozed'), break_duration_sec: int(),
  })),
});

/** Full record and graph validation, before opening any write transaction. */
export function assertBackupPayload(value: unknown): asserts value is CadenceBackupPayload {
  schema(value, 'backup');
  const data = value as CadenceBackupPayload;
  const owner = data.settings?.user_id ?? [...data.tags, ...data.recurring_rules, ...data.tasks, ...data.time_sessions, ...data.stretch_logs][0]?.user_id;
  for (const key of ['tags', 'recurring_rules', 'tasks', 'time_sessions', 'stretch_logs'] as const) {
    const seen = new Set<string>();
    for (const row of data[key]) {
      if (seen.has(row.id) || row.user_id !== owner) fail(`${key}.${row.id}`);
      seen.add(row.id);
    }
  }
  const tags = new Set(data.tags.map(r => r.id));
  const rules = new Set(data.recurring_rules.map(r => r.id));
  const tasks = new Set(data.tasks.map(r => r.id));
  const recurring = new Set<string>();
  for (const row of [...data.tasks, ...data.recurring_rules]) {
    if (row.tag_ids.some(id => !tags.has(id))) fail(`${row.id}.tag_ids`);
  }
  for (const rule of data.recurring_rules) {
    if (rule.frequency === 'weekly' && !rule.days_of_week?.length) fail(`${rule.id}.days_of_week`);
    if (rule.frequency === 'monthly' && rule.day_of_month === null) fail(`${rule.id}.day_of_month`);
  }
  for (const task of data.tasks) {
    if (task.recurring_rule_id && !rules.has(task.recurring_rule_id)) fail(`${task.id}.recurring_rule_id`);
    if (task.carried_from_task_id && !tasks.has(task.carried_from_task_id)) fail(`${task.id}.carried_from_task_id`);
    if (task.recurring_rule_id && !task.deleted_at) {
      const key = `${task.recurring_rule_id}/${task.logical_date}`;
      if (recurring.has(key)) fail(`${task.id}.recurring_rule_id`);
      recurring.add(key);
    }
  }
  for (const session of data.time_sessions) {
    if (!tasks.has(session.task_id)) fail(`${session.id}.task_id`);
    if (session.ended_at && Date.parse(session.ended_at) < Date.parse(session.started_at)) fail(`${session.id}.ended_at`);
    if (session.mode === 'stopwatch' && session.pomo_state !== null) fail(`${session.id}.pomo_state`);
  }
}
