import Dexie, { type Table } from 'dexie';
import type { AudioRuntimeState } from '../types/audio';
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
  stretch_runtime_state!: Table<StretchRuntimeState, string>;
  pomo_runtime_state!: Table<PomoRuntimeState, string>;
  audio_runtime_state!: Table<AudioRuntimeState, string>;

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

    this.version(2).stores({
      sync_outbox: '++id, user_id, table_name, record_id, [table_name+record_id], updated_at',
      stretch_runtime_state: '&id, user_id',
      pomo_runtime_state: '&task_id, user_id',
    }).upgrade(async (tx) => {
      // Preserve a break if all paused tasks prove its owner. Otherwise discard
      // only ambiguous runtime, never work history or pending writes.
      const legacy = await tx.table('stretch_runtime_state').get('singleton');
      await tx.table('stretch_runtime_state').clear();
      if (legacy?.paused_task_ids?.length) {
        const tasks = await tx.table('tasks').bulkGet(legacy.paused_task_ids);
        const owners = new Set(tasks.map(task => task?.user_id));
        const owner = [...owners][0];
        if (owners.size === 1 && owner) {
          await tx.table('stretch_runtime_state').put({ ...legacy, id: owner, user_id: owner });
        }
      }
      for (const row of await tx.table('pomo_runtime_state').toArray()) {
        const task = await tx.table('tasks').get(row.task_id);
        if (task) await tx.table('pomo_runtime_state').put({ ...row, user_id: task.user_id });
        else await tx.table('pomo_runtime_state').delete(row.task_id);
      }
      for (const row of await tx.table('sync_outbox').toArray()) {
        const record = await tx.table(row.table_name).get(row.record_id);
        await tx.table('sync_outbox').put({
          ...row, user_id: record?.user_id ?? '', revision: crypto.randomUUID(),
        });
      }
    });

    this.version(3).stores({}).upgrade(async (tx) => {
      // Evolve the local runtime envelope without adding a fourth local store.
      await tx.table('stretch_runtime_state').toCollection().modify((state) => {
        state.scheduled_alert_receipts ??= [];
      });
    });

    this.version(4).stores({ audio_runtime_state: '&user_id' });
  }
}

export const db = new CadenceDB();
