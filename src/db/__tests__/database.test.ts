import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CadenceDB } from '../dexie';
import { enqueueOutbox } from '../repositories/outbox';
import { ensureGuestSeed } from '../seed';
import { LOCAL_GUEST_USER_ID } from '../../types/models';

const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;

describe('Cadence Data Layer (Dexie Schema v1.1, Seed & Outbox)', () => {
  let testDb: CadenceDB;

  beforeEach(() => {
    testDb = new CadenceDB(`cadence_test_${crypto.randomUUID()}`);
  });

  afterEach(async () => {
    testDb.close();
    await testDb.delete();
  });

  it('initializes all 10 object stores (6 synced + 4 local-only)', async () => {
    await testDb.open();

    const tableNames = testDb.tables.map((t) => t.name).sort();
    expect(tableNames).toEqual(
      [
        'user_settings',
        'tags',
        'recurring_rules',
        'tasks',
        'time_sessions',
        'stretch_logs',
        'sync_outbox',
        'stretch_runtime_state',
        'pomo_runtime_state',
        'audio_runtime_state',
      ].sort(),
    );
  });

  it('seeds default user_settings and 5 default tags for local_guest', async () => {
    await ensureGuestSeed(testDb);

    const settings = await testDb.user_settings.get(LOCAL_GUEST_USER_ID);
    expect(settings).toBeDefined();
    expect(settings).toMatchObject({
      user_id: LOCAL_GUEST_USER_ID,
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
    });
    expect(typeof settings?.updated_at).toBe('string');

    const tags = await testDb.tags
      .where('user_id')
      .equals(LOCAL_GUEST_USER_ID)
      .toArray();
    expect(tags).toHaveLength(5);

    const tagNames = tags.map((t) => t.name).sort();
    expect(tagNames).toEqual(['Health', 'Personal', 'Project', 'Study', 'Work']);

    for (const tag of tags) {
      expect(tag.is_default).toBe(true);
      expect(tag.deleted_at).toBeNull();
      expect(tag.color).toMatch(HEX_COLOR_REGEX);
      expect(tag.id.length).toBeGreaterThan(0);
    }
  });

  it('is idempotent when ensureGuestSeed is called sequentially and concurrently', async () => {
    await Promise.all([ensureGuestSeed(testDb), ensureGuestSeed(testDb)]);
    await ensureGuestSeed(testDb);

    const allSettings = await testDb.user_settings.toArray();
    const allTags = await testDb.tags.toArray();

    expect(allSettings).toHaveLength(1);
    expect(allTags).toHaveLength(5);
  });

  it('skips outbox when userId is local_guest and deduplicates entries for authenticated users', async () => {
    await enqueueOutbox(testDb, {
      userId: LOCAL_GUEST_USER_ID,
      tableName: 'tasks',
      recordId: 'task-1',
      operation: 'upsert',
      updatedAt: '2026-12-04T10:00:00.000Z',
    });

    expect(await testDb.sync_outbox.count()).toBe(0);

    const authUserId = 'user-uuid-123';

    await enqueueOutbox(testDb, {
      userId: authUserId,
      tableName: 'tasks',
      recordId: 'task-1',
      operation: 'upsert',
      updatedAt: '2026-12-04T10:00:00.000Z',
    });

    // Newer update for same [table_name+record_id] should merge into existing row
    await enqueueOutbox(testDb, {
      userId: authUserId,
      tableName: 'tasks',
      recordId: 'task-1',
      operation: 'delete',
      updatedAt: '2026-12-04T10:05:00.000Z',
    });

    // Older timestamp should not overwrite newer outbox entry
    await enqueueOutbox(testDb, {
      userId: authUserId,
      tableName: 'tasks',
      recordId: 'task-1',
      operation: 'upsert',
      updatedAt: '2026-12-04T09:55:00.000Z',
    });

    // Different record should create a separate outbox row
    await enqueueOutbox(testDb, {
      userId: authUserId,
      tableName: 'tags',
      recordId: 'tag-1',
      operation: 'upsert',
      updatedAt: '2026-12-04T10:06:00.000Z',
    });

    const items = await testDb.sync_outbox.toArray();
    expect(items).toHaveLength(2);

    const taskItem = items.find(
      (i) => i.table_name === 'tasks' && i.record_id === 'task-1',
    );
    expect(taskItem).toMatchObject({
      table_name: 'tasks',
      record_id: 'task-1',
      operation: 'delete',
      updated_at: '2026-12-04T10:05:00.000Z',
    });

    const tagItem = items.find(
      (i) => i.table_name === 'tags' && i.record_id === 'tag-1',
    );
    expect(tagItem).toMatchObject({
      table_name: 'tags',
      record_id: 'tag-1',
      operation: 'upsert',
      updated_at: '2026-12-04T10:06:00.000Z',
    });
  });
});
