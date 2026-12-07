import type { Priority, Subtask, Task, TaskStatus } from '../../types/models';
import { getMidSortOrder } from '../../utils/format';
import { type CadenceDB, db } from '../dexie';
import { enqueueOutbox } from './outbox';
import { dismissAlarms } from './audioRepo';

export interface CreateTaskInput {
  id?: string;
  logical_date: string;
  title: string;
  notes?: string | null;
  priority?: Priority;
  tag_ids?: string[];
  subtasks?: Subtask[];
  target_duration_sec?: number | null;
  scheduled_time?: string | null;
  is_deadline?: boolean;
  status?: TaskStatus;
  completed_at?: string | null;
  is_overtime?: boolean;
  sort_order?: number;
  recurring_rule_id?: string | null;
  carried_from_task_id?: string | null;
  carry_over_count?: number;
  previous_logged_sec?: number;
}

export type UpdateTaskPatch = Partial<
  Omit<Task, 'id' | 'user_id' | 'updated_at' | 'deleted_at'>
>;

export async function getTaskById(
  taskId: string,
  database: CadenceDB = db,
): Promise<Task | undefined> {
  const task = await database.tasks.get(taskId);
  if (!task || task.deleted_at !== null) {
    return undefined;
  }
  return task;
}

export async function listTasksByDate(
  userId: string,
  logicalDate: string,
  database: CadenceDB = db,
): Promise<Task[]> {
  const rows = await database.tasks
    .where('[user_id+logical_date]')
    .equals([userId, logicalDate])
    .toArray();
  return rows
    .filter((t) => t.deleted_at === null)
    .sort((a, b) => a.sort_order - b.sort_order);
}

