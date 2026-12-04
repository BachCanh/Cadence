import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CadenceDB } from '../../db/dexie';
import { createTask, updateTask } from '../../db/repositories/taskRepo';
import { ensureGuestSeed } from '../../db/seed';
import { LOCAL_GUEST_USER_ID } from '../../types/models';
import {
  evaluatePeriodicAlert,
  evaluateScheduledTimeAlerts,
} from '../alertEngine';

describe('alertEngine (Periodic Alerts, No Quiet Hours, Scheduled/Deadline)', () => {
  let testDb: CadenceDB;

  beforeEach(async () => {
    testDb = new CadenceDB(`cadence_alert_test_${crypto.randomUUID()}`);
    await ensureGuestSeed(testDb);
  });

  afterEach(async () => {
    testDb.close();
    await testDb.delete();
  });

  it('triggers periodic alerts even at 03:00 AM (no Quiet Hours) and stops at 100% completion', async () => {
    const t1 = await createTask(
      LOCAL_GUEST_USER_ID,
      { logical_date: '2026-12-04', title: 'Low task', priority: 'low' },
      testDb,
    );
    const t2 = await createTask(
      LOCAL_GUEST_USER_ID,
      { logical_date: '2026-12-04', title: 'High task', priority: 'high' },
      testDb,
    );

    const night3am = new Date(2026, 11, 4, 3, 0, 0);
    const res1 = await evaluatePeriodicAlert({
      userId: LOCAL_GUEST_USER_ID,
      logicalDate: '2026-12-04',
      lastAlertAt: new Date(2026, 11, 4, 2, 0, 0),
      now: night3am,
      database: testDb,
    });

    expect(res1.shouldAlert).toBe(true);
    expect(res1.remainingCount).toBe(2);
    expect(res1.topTasks[0].id).toBe(t2.id);

    // Too soon (only 30m since lastAlertAt)
    const resSoon = await evaluatePeriodicAlert({
      userId: LOCAL_GUEST_USER_ID,
      logicalDate: '2026-12-04',
      lastAlertAt: night3am,
      now: new Date(2026, 11, 4, 3, 30, 0),
      database: testDb,
    });
    expect(resSoon.shouldAlert).toBe(false);

    // Complete 100% of tasks -> periodic alert automatically turns off
    await updateTask(t1.id, { status: 'completed' }, testDb);
    await updateTask(t2.id, { status: 'completed' }, testDb);

    const resDone = await evaluatePeriodicAlert({
      userId: LOCAL_GUEST_USER_ID,
      logicalDate: '2026-12-04',
      lastAlertAt: null,
      now: new Date(2026, 11, 4, 10, 0, 0),
      database: testDb,
    });
    expect(resDone.shouldAlert).toBe(false);
    expect(resDone.remainingCount).toBe(0);
  });

  it('fires scheduled_time and deadline alerts once per task', async () => {
    const dueTask = await createTask(
      LOCAL_GUEST_USER_ID,
      {
        logical_date: '2026-12-04',
        title: 'Submit report',
        scheduled_time: '14:00',
        is_deadline: true,
      },
      testDb,
    );
    await createTask(
      LOCAL_GUEST_USER_ID,
      {
        logical_date: '2026-12-04',
        title: 'Evening workout',
        scheduled_time: '20:00',
        is_deadline: false,
      },
      testDb,
    );

    const at1405 = new Date(2026, 11, 4, 14, 5, 0);
    const due1 = await evaluateScheduledTimeAlerts({
      userId: LOCAL_GUEST_USER_ID,
      logicalDate: '2026-12-04',
      notifiedTaskIds: new Set(),
      now: at1405,
      database: testDb,
    });
    expect(due1).toHaveLength(1);
    expect(due1[0].task.id).toBe(dueTask.id);
    expect(due1[0].is_deadline).toBe(true);

    // Already notified -> should not fire again
    const due2 = await evaluateScheduledTimeAlerts({
      userId: LOCAL_GUEST_USER_ID,
      logicalDate: '2026-12-04',
      notifiedTaskIds: new Set([dueTask.id]),
      now: at1405,
      database: testDb,
    });
    expect(due2).toHaveLength(0);
  });
});
