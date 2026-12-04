import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CadenceDB } from '../../db/dexie';
import { addManualSession } from '../../db/repositories/sessionRepo';
import { createStretchLog } from '../../db/repositories/stretchLogRepo';
import { listTags } from '../../db/repositories/tagRepo';
import { createTask } from '../../db/repositories/taskRepo';
import { ensureGuestSeed } from '../../db/seed';
import { LOCAL_GUEST_USER_ID } from '../../types/models';
import { computeAnalytics } from '../analyticsEngine';

describe('analyticsEngine (Completion, Planned vs Actual + Overtime, Streak, 24h Peak, Stretch)', () => {
  let testDb: CadenceDB;

  beforeEach(async () => {
    testDb = new CadenceDB(`cadence_analytics_test_${crypto.randomUUID()}`);
    await ensureGuestSeed(testDb);
  });

  afterEach(async () => {
    testDb.close();
    await testDb.delete();
  });

  it('computes all 7 analytics metrics accurately including hour-boundary session splits', async () => {
    const tags = await listTags(LOCAL_GUEST_USER_ID, testDb);
    const workTag = tags.find((t) => t.name === 'Work')!;

    // Day 1 (2026-12-03): 1/1 completed (100% >= 80% streak threshold)
    await createTask(
      LOCAL_GUEST_USER_ID,
      { logical_date: '2026-12-03', title: 'Yesterday done', status: 'completed' },
      testDb,
    );

    // Day 2 (2026-12-04): 4/5 completed (80% >= 80% -> streak = 2)
    const t1 = await createTask(
      LOCAL_GUEST_USER_ID,
      {
        logical_date: '2026-12-04',
        title: 'Task 1',
        status: 'completed',
        tag_ids: [workTag.id],
        target_duration_sec: 1200, // 20m planned
        carry_over_count: 2,
      },
      testDb,
    );
    await createTask(
      LOCAL_GUEST_USER_ID,
      { logical_date: '2026-12-04', title: 'Task 2', status: 'completed' },
      testDb,
    );
    await createTask(
      LOCAL_GUEST_USER_ID,
      { logical_date: '2026-12-04', title: 'Task 3', status: 'completed' },
      testDb,
    );
    await createTask(
      LOCAL_GUEST_USER_ID,
      { logical_date: '2026-12-04', title: 'Task 4', status: 'completed' },
      testDb,
    );
    await createTask(
      LOCAL_GUEST_USER_ID,
      { logical_date: '2026-12-04', title: 'Task 5', status: 'todo' },
      testDb,
    );

    // Session 09:45–10:15 (30m = 1800s -> 600s overtime over 1200s target, split 900s in 9h and 900s in 10h)
    await addManualSession(
      LOCAL_GUEST_USER_ID,
      {
        taskId: t1.id,
        startedAt: new Date(2026, 11, 4, 9, 45, 0),
        endedAt: new Date(2026, 11, 4, 10, 15, 0),
      },
      testDb,
    );

    // Stretch logs: 1 completed, 1 quick_done, 1 snoozed => 2/3 = 67%
    await createStretchLog(
      LOCAL_GUEST_USER_ID,
      {
        logical_date: '2026-12-04',
        triggered_at: new Date(2026, 11, 4, 10, 0, 0).toISOString(),
        action: 'completed',
        break_duration_sec: 180,
      },
      testDb,
    );
    await createStretchLog(
      LOCAL_GUEST_USER_ID,
      {
        logical_date: '2026-12-04',
        triggered_at: new Date(2026, 11, 4, 11, 0, 0).toISOString(),
        action: 'quick_done',
        break_duration_sec: 0,
      },
      testDb,
    );
    await createStretchLog(
      LOCAL_GUEST_USER_ID,
      {
        logical_date: '2026-12-04',
        triggered_at: new Date(2026, 11, 4, 12, 0, 0).toISOString(),
        action: 'snoozed',
        break_duration_sec: 0,
      },
      testDb,
    );

    const analytics = await computeAnalytics({
      userId: LOCAL_GUEST_USER_ID,
      period: 'day',
      anchorDate: '2026-12-04',
      now: new Date(2026, 11, 4, 15, 0, 0),
      database: testDb,
    });

    expect(analytics.completion).toEqual({
      completedCount: 4,
      totalCount: 5,
      completionPct: 80,
    });

    expect(analytics.plannedVsActual).toMatchObject({
      plannedSec: 1200,
      actualSec: 1800,
      overtimeSec: 600,
    });

    expect(analytics.timeByTag).toEqual([
      {
        tagId: workTag.id,
        tagName: 'Work',
        color: workTag.color,
        totalSec: 1800,
        pct: 100,
      },
    ]);

    expect(analytics.streak).toEqual({
      currentStreak: 2,
      bestStreak: 2,
      thresholdPct: 80,
    });
    expect(analytics.heatmap).toHaveLength(84);

    // Peak focus hours split across 9h and 10h
    expect(analytics.peakFocusHours[9].totalSec).toBe(900);
    expect(analytics.peakFocusHours[10].totalSec).toBe(900);

    expect(analytics.mostCarriedOver).toHaveLength(1);
    expect(analytics.mostCarriedOver[0].carry_over_count).toBe(2);

    expect(analytics.stretchAdherence).toMatchObject({
      completedCount: 2,
      snoozedCount: 1,
      totalTriggered: 3,
      adherencePct: 67,
    });
  });
});
