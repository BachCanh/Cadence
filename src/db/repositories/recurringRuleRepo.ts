import type {
  Priority,
  RecurringFrequency,
  RecurringRule,
  SubtaskTemplate,
} from '../../types/models';
import { type CadenceDB, db } from '../dexie';
import { enqueueOutbox } from './outbox';

export interface CreateRecurringRuleInput {
  id?: string;
  title: string;
  notes?: string | null;
  priority?: Priority;
  tag_ids?: string[];
  target_duration_sec?: number | null;
  scheduled_time?: string | null;
  is_deadline?: boolean;
  subtask_templates?: SubtaskTemplate[];
  frequency: RecurringFrequency;
  days_of_week?: number[] | null;
  day_of_month?: number | null;
  is_active?: boolean;
}

export type UpdateRecurringRulePatch = Partial<
  Omit<RecurringRule, 'id' | 'user_id' | 'updated_at' | 'deleted_at'>
>;

export async function listRecurringRules(
  userId: string,
  database: CadenceDB = db,
): Promise<RecurringRule[]> {
  const rows = await database.recurring_rules
    .where('user_id')
    .equals(userId)
    .toArray();
  return rows.filter((r) => r.deleted_at === null);
}

export async function createRecurringRule(
  userId: string,
  input: CreateRecurringRuleInput,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<RecurringRule> {
  const rule: RecurringRule = {
    id: input.id ?? crypto.randomUUID(),
    user_id: userId,
    title: input.title.trim(),
    notes: input.notes ?? null,
    priority: input.priority ?? 'none',
    tag_ids: input.tag_ids ?? [],
    target_duration_sec: input.target_duration_sec ?? null,
    scheduled_time: input.scheduled_time ?? null,
    is_deadline: input.is_deadline ?? false,
    subtask_templates: input.subtask_templates ?? [],
    frequency: input.frequency,
    days_of_week: input.frequency === 'weekly' ? (input.days_of_week ?? []) : null,
    day_of_month:
      input.frequency === 'monthly' ? (input.day_of_month ?? 1) : null,
    is_active: input.is_active ?? true,
    updated_at: nowIso,
    deleted_at: null,
  };

  await database.transaction(
    'rw',
    [database.recurring_rules, database.sync_outbox],
    async () => {
      await database.recurring_rules.add(rule);
      await enqueueOutbox(database, {
        userId,
        tableName: 'recurring_rules',
        recordId: rule.id,
        operation: 'upsert',
        updatedAt: nowIso,
      });
    },
  );

  return rule;
}

export async function updateRecurringRule(
  ruleId: string,
  patch: UpdateRecurringRulePatch,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<RecurringRule | null> {
  return database.transaction(
    'rw',
    [database.recurring_rules, database.sync_outbox],
    async () => {
      const existing = await database.recurring_rules.get(ruleId);
      if (!existing || existing.deleted_at !== null) {
        return null;
      }

      const updated: RecurringRule = {
        ...existing,
        ...patch,
        title: patch.title !== undefined ? patch.title.trim() : existing.title,
        updated_at: nowIso,
      };

      await database.recurring_rules.put(updated);
      await enqueueOutbox(database, {
        userId: existing.user_id,
        tableName: 'recurring_rules',
        recordId: ruleId,
        operation: 'upsert',
        updatedAt: nowIso,
      });

      return updated;
    },
  );
}

export async function softDeleteRecurringRule(
  ruleId: string,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<boolean> {
  return database.transaction(
    'rw',
    [database.recurring_rules, database.sync_outbox],
    async () => {
      const existing = await database.recurring_rules.get(ruleId);
      if (!existing || existing.deleted_at !== null) {
        return false;
      }

      await database.recurring_rules.update(ruleId, {
        deleted_at: nowIso,
        updated_at: nowIso,
      });

      await enqueueOutbox(database, {
        userId: existing.user_id,
        tableName: 'recurring_rules',
        recordId: ruleId,
        operation: 'delete',
        updatedAt: nowIso,
      });

      return true;
    },
  );
}
