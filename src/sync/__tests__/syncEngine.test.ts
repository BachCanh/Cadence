import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CadenceDB } from '../../db/dexie';
import { enqueueOutbox } from '../../db/repositories/outbox';
import { createDefaultUserSettings } from '../../db/seed';
import type { StretchLog, Task, TimeSession } from '../../types/models';
import {
  applyRemoteRecord,
  flushOutbox,
  type SyncClientLike,
} from '../syncEngine';

describe('syncEngine (LWW, Append-only UUID Merge, No Outbox Echo, Ordered Flush)', () => {
  let testDb: CadenceDB;
  const userId = '22222222-2222-2222-2222-222222222222';

  beforeEach(async () => {
    testDb = new CadenceDB(`cadence_sync_test_${crypto.randomUUID()}`);
    await testDb.open();
  });

  afterEach(async () => {
    testDb.close();
    await testDb.delete();
  });

  it('applies LWW on tasks and user_settings without writing back to sync_outbox', async () => {
    const localSettings = createDefaultUserSettings(
      userId,
      '2026-12-04T10:00:00.000Z',
    );
    await testDb.user_settings.put(localSettings);

    // Older remote settings -> ignored
    const olderApplied = await applyRemoteRecord(
      'user_settings',
      { ...localSettings, theme: 'light', updated_at: '2026-12-04T09:00:00.000Z' },
      testDb,
    );
    expect(olderApplied).toBe(false);
    expect((await testDb.user_settings.get(userId))?.theme).toBe('system');

    // Newer remote settings -> applied
    const newerApplied = await applyRemoteRecord(
      'user_settings',
      { ...localSettings, theme: 'dark', updated_at: '2026-12-04T11:00:00.000Z' },
      testDb,
    );
    expect(newerApplied).toBe(true);
    expect((await testDb.user_settings.get(userId))?.theme).toBe('dark');

    // Task LWW
    const localTask: Task = {
      id: 'task-1',
      user_id: userId,
      logical_date: '2026-12-04',
      title: 'Local Newer',
      notes: null,
      priority: 'none',
      tag_ids: [],
      subtasks: [],
      target_duration_sec: null,
      scheduled_time: null,
      is_deadline: false,
      status: 'todo',
      completed_at: null,
      is_overtime: false,
      sort_order: 1000,
      recurring_rule_id: null,
      carried_from_task_id: null,
      carry_over_count: 0,
      previous_logged_sec: 0,
      updated_at: '2026-12-04T12:00:00.000Z',
      deleted_at: null,
    };
    await testDb.tasks.put(localTask);

    await applyRemoteRecord(
      'tasks',
      { ...localTask, title: 'Remote Stale', updated_at: '2026-12-04T11:30:00.000Z' },
      testDb,
    );
    expect((await testDb.tasks.get('task-1'))?.title).toBe('Local Newer');

    // Outbox MUST remain completely empty
    expect(await testDb.sync_outbox.count()).toBe(0);
  });

  it('merges time_sessions and stretch_logs append-only by UUID and updates paused active session from remote', async () => {
    const runningLocal: TimeSession = {
      id: 'sess-running',
      user_id: userId,
      task_id: 'task-1',
      logical_date: '2026-12-04',
      started_at: '2026-12-04T09:00:00.000Z',
      ended_at: null,
      duration_sec: 0,
      mode: 'stopwatch',
      pomo_state: null,
      is_manual: false,
      updated_at: '2026-12-04T09:00:00.000Z',
      deleted_at: null,
    };
    await testDb.time_sessions.put(runningLocal);

    // Another offline device created a separate session & stretch log
    const remoteOfflineSession: TimeSession = {
      ...runningLocal,
      id: 'sess-other-device',
      ended_at: '2026-12-04T08:30:00.000Z',
      duration_sec: 1800,
      updated_at: '2026-12-04T08:30:00.000Z',
    };
    await applyRemoteRecord('time_sessions', remoteOfflineSession, testDb);

    // Remote device paused `sess-running`
    const remotePaused: TimeSession = {
      ...runningLocal,
      ended_at: '2026-12-04T09:20:00.000Z',
      duration_sec: 1200,
      updated_at: '2026-12-04T09:20:00.000Z',
    };
    await applyRemoteRecord('time_sessions', remotePaused, testDb);

    const allSessions = await testDb.time_sessions.toArray();
    expect(allSessions).toHaveLength(2);
    expect(await testDb.time_sessions.get('sess-running')).toMatchObject({
      ended_at: '2026-12-04T09:20:00.000Z',
      duration_sec: 1200,
    });

    const remoteStretch: StretchLog = {
      id: 'stretch-1',
      user_id: userId,
      logical_date: '2026-12-04',
      triggered_at: '2026-12-04T10:00:00.000Z',
      action: 'completed',
      break_duration_sec: 180,
      updated_at: '2026-12-04T10:03:00.000Z',
      deleted_at: null,
    };
    await applyRemoteRecord('stretch_logs', remoteStretch, testDb);
    expect(await testDb.stretch_logs.count()).toBe(1);
    expect(await testDb.sync_outbox.count()).toBe(0);
  });

  it('flushes outbox in dependency table order and preserves outbox items on network error', async () => {
    const settings = createDefaultUserSettings(userId, '2026-12-04T10:00:00.000Z');
    await testDb.user_settings.put(settings);
    await testDb.tasks.put({
      id: 'task-push',
      user_id: userId,
      logical_date: '2026-12-04',
      title: 'Push me',
      notes: null,
      priority: 'none',
      tag_ids: [],
      subtasks: [],
      target_duration_sec: null,
      scheduled_time: null,
      is_deadline: false,
      status: 'todo',
      completed_at: null,
      is_overtime: false,
      sort_order: 1000,
      recurring_rule_id: null,
      carried_from_task_id: null,
      carry_over_count: 0,
      previous_logged_sec: 0,
      updated_at: '2026-12-04T10:01:00.000Z',
      deleted_at: null,
    });

    // Enqueue task BEFORE settings to verify flushOutbox reorders by SYNC_TABLE_ORDER
    await enqueueOutbox(testDb, {
      userId,
      tableName: 'tasks',
      recordId: 'task-push',
      operation: 'upsert',
      updatedAt: '2026-12-04T10:01:00.000Z',
    });
    await enqueueOutbox(testDb, {
      userId,
      tableName: 'user_settings',
      recordId: userId,
      operation: 'upsert',
      updatedAt: '2026-12-04T10:00:00.000Z',
    });

    const failingClient: SyncClientLike = {
      from: () => ({
        upsert: async () => ({ error: { message: 'Network offline' } }),
        delete: () => ({ eq: async () => ({ error: null }) }),
        select: () => ({
          eq: () =>
            Object.assign(Promise.resolve({ data: [], error: null }), {
              gte: async () => ({ data: [], error: null }),
            }),
        }),
      }),
    };

    await expect(flushOutbox(userId, failingClient, testDb)).rejects.toThrow(
      'Network offline',
    );
    // Outbox items must remain intact after failure
    expect(await testDb.sync_outbox.count()).toBe(2);

    const pushOrder: string[] = [];
    const okClient: SyncClientLike = {
      from: (table: string) => ({
        upsert: async () => {
          pushOrder.push(table);
          return { error: null };
        },
        delete: () => ({ eq: async () => ({ error: null }) }),
        select: () => ({
          eq: () =>
            Object.assign(Promise.resolve({ data: [], error: null }), {
              gte: async () => ({ data: [], error: null }),
            }),
        }),
      }),
    };

    const res = await flushOutbox(userId, okClient, testDb);
    expect(res.pushedCount).toBe(2);
    expect(pushOrder).toEqual(['user_settings', 'tasks']);
    expect(await testDb.sync_outbox.count()).toBe(0);
  });
});
