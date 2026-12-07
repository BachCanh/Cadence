import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { CadenceDB } from '../../db/dexie';
import { claimAudioLease, dismissAlarms, getAudioState, releaseAudioLease, silenceAlarms, updateAudioPreferences } from '../../db/repositories/audioRepo';
import { createDefaultUserSettings } from '../../db/seed';
import { createTask } from '../../db/repositories/taskRepo';
import { alarmDeadline, appendAlarm, initialAudioState, pendingAlarms } from '../audioEngine';
import { evaluateTimerTick, startTimer, completePomodoroBreak } from '../timerEngine';
import { evaluateStretchTick, startStretchBreak, resumeFromStretchBreak } from '../stretchEngine';
import { exportBackupJson, importBackupJson } from '../backupEngine';
import { mergeGuestDataToUser } from '../../sync/guestMerge';

const U = '11111111-1111-4111-8111-111111111111';
const t0 = Date.parse('2026-12-07T02:00:00.000Z');
const at = (seconds: number) => new Date(t0 + seconds * 1000);
const connections: CadenceDB[] = [];
async function setup(name = `audio-${crypto.randomUUID()}`) {
  const db = new CadenceDB(name); connections.push(db);
  await db.user_settings.put({ ...createDefaultUserSettings(U, at(0).toISOString()), pomo_work_min: 1, pomo_short_break_min: 1, stretch_interval_min: 1, stretch_duration_min: 1 });
  return db;
}
const event = (id: string, created_at: number) => ({ id, kind: 'target_reached' as const, task_id: 'task', message: 'Đã đủ giờ', created_at });
afterEach(async () => { const dbs = connections.splice(0); dbs.forEach(db => db.close()); for (const db of dbs) await db.delete(); });

