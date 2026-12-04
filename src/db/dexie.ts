import Dexie, { type Table } from 'dexie';
import type {
  PomoRuntimeState,
  RecurringRule,
  StretchLog,
  StretchRuntimeState,
  SyncOutboxItem,
  Tag,
  Task,
  TimeSession,
  UserSettings,
} from '../types/models';

export class CadenceDB extends Dexie {
  user_settings!: Table<UserSettings, string>;
  tags!: Table<Tag, string>;
  recurring_rules!: Table<RecurringRule, string>;
  tasks!: Table<Task, string>;
  time_sessions!: Table<TimeSession, string>;
  stretch_logs!: Table<StretchLog, string>;

  sync_outbox!: Table<SyncOutboxItem, number>;
  stretch_runtime_state!: Table<StretchRuntimeState, 'singleton'>;
  pomo_runtime_state!: Table<PomoRuntimeState, string>;

  constructor(dbName = 'cadence_db') {
    super(dbName);

    this.version(1).stores({
      user_settings: '&user_id, updated_at',
      tags: '&id, user_id, [user_id+deleted_at], updated_at',
      recurring_rules: '&id, user_id, [user_id+is_active], updated_at',
      tasks:
        '&id, user_id, logical_date, [user_id+logical_date], [user_id+recurring_rule_id+logical_date], status, sort_order, updated_at',
      time_sessions:
        '&id, user_id, task_id, logical_date, [user_id+logical_date], [task_id+ended_at], updated_at',
      stretch_logs: '&id, user_id, logical_date, [user_id+logical_date], updated_at',
      sync_outbox: '++id, table_name, record_id, [table_name+record_id], updated_at',
      stretch_runtime_state: '&id',
      pomo_runtime_state: '&task_id',
    });
  }
}

export const db = new CadenceDB();