export async function createTask(
  userId: string,
  input: CreateTaskInput,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<Task> {
  return database.transaction(
    'rw',
    [database.tasks, database.sync_outbox],
    async () => {
      let sortOrder = input.sort_order;
      if (sortOrder === undefined) {
        const existingForDay = await database.tasks
          .where('[user_id+logical_date]')
          .equals([userId, input.logical_date])
          .toArray();
        const activeForDay = existingForDay.filter((t) => t.deleted_at === null);
        const maxOrder = activeForDay.reduce<number | null>(
          (max, t) => (max === null || t.sort_order > max ? t.sort_order : max),
          null,
        );
        sortOrder = getMidSortOrder(maxOrder, null);
      }

      const task: Task = {
        id: input.id ?? crypto.randomUUID(),
        user_id: userId,
        logical_date: input.logical_date,
        title: input.title.trim(),
        notes: input.notes ?? null,
        priority: input.priority ?? 'none',
        tag_ids: input.tag_ids ?? [],
        subtasks: input.subtasks ?? [],
        target_duration_sec: input.target_duration_sec ?? null,
        scheduled_time: input.scheduled_time ?? null,
        is_deadline: input.is_deadline ?? false,
        status: input.status ?? 'todo',
        completed_at: input.completed_at ?? null,
        is_overtime: input.is_overtime ?? false,
        sort_order: sortOrder,
        recurring_rule_id: input.recurring_rule_id ?? null,
        carried_from_task_id: input.carried_from_task_id ?? null,
        carry_over_count: input.carry_over_count ?? 0,
        previous_logged_sec: input.previous_logged_sec ?? 0,
        updated_at: nowIso,
        deleted_at: null,
      };

      await database.tasks.add(task);
      await enqueueOutbox(database, {
        userId,
        tableName: 'tasks',
        recordId: task.id,
        operation: 'upsert',
        updatedAt: nowIso,
      });

      return task;
    },
  );
}

export async function updateTask(
  taskId: string,
  patch: UpdateTaskPatch,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<Task | null> {
  return database.transaction(
    'rw',
    [database.tasks, database.sync_outbox, database.audio_runtime_state],
    async () => {
      const existing = await database.tasks.get(taskId);
      if (!existing || existing.deleted_at !== null) {
        return null;
      }

      const updated: Task = {
        ...existing,
        ...patch,
        title: patch.title !== undefined ? patch.title.trim() : existing.title,
        // Two edits in one millisecond still need distinct LWW revisions.
        updated_at: new Date(Math.max(Date.parse(nowIso), Date.parse(existing.updated_at) + 1)).toISOString(),
      };

      await database.tasks.put(updated);
      if (patch.status !== undefined) await dismissAlarms(existing.user_id, { taskId }, database, Date.parse(nowIso));
      await enqueueOutbox(database, {
        userId: existing.user_id,
        tableName: 'tasks',
        recordId: taskId,
        operation: 'upsert',
        updatedAt: updated.updated_at,
      });

      return updated;
    },
  );
}

export async function softDeleteTask(
  taskId: string,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<boolean> {
  return database.transaction(
    'rw',
    [database.tasks, database.sync_outbox, database.audio_runtime_state],
    async () => {
      const existing = await database.tasks.get(taskId);
      if (!existing || existing.deleted_at !== null) {
        return false;
      }

      await database.tasks.update(taskId, {
        deleted_at: nowIso,
        updated_at: nowIso,
      });

      await dismissAlarms(existing.user_id, { taskId }, database, Date.parse(nowIso));

      await enqueueOutbox(database, {
        userId: existing.user_id,
        tableName: 'tasks',
        recordId: taskId,
        operation: 'delete',
        updatedAt: nowIso,
      });

      return true;
    },
  );
}

export async function updateTaskSortOrder(
  taskId: string,
  sortOrder: number,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<Task | null> {
  return updateTask(taskId, { sort_order: sortOrder }, database, nowIso);
}

export async function addSubtask(
  taskId: string,
  title: string,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<Task | null> {
  return database.transaction(
    'rw',
    [database.tasks, database.sync_outbox],
    async () => {
      const existing = await database.tasks.get(taskId);
      if (!existing || existing.deleted_at !== null) {
        return null;
      }

      const maxOrder = existing.subtasks.reduce<number | null>(
        (max, s) => (max === null || s.sort_order > max ? s.sort_order : max),
        null,
      );

      const newSubtask: Subtask = {
        id: crypto.randomUUID(),
        title: title.trim(),
        completed: false,
        sort_order: getMidSortOrder(maxOrder, null),
      };

      const updated: Task = {
        ...existing,
        subtasks: [...existing.subtasks, newSubtask],
        updated_at: nowIso,
      };

      await database.tasks.put(updated);
      await enqueueOutbox(database, {
        userId: existing.user_id,
        tableName: 'tasks',
        recordId: taskId,
        operation: 'upsert',
        updatedAt: nowIso,
      });

      return updated;
    },
  );
}

/**
 * Toggles a subtask's `completed` flag.
 * Hard Invariant: completing 100% of subtasks NEVER auto-completes the parent task.
 */
export async function toggleSubtask(
  taskId: string,
  subtaskId: string,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<Task | null> {
  return database.transaction(
    'rw',
    [database.tasks, database.sync_outbox],
    async () => {
      const existing = await database.tasks.get(taskId);
      if (!existing || existing.deleted_at !== null) {
        return null;
      }

      let found = false;
      const subtasks = existing.subtasks.map((s) => {
        if (s.id === subtaskId) {
          found = true;
          return { ...s, completed: !s.completed };
        }
        return s;
      });

      if (!found) {
        return existing;
      }

      const updated: Task = {
        ...existing,
        subtasks,
        updated_at: nowIso,
      };

      await database.tasks.put(updated);
      await enqueueOutbox(database, {
        userId: existing.user_id,
        tableName: 'tasks',
        recordId: taskId,
        operation: 'upsert',
        updatedAt: nowIso,
      });

      return updated;
    },
  );
}

export async function removeSubtask(
  taskId: string,
  subtaskId: string,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<Task | null> {
  return database.transaction(
    'rw',
    [database.tasks, database.sync_outbox],
    async () => {
      const existing = await database.tasks.get(taskId);
      if (!existing || existing.deleted_at !== null) {
        return null;
      }

      const subtasks = existing.subtasks.filter((s) => s.id !== subtaskId);
      const updated: Task = {
        ...existing,
        subtasks,
        updated_at: nowIso,
      };

      await database.tasks.put(updated);
      await enqueueOutbox(database, {
        userId: existing.user_id,
        tableName: 'tasks',
        recordId: taskId,
        operation: 'upsert',
        updatedAt: nowIso,
      });

      return updated;
    },
  );
}
