import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, expect, it } from 'vitest';
import { CadenceDB } from '../dexie';
import { createDefaultUserSettings, ensureUserSeed } from '../seed';
import { createTask } from '../repositories/taskRepo';
import { evaluateScheduledTimeAlerts } from '../../engines/alertEngine';
import { evaluateStretchTick } from '../../engines/stretchEngine';
import { applyRemoteRecord } from '../../sync/syncEngine';

const userId = '11111111-1111-4111-8111-111111111111';
const connections: CadenceDB[] = [];
async function connect(name = `contention-${crypto.randomUUID()}`) {
  const database = new CadenceDB(name);
  connections.push(database);
  await database.open();
  return database;
}
afterEach(async () => {
  const databases = connections.splice(0);
  databases.forEach(database => database.close());
  for (const database of databases) await database.delete();
});

async function hold(database: CadenceDB, store: string, mode: 'r' | 'rw') {
  let release!: () => void;
  let started!: () => void;
  const ready = new Promise<void>(resolve => { started = resolve; });
  const barrier = new Promise<void>(resolve => { release = resolve; });
  const finished = database.transaction(mode, database.table(store), async () => {
    await database.table(store).count();
    started();
    await Dexie.waitFor(barrier);
  });
  await ready;
  return async () => { release(); await finished; };
}

async function withoutWaitingForHeldStore<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Unrelated IndexedDB transaction blocked this operation')), 1000);
      }),
    ]);
  } finally { clearTimeout(timer); }
}

it('opens an existing account while another connection holds the outbox', async () => {
  const database = await connect();
  await ensureUserSeed(userId, database);
  const other = await connect(database.name);
  const release = await hold(database, 'sync_outbox', 'rw');
  try {
    await withoutWaitingForHeldStore(ensureUserSeed(userId, other));
    expect(await other.tags.where('user_id').equals(userId).count()).toBe(5);
  } finally { await release(); }
});

it('seeds one set of defaults and outbox entries across concurrent connections', async () => {
  const database = await connect();
  const other = await connect(database.name);
  await Promise.all([ensureUserSeed(userId, database), ensureUserSeed(userId, database), ensureUserSeed(userId, other)]);
  expect(await database.user_settings.count()).toBe(1);
  expect(await database.tags.count()).toBe(5);
  expect(await database.sync_outbox.count()).toBe(6);
});

it('retries seed after a closed connection is reopened', async () => {
  const database = await connect();
  database.close();
  await expect(ensureUserSeed(userId, database)).rejects.toMatchObject({ name: 'DatabaseClosedError' });
  await database.open();
  await ensureUserSeed(userId, database);
  expect(await database.tags.count()).toBe(5);
});

it('merges remote settings while a background connection holds stretch state', async () => {
  const database = await connect();
  const other = await connect(database.name);
  const release = await hold(database, 'stretch_runtime_state', 'rw');
  try {
    const row = { ...createDefaultUserSettings(userId), theme: 'dark' as const };
    expect(await withoutWaitingForHeldStore(applyRemoteRecord('user_settings', row, other))).toBe(true);
    expect(await other.user_settings.get(userId)).toEqual(row);
  } finally { await release(); }
});

it('claims a scheduled alert without waiting for an existing settings reader', async () => {
  const database = await connect();
  await ensureUserSeed(userId, database);
  await createTask(userId, { title: 'Due', logical_date: '2026-12-08', scheduled_time: '00:00' }, database);
  const other = await connect(database.name);
  const release = await hold(database, 'user_settings', 'r');
  try {
    const due = await withoutWaitingForHeldStore(evaluateScheduledTimeAlerts({
      userId, logicalDate: '2026-12-08', notifiedTaskIds: new Set(), now: '2026-12-08T10:00:00Z', database: other,
    }));
    expect(due).toHaveLength(1);
  } finally { await release(); }
});

it('evaluates stretch without touching an unrelated tags transaction', async () => {
  const database = await connect();
  await ensureUserSeed(userId, database);
  const other = await connect(database.name);
  const release = await hold(database, 'tags', 'rw');
  try {
    const result = await withoutWaitingForHeldStore(evaluateStretchTick(userId, '2026-12-08T10:00:00Z', other));
    expect(result.event).toBe('none');
    expect(result.state.status).toBe('idle');
  } finally { await release(); }
});
