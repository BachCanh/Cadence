import type { UserSettings } from '../../types/models';
import { type CadenceDB, db } from '../dexie';
import { createDefaultUserSettings } from '../seed';
import { enqueueOutbox } from './outbox';
import { assertUserSettings } from '../../engines/backupValidation';

export type UserSettingsPatch = Partial<
  Omit<UserSettings, 'user_id' | 'updated_at'>
>;

export async function getUserSettings(
  userId: string,
  database: CadenceDB = db,
): Promise<UserSettings | undefined> {
  return database.user_settings.get(userId);
}

export async function getOrCreateUserSettings(
  userId: string,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<UserSettings> {
  const existing = await database.user_settings.get(userId);
  if (existing) {
    return existing;
  }
  const created = createDefaultUserSettings(userId, nowIso);
  await database.transaction(
    'rw',
    [database.user_settings, database.sync_outbox],
    async () => {
      await database.user_settings.put(created);
      await enqueueOutbox(database, {
        userId,
        tableName: 'user_settings',
        recordId: userId,
        operation: 'upsert',
        updatedAt: nowIso,
      });
    },
  );
  return created;
}

export async function updateUserSettings(
  userId: string,
  patch: UserSettingsPatch,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<UserSettings> {
  return database.transaction(
    'rw',
    [database.user_settings, database.sync_outbox],
    async () => {
      const base =
        (await database.user_settings.get(userId)) ??
        createDefaultUserSettings(userId, nowIso);

      const updated: UserSettings = {
        ...base,
        ...patch,
        user_id: userId,
        updated_at: nowIso,
      };

      assertUserSettings(updated);

      await database.user_settings.put(updated);
      await enqueueOutbox(database, {
        userId,
        tableName: 'user_settings',
        recordId: userId,
        operation: 'upsert',
        updatedAt: nowIso,
      });

      return updated;
    },
  );
}
