import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CadenceDB } from '../../db/dexie';
import { addManualSession } from '../../db/repositories/sessionRepo';
import { createStretchLog } from '../../db/repositories/stretchLogRepo';
import { createTask } from '../../db/repositories/taskRepo';
import { ensureGuestSeed } from '../../db/seed';
import { LOCAL_GUEST_USER_ID } from '../../types/models';
import {
  UTF8_BOM,
  exportBackupJson,
  exportSessionsCsv,
  exportStretchLogsCsv,
  exportTasksCsv,
  importBackupJson,
  validateBackupJson,
} from '../backupEngine';

describe('backupEngine (UTF-8 BOM CSV & JSON Merge/Replace)', () => {
  let testDb: CadenceDB;

  beforeEach(async () => {
    testDb = new CadenceDB(`cadence_backup_test_${crypto.randomUUID()}`);
    await ensureGuestSeed(testDb);
  });

  afterEach(async () => {
    testDb.close();
    await testDb.delete();
  });

  it('exports CSVs with UTF-8 BOM and proper escaping for Vietnamese & special characters', async () => {
    const task = await createTask(
      LOCAL_GUEST_USER_ID,
      {
        logical_date: '2026-12-04',
        title: 'Học "TypeScript", React 19',
        notes: 'Dòng 1\nDòng 2',
      },
      testDb,
    );
    await addManualSession(
      LOCAL_GUEST_USER_ID,
      {
        taskId: task.id,
        startedAt: new Date(2026, 11, 4, 9, 0, 0),
        endedAt: new Date(2026, 11, 4, 9, 15, 0),
      },
      testDb,
    );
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

    const tasksCsv = await exportTasksCsv(LOCAL_GUEST_USER_ID, testDb);
    const sessionsCsv = await exportSessionsCsv(LOCAL_GUEST_USER_ID, testDb);
    const stretchCsv = await exportStretchLogsCsv(LOCAL_GUEST_USER_ID, testDb);

    expect(tasksCsv.startsWith(UTF8_BOM)).toBe(true);
    expect(tasksCsv).toContain('"Học ""TypeScript"", React 19"');
    expect(sessionsCsv.startsWith(UTF8_BOM)).toBe(true);
    expect(stretchCsv.startsWith(UTF8_BOM)).toBe(true);
  });

  it('validates backup JSON and supports merge (LWW + append-only) and replace modes', async () => {
    expect(validateBackupJson('not json').valid).toBe(false);
    expect(validateBackupJson({ schema_version: 99 }).valid).toBe(false);

    const existingTask = await createTask(
      LOCAL_GUEST_USER_ID,
      { logical_date: '2026-12-04', title: 'Original Title' },
      testDb,
      '2026-12-04T10:00:00.000Z',
    );

    const backup = await exportBackupJson(LOCAL_GUEST_USER_ID, testDb);
    expect(validateBackupJson(backup).valid).toBe(true);

    // Modify backup: newer updated_at on existingTask + add a new task
    const modifiedBackup = {
      ...backup,
      tasks: [
        {
          ...existingTask,
          title: 'Updated From Backup',
          updated_at: '2026-12-04T12:00:00.000Z',
        },
        {
          ...existingTask,
          id: crypto.randomUUID(),
          title: 'Extra Merged Task',
          updated_at: '2026-12-04T12:00:00.000Z',
        },
      ],
    };

    // Merge mode for authenticated user enqueues outbox
    const authUser = 'auth-user-1';
    const destination = new CadenceDB(`cadence_restore_${crypto.randomUUID()}`);
    try {
    await importBackupJson(authUser, modifiedBackup, 'merge', destination);

    const mergedTasks = await destination.tasks.where('user_id').equals(authUser).toArray();
    expect(mergedTasks).toHaveLength(2);
    expect(mergedTasks.find((t) => t.id === existingTask.id)?.title).toBe(
      'Updated From Backup',
    );
    expect(await destination.sync_outbox.count()).toBeGreaterThan(0);

    // Replace mode wipes previous records for authUser and loads only backup records
    await importBackupJson(authUser, backup, 'replace', destination);
    const replacedTasks = (await destination.tasks.where('user_id').equals(authUser).toArray()).filter(t => t.deleted_at === null);
    expect(replacedTasks).toHaveLength(1);
    expect(replacedTasks[0].title).toBe('Original Title');
    } finally { await destination.delete(); }
  });
});