describe('PWA audio policy', () => {
  it('groups simultaneous events without extending a 60-second alarm; expiry retains its notice', () => {
    const first = appendAlarm(initialAudioState(U), event('1', t0));
    const second = appendAlarm(first, event('2', t0 + 30_000));
    expect(second.alarms.map(a => a.ring_until)).toEqual([t0 + 60_000, t0 + 60_000]);
    expect(appendAlarm(second, event('1', t0 + 40_000))).toBe(second);
    expect(alarmDeadline(second.alarms, t0 + 59_999)).toBe(t0 + 60_000);
    expect(alarmDeadline(second.alarms, t0 + 60_000)).toBeNull();
    expect(pendingAlarms(second.alarms)).toHaveLength(2);
    expect(appendAlarm(second, event('3', t0 + 90_000)).alarms.at(-1)?.ring_until).toBe(t0 + 150_000);
  });

  it('bounds retained events', () => {
    let state = initialAudioState(U);
    for (let i = 0; i < 100; i++) state = appendAlarm(state, event(String(i), t0 + i));
    expect(state.alarms).toHaveLength(50);
  });

  it('preserves independent device preferences and rejects invalid input without writing the outbox', async () => {
    const db = await setup();
    await updateAudioPreferences(U, { focusPreset: 'piano', focusVolume: 0.2, alarmVolume: 0.8 }, db);
    expect((await getAudioState(U, db)).preferences).toMatchObject({ focusPreset: 'piano', focusVolume: 0.2, alarmVolume: 0.8 });
    await expect(updateAudioPreferences(U, { alarmVolume: NaN }, db)).rejects.toThrow('Invalid audio');
    expect((await getAudioState('other', db)).preferences.focusPreset).toBe('off');
    expect(await db.sync_outbox.count()).toBe(0);
  });

  it('records one target alarm across connections, retains the deadline through reload, and acknowledges without changing the task', async () => {
    const db = await setup(), other = new CadenceDB(db.name); connections.push(other); await other.open();
    const task = await createTask(U, { title: 'Study', logical_date: '2026-12-07', target_duration_sec: 60 }, db, at(0).toISOString());
    await startTimer({ taskId: task.id, now: at(0), database: db });
    await Promise.all([evaluateTimerTick(task.id, at(60), db), evaluateTimerTick(task.id, at(60), other)]);
    expect((await getAudioState(U, db)).alarms).toHaveLength(1);
    db.close(); await db.open();
    expect(alarmDeadline((await getAudioState(U, db)).alarms, at(90).getTime())).toBe(at(120).getTime());
    const before = await db.tasks.get(task.id);
    await dismissAlarms(U, undefined, db, at(91).getTime());
    expect(await db.tasks.get(task.id)).toEqual(before);
    expect(pendingAlarms((await getAudioState(U, db)).alarms)).toEqual([]);
    await startTimer({ taskId: task.id, now: at(100), database: db });
    await evaluateTimerTick(task.id, at(300), db);
    expect((await getAudioState(U, db)).alarms).toHaveLength(1);
    expect((await db.tasks.get(task.id))?.is_overtime).toBe(true);
  });

  it('rolls back the alarm when the timer transition transaction fails', async () => {
    const db = await setup();
    const task = await createTask(U, { title: 'Atomic', logical_date: '2026-12-07', target_duration_sec: 10 }, db, at(0).toISOString());
    await startTimer({ taskId: task.id, now: at(0), database: db });
    await expect(db.transaction('rw', db.tables, async () => {
      await evaluateTimerTick(task.id, at(10), db);
      throw new Error('rollback');
    })).rejects.toThrow('rollback');
    expect((await getAudioState(U, db)).alarms).toEqual([]);
    expect((await db.tasks.get(task.id))?.status).toBe('in_progress');
  });

  it('prioritizes a target coinciding with Pomodoro work expiry', async () => {
    const db = await setup();
    const task = await createTask(U, { title: 'Same moment', logical_date: '2026-12-07', target_duration_sec: 60 }, db, at(0).toISOString());
    await startTimer({ taskId: task.id, mode: 'pomodoro', now: at(0), database: db });
    await evaluateTimerTick(task.id, at(60), db);
    expect((await getAudioState(U, db)).alarms.map(a => a.kind)).toEqual(['target_reached']);
    expect(await db.pomo_runtime_state.count()).toBe(0);
  });

  it('emits distinct work/break alarms and completing rest acknowledges both without logging break time', async () => {
    const db = await setup();
    const task = await createTask(U, { title: 'Pomo', logical_date: '2026-12-07' }, db, at(0).toISOString());
    await startTimer({ taskId: task.id, mode: 'pomodoro', now: at(0), database: db });
    await evaluateTimerTick(task.id, at(60), db);
    await evaluateTimerTick(task.id, at(120), db);
    expect((await getAudioState(U, db)).alarms.map(a => a.kind)).toEqual(['pomo_work_completed', 'pomo_break_completed']);
    await completePomodoroBreak(task.id, db, at(120));
    expect(pendingAlarms((await getAudioState(U, db)).alarms)).toEqual([]);
    expect((await db.time_sessions.toArray()).reduce((sum, row) => sum + row.duration_sec, 0)).toBe(60);
  });

  it('clears the Stretch alarm on rest actions and reports rest completion only once', async () => {
    const db = await setup();
    const task = await createTask(U, { title: 'Stretch', logical_date: '2026-12-07' }, db, at(0).toISOString());
    await startTimer({ taskId: task.id, now: at(0), database: db });
    await evaluateStretchTick(U, at(0), db); await evaluateStretchTick(U, at(60), db);
    expect(pendingAlarms((await getAudioState(U, db)).alarms).map(a => a.kind)).toEqual(['stretch_prompt']);
    await startStretchBreak(U, at(60), db);
    expect(pendingAlarms((await getAudioState(U, db)).alarms)).toEqual([]);
    await evaluateStretchTick(U, at(120), db); await evaluateStretchTick(U, at(121), db);
    expect(pendingAlarms((await getAudioState(U, db)).alarms).map(a => a.kind)).toEqual(['stretch_break_completed']);
    await resumeFromStretchBreak(U, at(122), db);
    expect(pendingAlarms((await getAudioState(U, db)).alarms)).toEqual([]);
    expect((await db.time_sessions.toArray()).filter(s => s.ended_at === null)).toHaveLength(1);
  });

  it('grants one playback lease, expires it, and never lets the former owner release its successor', async () => {
    const db = await setup(), other = new CadenceDB(db.name); connections.push(other); await other.open();
    const claims = await Promise.all([claimAudioLease(U, 'one', t0, db), claimAudioLease(U, 'two', t0, other)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    const winner = claims[0] ? 'one' : 'two', successor = claims[0] ? 'two' : 'one';
    expect(await claimAudioLease(U, successor, t0 + 5999, other)).toBe(false);
    expect(await claimAudioLease(U, successor, t0 + 6000, other)).toBe(true);
    await releaseAudioLease(U, winner, db);
    expect((await getAudioState(U, db)).lease?.owner).toBe(successor);
  });

  it('muting retains notices and prevents replay when sound is re-enabled', async () => {
    const db = await setup();
    await db.audio_runtime_state.put(appendAlarm(initialAudioState(U), event('1', t0)));
    await silenceAlarms(U, db, t0 + 5000);
    const state = await getAudioState(U, db);
    expect(alarmDeadline(state.alarms, t0 + 5001)).toBeNull();
    expect(pendingAlarms(state.alarms)).toHaveLength(1);
  });

  it('Replace clears pending alarms but retains preferences, while guest merge carries only preferences', async () => {
    const db = await setup();
    await updateAudioPreferences(U, { focusPreset: 'ambient' }, db);
    const state = await getAudioState(U, db);
    await db.audio_runtime_state.put(appendAlarm(state, event('1', t0)));
    const backup = await exportBackupJson(U, db);
    expect(backup).not.toHaveProperty('audio_runtime_state');
    await importBackupJson(U, backup, 'replace', db, at(1).toISOString());
    expect((await getAudioState(U, db)).preferences.focusPreset).toBe('ambient');
    expect((await getAudioState(U, db)).alarms).toEqual([]);
    await updateAudioPreferences('local_guest', { focusPreset: 'rain' }, db);
    await mergeGuestDataToUser('new-user', db);
    expect((await getAudioState('new-user', db)).preferences.focusPreset).toBe('rain');
    expect(await db.audio_runtime_state.get('local_guest')).toBeUndefined();
  });

  it('upgrades an existing v3 database without losing work records or inventing alarm events', async () => {
    const name = `audio-migration-${crypto.randomUUID()}`;
    const old = new Dexie(name);
    old.version(3).stores({ tasks: '&id, user_id, logical_date, [user_id+logical_date], [user_id+recurring_rule_id+logical_date], status, sort_order, updated_at' });
    await old.table('tasks').put({ id: 'existing', user_id: U, title: 'Preserved' }); old.close();
    const upgraded = new CadenceDB(name); connections.push(upgraded); await upgraded.open();
    expect((await upgraded.tasks.get('existing'))?.title).toBe('Preserved');
    expect(await upgraded.audio_runtime_state.count()).toBe(0);
  });
});
