import 'fake-indexeddb/auto';
import { afterEach, expect, it } from 'vitest';
import { CadenceDB } from '../../db/dexie';
import { createDefaultUserSettings } from '../../db/seed';
import { syncAll, SyncCancelledError, type SyncClientLike } from '../syncEngine';

const userId = '11111111-1111-4111-8111-111111111111';
const databases: CadenceDB[] = [];
async function database() {
  const db = new CadenceDB(`sync-scheduling-${crypto.randomUUID()}`);
  databases.push(db); await db.open(); return db;
}
afterEach(async () => { for (const db of databases.splice(0)) { db.close(); await db.delete(); } });

function cloud(firstRead?: () => Promise<void>, settings = false) {
  let reads = 0;
  const client = {
    from: (name: string) => ({
      select: () => ({ eq: async () => {
        reads++;
        if (reads === 1) await firstRead?.();
        return { data: settings && name === 'user_settings' ? [createDefaultUserSettings(userId)] : [], error: null };
      } }),
      upsert: async () => ({ error: null }),
    }),
  } as unknown as SyncClientLike;
  return { client, get reads() { return reads; } };
}

it('coalesces overlapping sync requests and retains a requested full reconciliation', async () => {
  const db = await database();
  let release!: () => void;
  const server = cloud(() => new Promise<void>(resolve => { release = resolve; }));
  const first = syncAll(userId, server.client, db);
  const second = syncAll(userId, server.client, db);
  const full = syncAll(userId, server.client, db, { fullSync: true });
  while (!release) await new Promise(resolve => setTimeout(resolve, 0));
  release(); await Promise.all([first, second, full]);
  expect(server.reads).toBe(12);
});

it('does not apply a delayed response after its account or foreground work was cancelled', async () => {
  const db = await database();
  let release!: () => void; let current = true;
  const server = cloud(() => new Promise<void>(resolve => { release = resolve; }), true);
  const pending = syncAll(userId, server.client, db, { isCurrent: () => current });
  const result = expect(pending).rejects.toBeInstanceOf(SyncCancelledError);
  while (!release) await new Promise(resolve => setTimeout(resolve, 0));
  current = false; release(); await result;
  expect(await db.user_settings.count()).toBe(0);
  expect(server.reads).toBe(1);
});

it('finishes first-login push/reconciliation without repeating the completed bootstrap pull', async () => {
  const db = await database(); const server = cloud();
  await syncAll(userId, server.client, db, { fullSync: true, skipPull: true });
  expect(server.reads).toBe(6);
});

it('does not coalesce different explicitly supplied cloud clients', async () => {
  const db = await database(); const first = cloud(); const second = cloud();
  await Promise.all([syncAll(userId, first.client, db), syncAll(userId, second.client, db)]);
  expect(first.reads).toBe(6); expect(second.reads).toBe(6);
});
