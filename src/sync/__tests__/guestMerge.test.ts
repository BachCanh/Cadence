import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CadenceDB } from '../../db/dexie';
import { createRecurringRule } from '../../db/repositories/recurringRuleRepo';
import { addManualSession } from '../../db/repositories/sessionRepo';
import { createStretchLog } from '../../db/repositories/stretchLogRepo';
import { createTask } from '../../db/repositories/taskRepo';
import { createDefaultUserSettings, DEFAULT_TAG_TEMPLATES, ensureGuestSeed } from '../../db/seed';
import { LOCAL_GUEST_USER_ID } from '../../types/models';
import { mergeGuestDataToUser } from '../guestMerge';

describe('guestMerge (Guest -> Authenticated User Migration)', () => {
  let testDb: CadenceDB;

  beforeEach(async () => {
    testDb = new CadenceDB(`cadence_guest_merge_test_${crypto.randomUUID()}`);
    await ensureGuestSeed(testDb);
  });

  afterEach(async () => {
    testDb.close();
    await testDb.delete();
  });

  it('migrates all 6 synced tables to new userId, preserves original updated_at, populates sync_outbox, and is idempotent', async () => {
    const authUserId = '11111111-1111-1111-1111-111111111111';
    const customUpdatedAt = '2026-12-01T08:00:00.000Z';

    // Set a known updated_at on guest settings
    const guestSettings = await testDb.user_settings.get(LOCAL_GUEST_USER_ID);
    expect(guestSettings).toBeDefined();
    await testDb.user_settings.put({
      ...guestSettings!,
      theme: 'dark',
      updated_at: customUpdatedAt,
    });

    const rule = await createRecurringRule(
      LOCAL_GUEST_USER_ID,
      { title: 'Habit', frequency: 'daily' },
      testDb,
      customUpdatedAt,
    );

    const task = await createTask(
      LOCAL_GUEST_USER_ID,
      { logical_date: '2026-12-04', title: 'Guest task' },
      testDb,
      customUpdatedAt,
    );

    await addManualSession(
      LOCAL_GUEST_USER_ID,
      {
        taskId: task.id,
        startedAt: new Date(2026, 11, 4, 9, 0, 0),
        endedAt: new Date(2026, 11, 4, 9, 30, 0),
      },
      testDb,
      customUpdatedAt,
    );

    await createStretchLog(
      LOCAL_GUEST_USER_ID,
      {
        logical_date: '2026-12-04',
        triggered_at: customUpdatedAt,
        action: 'completed',
        break_duration_sec: 180,
      },
      testDb,
      customUpdatedAt,
    );

    // Before merge: outbox must be 0
    expect(await testDb.sync_outbox.count()).toBe(0);

    const result1 = await mergeGuestDataToUser(authUserId, testDb);
    // 1 settings + 5 tags + 1 rule + 1 task + 1 session + 1 stretch_log = 10
    expect(result1.migratedCount).toBe(10);

    // No local_guest records should remain
    expect(await testDb.user_settings.get(LOCAL_GUEST_USER_ID)).toBeUndefined();
    expect(await testDb.tags.where('user_id').equals(LOCAL_GUEST_USER_ID).count()).toBe(0);
    expect(await testDb.tasks.where('user_id').equals(LOCAL_GUEST_USER_ID).count()).toBe(0);

    // Migrated records keep original updated_at
    const migratedSettings = await testDb.user_settings.get(authUserId);
    expect(migratedSettings?.theme).toBe('dark');
    expect(migratedSettings?.updated_at).toBe(customUpdatedAt);

    const migratedTask = await testDb.tasks.get(task.id);
    expect(migratedTask?.user_id).toBe(authUserId);
    expect(migratedTask?.updated_at).toBe(customUpdatedAt);

    const migratedRule = await testDb.recurring_rules.get(rule.id);
    expect(migratedRule?.user_id).toBe(authUserId);

    // Outbox has all 10 entries
    expect(await testDb.sync_outbox.count()).toBe(10);

    // Idempotent second call
    const result2 = await mergeGuestDataToUser(authUserId, testDb);
    expect(result2.migratedCount).toBe(0);
    expect(await testDb.sync_outbox.count()).toBe(10);
  });

  it('does not overwrite Cloud settings or duplicate 5 default tags when logging in on a fresh 2nd device', async () => {
    const authUserId = '22222222-2222-2222-2222-222222222222';
    const cloudUpdatedAt = '2026-12-03T10:00:00.000Z';

    // Simulate Cloud data pulled before guest merge
    const cloudSettings = createDefaultUserSettings(authUserId, cloudUpdatedAt);
    await testDb.user_settings.put({
      ...cloudSettings,
      theme: 'dark',
      pomo_work_min: 45,
    });

    for (let i = 0; i < DEFAULT_TAG_TEMPLATES.length; i += 1) {
      const tpl = DEFAULT_TAG_TEMPLATES[i];
      await testDb.tags.put({
        id: `cloud-tag-${i + 1}`,
        user_id: authUserId,
        name: tpl.name,
        color: tpl.color,
        is_default: true,
        updated_at: cloudUpdatedAt,
        deleted_at: null,
      });
    }

    const result = await mergeGuestDataToUser(authUserId, testDb);
    expect(result.migratedCount).toBe(0);

    // Cloud settings preserved untouched
    const finalSettings = await testDb.user_settings.get(authUserId);
    expect(finalSettings).toMatchObject({
      theme: 'dark',
      pomo_work_min: 45,
      updated_at: cloudUpdatedAt,
    });

    // No duplicate tags (still 5)
    const finalTags = await testDb.tags.where('user_id').equals(authUserId).toArray();
    expect(finalTags).toHaveLength(5);

    // Guest records cleaned up and nothing pushed to sync_outbox
    expect(await testDb.user_settings.get(LOCAL_GUEST_USER_ID)).toBeUndefined();
    expect(await testDb.tags.where('user_id').equals(LOCAL_GUEST_USER_ID).count()).toBe(0);
    expect(await testDb.sync_outbox.count()).toBe(0);
  });

  it('migrates edited guest settings and remaps default tag_ids on guest tasks without duplicating Cloud tags', async () => {
    const authUserId = '33333333-3333-3333-3333-333333333333';
    const cloudUpdatedAt = '2026-12-03T10:00:00.000Z';
    const guestEditedAt = '2026-12-04T10:00:00.000Z';

    // Pre-populate Cloud settings (older) & 5 Cloud tags
    const cloudSettings = createDefaultUserSettings(authUserId, cloudUpdatedAt);
    await testDb.user_settings.put({
      ...cloudSettings,
      theme: 'light',
    });

    for (let i = 0; i < DEFAULT_TAG_TEMPLATES.length; i += 1) {
      const tpl = DEFAULT_TAG_TEMPLATES[i];
      await testDb.tags.put({
        id: tpl.name === 'Work' ? 'cloud-work-id' : `cloud-tag-${i + 1}`,
        user_id: authUserId,
        name: tpl.name,
        color: tpl.color,
        is_default: true,
        updated_at: cloudUpdatedAt,
        deleted_at: null,
      });
    }

    // Guest edits settings and creates a task using Guest's default 'Work' tag
    const guestSettings = await testDb.user_settings.get(LOCAL_GUEST_USER_ID);
    await testDb.user_settings.put({
      ...guestSettings!,
      theme: 'dark',
      updated_at: guestEditedAt,
    });

    const guestWorkTag = (
      await testDb.tags.where('user_id').equals(LOCAL_GUEST_USER_ID).toArray()
    ).find((t) => t.name === 'Work');
    expect(guestWorkTag).toBeDefined();

    const guestTask = await createTask(
      LOCAL_GUEST_USER_ID,
      {
        logical_date: '2026-12-04',
        title: 'Task with Work tag',
        tag_ids: [guestWorkTag!.id],
      },
      testDb,
      guestEditedAt,
    );

    const result = await mergeGuestDataToUser(authUserId, testDb);
    expect(result.migratedCount).toBe(2);

    const finalSettings = await testDb.user_settings.get(authUserId);
    expect(finalSettings).toMatchObject({
      theme: 'dark',
      updated_at: guestEditedAt,
    });

    const finalTags = await testDb.tags.where('user_id').equals(authUserId).toArray();
    expect(finalTags).toHaveLength(5);

    const migratedTask = await testDb.tasks.get(guestTask.id);
    expect(migratedTask?.user_id).toBe(authUserId);
    expect(migratedTask?.tag_ids).toEqual(['cloud-work-id']);

    // Only settings + task queued in outbox
    const outbox = await testDb.sync_outbox.toArray();
    expect(outbox).toHaveLength(2);
    expect(outbox.map((i) => i.table_name).sort()).toEqual(['tasks', 'user_settings']);
  });
});
