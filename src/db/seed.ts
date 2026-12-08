import {
  LOCAL_GUEST_USER_ID,
  type Tag,
  type UserSettings,
} from '../types/models';
import { type CadenceDB, db } from './dexie';
import { enqueueOutbox } from './repositories/outbox';

export const DEFAULT_SEED_UPDATED_AT = '1970-01-01T00:00:00.000Z';

export const DEFAULT_TAG_TEMPLATES: ReadonlyArray<{ name: string; color: string }> = [
  { name: 'Project', color: '#3B82F6' },
  { name: 'Study', color: '#8B5CF6' },
  { name: 'Health', color: '#10B981' },
  { name: 'Work', color: '#F59E0B' },
  { name: 'Personal', color: '#EC4899' },
];

export function createDefaultUserSettings(
  userId: string,
  nowIso: string = new Date().toISOString(),
): UserSettings {
  return {
    user_id: userId,
    theme: 'system',
    day_cutoff_minutes: 0,
    pomo_work_min: 25,
    pomo_short_break_min: 5,
    pomo_long_break_min: 15,
    pomo_cycles_before_long: 4,
    alert_enabled: true,
    alert_interval_min: 60,
    sound_enabled: true,
    streak_threshold_pct: 80,
    voice_lang: 'vi-VN',
    stretch_enabled: true,
    stretch_interval_min: 60,
    stretch_duration_min: 3,
    stretch_idle_reset_min: 5,
    stretch_snooze_min: 5,
    stretch_checklist: [],
    updated_at: nowIso,
  };
}

const pendingSeeds = new WeakMap<CadenceDB, Map<string, Promise<void>>>();

export function ensureUserSeed(
  userId: string,
  database: CadenceDB = db,
): Promise<void> {
  let pending = pendingSeeds.get(database);
  if (!pending) {
    pending = new Map();
    pendingSeeds.set(database, pending);
  }
  const existing = pending.get(userId);
  if (existing) return existing;
  const work = seedMissingDefaults(userId, database).finally(() => {
    if (pending.get(userId) === work) pending.delete(userId);
  });
  pending.set(userId, work);
  return work;
}

async function seedMissingDefaults(userId: string, database: CadenceDB): Promise<void> {
  const [settings, tagCount] = await Promise.all([
    database.user_settings.get(userId),
    database.tags.where('user_id').equals(userId).count(),
  ]);
  if (settings && tagCount > 0) return;

  await database.transaction(
    'rw',
    [database.user_settings, database.tags, database.sync_outbox],
    async () => {
      const seedIso = DEFAULT_SEED_UPDATED_AT;

      const existingSettings = await database.user_settings.get(userId);
      if (!existingSettings) {
        const createdSettings = createDefaultUserSettings(userId, seedIso);
        await database.user_settings.add(createdSettings);
        await enqueueOutbox(database, {
          userId,
          tableName: 'user_settings',
          recordId: userId,
          operation: 'upsert',
          updatedAt: seedIso,
        });
      }

      const existingTagCount = await database.tags
        .where('user_id')
        .equals(userId)
        .count();

      if (existingTagCount === 0) {
        const defaultTags: Tag[] = DEFAULT_TAG_TEMPLATES.map((template) => ({
          id: crypto.randomUUID(),
          user_id: userId,
          name: template.name,
          color: template.color,
          is_default: true,
          updated_at: seedIso,
          deleted_at: null,
        }));

        await database.tags.bulkAdd(defaultTags);
        for (const tag of defaultTags) {
          await enqueueOutbox(database, {
            userId,
            tableName: 'tags',
            recordId: tag.id,
            operation: 'upsert',
            updatedAt: seedIso,
          });
        }
      }
    },
  );
}

export async function ensureGuestSeed(database: CadenceDB = db): Promise<void> {
  await ensureUserSeed(LOCAL_GUEST_USER_ID, database);
}
