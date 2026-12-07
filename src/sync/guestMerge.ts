import { type CadenceDB, db } from '../db/dexie';
import { enqueueOutbox } from '../db/repositories/outbox';
import { DEFAULT_SEED_UPDATED_AT } from '../db/seed';
import { LOCAL_GUEST_USER_ID, type Tag } from '../types/models';

export interface GuestMergeResult {
  migratedCount: number;
}

/**
 * Migrates all `local_guest` records across the 6 synced tables to `userId`,
 * preserving each record's original `updated_at` so local default seeds never
 * overwrite newer Cloud settings during LWW merge. Idempotent.
 */
export async function mergeGuestDataToUser(
  userId: string,
  database: CadenceDB = db,
): Promise<GuestMergeResult> {
  if (!userId || userId === LOCAL_GUEST_USER_ID) {
    return { migratedCount: 0 };
  }

  let migratedCount = 0;

  await database.transaction(
    'rw',
    [
      database.user_settings,
      database.tags,
      database.recurring_rules,
      database.tasks,
      database.time_sessions,
      database.stretch_logs,
      database.sync_outbox,
      database.stretch_runtime_state,
      database.pomo_runtime_state,
      database.audio_runtime_state,
    ],
    async () => {
      const guestAudio = await database.audio_runtime_state.get(LOCAL_GUEST_USER_ID);
      if (guestAudio && !await database.audio_runtime_state.get(userId)) {
        await database.audio_runtime_state.put({ ...guestAudio, user_id: userId, alarms: [], lease: null });
      }
      await database.audio_runtime_state.delete(LOCAL_GUEST_USER_ID);
      // Move Guest runtime with its work graph, leaving the next Guest session clean.
      for (const runtime of await database.pomo_runtime_state.where('user_id').equals(LOCAL_GUEST_USER_ID).toArray()) {
        await database.pomo_runtime_state.put({ ...runtime, user_id: userId });
      }
      const guestRuntime = await database.stretch_runtime_state.get(LOCAL_GUEST_USER_ID);
      if (guestRuntime && !await database.stretch_runtime_state.get(userId)) {
        await database.stretch_runtime_state.put({ ...guestRuntime, id: userId, user_id: userId });
      }
      await database.stretch_runtime_state.delete(LOCAL_GUEST_USER_ID);
      // 1. user_settings (PK = user_id)
      const guestSettings = await database.user_settings.get(LOCAL_GUEST_USER_ID);
      if (guestSettings) {
        const existingUserSettings = await database.user_settings.get(userId);
        const isUntouchedDefault =
          guestSettings.updated_at === DEFAULT_SEED_UPDATED_AT;
        const shouldMigrate =
          !existingUserSettings ||
          (!isUntouchedDefault &&
            Date.parse(guestSettings.updated_at) >
              Date.parse(existingUserSettings.updated_at));

        if (shouldMigrate) {
          const migratedSettings = {
            ...guestSettings,
            user_id: userId,
          };
          await database.user_settings.put(migratedSettings);
          await enqueueOutbox(database, {
            userId,
            tableName: 'user_settings',
            recordId: userId,
            operation: 'upsert',
            updatedAt: guestSettings.updated_at,
          });
          migratedCount += 1;
        }
        await database.user_settings.delete(LOCAL_GUEST_USER_ID);
      }

      // Pre-fetch guest rules & tasks so we know which default tags are actually referenced
      const guestRules = await database.recurring_rules
        .where('user_id')
        .equals(LOCAL_GUEST_USER_ID)
        .toArray();
      const guestTasks = await database.tasks
        .where('user_id')
        .equals(LOCAL_GUEST_USER_ID)
        .toArray();

      const referencedGuestTagIds = new Set<string>();
      for (const rule of guestRules) {
        for (const tagId of rule.tag_ids) {
          referencedGuestTagIds.add(tagId);
        }
      }
      for (const task of guestTasks) {
        for (const tagId of task.tag_ids) {
          referencedGuestTagIds.add(tagId);
        }
      }

      // 2. tags
      const guestTags = await database.tags
        .where('user_id')
        .equals(LOCAL_GUEST_USER_ID)
        .toArray();
      const existingUserTags = await database.tags
        .where('user_id')
        .equals(userId)
        .toArray();

      const existingTagByName = new Map<string, Tag>();
      for (const existingTag of existingUserTags) {
        if (existingTag.deleted_at === null) {
          existingTagByName.set(
            existingTag.name.trim().toLowerCase(),
            existingTag,
          );
        }
      }

      const tagIdRemap = new Map<string, string>();
      for (const tag of guestTags) {
        const isUntouchedDefault =
          tag.is_default &&
          tag.updated_at === DEFAULT_SEED_UPDATED_AT &&
          tag.deleted_at === null;

        if (existingUserTags.length > 0 && isUntouchedDefault) {
          const matched = existingTagByName.get(tag.name.trim().toLowerCase());
          if (matched) {
            tagIdRemap.set(tag.id, matched.id);
            await database.tags.delete(tag.id);
            continue;
          }
          if (!referencedGuestTagIds.has(tag.id)) {
            await database.tags.delete(tag.id);
            continue;
          }
        }

        const updated = { ...tag, user_id: userId };
        await database.tags.put(updated);
        await enqueueOutbox(database, {
          userId,
          tableName: 'tags',
          recordId: tag.id,
          operation: 'upsert',
          updatedAt: tag.updated_at,
        });
        migratedCount += 1;
      }

      const remapTagIds = (ids: string[]): string[] => {
        if (tagIdRemap.size === 0) return ids;
        return Array.from(new Set(ids.map((id) => tagIdRemap.get(id) ?? id)));
      };

      // 3. recurring_rules
      for (const rule of guestRules) {
        const updated = {
          ...rule,
          user_id: userId,
          tag_ids: remapTagIds(rule.tag_ids),
        };
        await database.recurring_rules.put(updated);
        await enqueueOutbox(database, {
          userId,
          tableName: 'recurring_rules',
          recordId: rule.id,
          operation: 'upsert',
          updatedAt: rule.updated_at,
        });
        migratedCount += 1;
      }

      // 4. tasks
      for (const task of guestTasks) {
        const updated = {
          ...task,
          user_id: userId,
          tag_ids: remapTagIds(task.tag_ids),
        };
        await database.tasks.put(updated);
        await enqueueOutbox(database, {
          userId,
          tableName: 'tasks',
          recordId: task.id,
          operation: 'upsert',
          updatedAt: task.updated_at,
        });
        migratedCount += 1;
      }

      // 5. time_sessions
      const guestSessions = await database.time_sessions
        .where('user_id')
        .equals(LOCAL_GUEST_USER_ID)
        .toArray();
      for (const session of guestSessions) {
        const updated = { ...session, user_id: userId };
        await database.time_sessions.put(updated);
        await enqueueOutbox(database, {
          userId,
          tableName: 'time_sessions',
          recordId: session.id,
          operation: 'upsert',
          updatedAt: session.updated_at,
        });
        migratedCount += 1;
      }

      // 6. stretch_logs
      const guestLogs = await database.stretch_logs
        .where('user_id')
        .equals(LOCAL_GUEST_USER_ID)
        .toArray();
      for (const log of guestLogs) {
        const updated = { ...log, user_id: userId };
        await database.stretch_logs.put(updated);
        await enqueueOutbox(database, {
          userId,
          tableName: 'stretch_logs',
          recordId: log.id,
          operation: 'upsert',
          updatedAt: log.updated_at,
        });
        migratedCount += 1;
      }
    },
  );

  return { migratedCount };
}
