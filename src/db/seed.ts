import {
  LOCAL_GUEST_USER_ID,
  type Tag,
  type UserSettings,
} from '../types/models';
import { type CadenceDB, db } from './dexie';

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

export async function ensureGuestSeed(database: CadenceDB = db): Promise<void> {
  await database.transaction(
    'rw',
    [database.user_settings, database.tags],
    async () => {
      const nowIso = new Date().toISOString();

      const existingSettings = await database.user_settings.get(LOCAL_GUEST_USER_ID);
      if (!existingSettings) {
        await database.user_settings.add(
          createDefaultUserSettings(LOCAL_GUEST_USER_ID, nowIso),
        );
      }

      const existingTagCount = await database.tags
        .where('user_id')
        .equals(LOCAL_GUEST_USER_ID)
        .count();

      if (existingTagCount === 0) {
        const defaultTags: Tag[] = DEFAULT_TAG_TEMPLATES.map((template) => ({
          id: crypto.randomUUID(),
          user_id: LOCAL_GUEST_USER_ID,
          name: template.name,
          color: template.color,
          is_default: true,
          updated_at: nowIso,
          deleted_at: null,
        }));

        await database.tags.bulkAdd(defaultTags);
      }
    },
  );
}
