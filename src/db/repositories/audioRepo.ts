import { type CadenceDB, db } from '../dexie';
import { acknowledgeAlarms, appendAlarm, AUDIO_LEASE_MS, initialAudioState, validateAudioPreferences } from '../../engines/audioEngine';
import type { AlarmEvent, AudioPreferences } from '../../types/audio';

export async function getAudioState(userId: string, database: CadenceDB = db) {
  return (await database.audio_runtime_state.get(userId)) ?? initialAudioState(userId);
}

export async function updateAudioPreferences(userId: string, patch: Partial<AudioPreferences>, database: CadenceDB = db) {
  return database.transaction('rw', database.audio_runtime_state, async () => {
    const state = await getAudioState(userId, database);
    const preferences = { ...state.preferences, ...patch };
    validateAudioPreferences(preferences);
    await database.audio_runtime_state.put({ ...state, preferences });
  });
}

// Called inside the same transaction as the business transition, never from the player.
export async function enqueueAlarm(database: CadenceDB, userId: string,
  event: Omit<AlarmEvent, 'ring_until' | 'acknowledged_at'>) {
  const state = await getAudioState(userId, database);
  const next = appendAlarm(state, event);
  if (next !== state) await database.audio_runtime_state.put(next);
}

export async function dismissAlarms(userId: string, filter?: { taskId?: string; stretch?: boolean; ids?: string[] }, database: CadenceDB = db, now = Date.now()) {
  return database.transaction('rw', database.audio_runtime_state, async () => {
    const state = await getAudioState(userId, database);
    const next = acknowledgeAlarms(state, now, alarm => !filter ||
      (filter.taskId !== undefined && alarm.task_id === filter.taskId) ||
      (filter.stretch === true && alarm.kind.startsWith('stretch_')) ||
      (filter.ids !== undefined && filter.ids.includes(alarm.id)));
    if (JSON.stringify(next.alarms) !== JSON.stringify(state.alarms)) await database.audio_runtime_state.put(next);
  });
}

export async function silenceAlarms(userId: string, database: CadenceDB = db, now = Date.now()) {
  return database.transaction('rw', database.audio_runtime_state, async () => {
    const state = await getAudioState(userId, database);
    if (state.alarms.some(alarm => alarm.acknowledged_at === null && alarm.ring_until > now)) {
      await database.audio_runtime_state.put({ ...state, alarms: state.alarms.map(alarm =>
        alarm.acknowledged_at === null ? { ...alarm, ring_until: Math.min(alarm.ring_until, now) } : alarm) });
    }
  });
}

export async function claimAudioLease(userId: string, owner: string, now = Date.now(), database: CadenceDB = db): Promise<boolean> {
  return database.transaction('rw', database.audio_runtime_state, async () => {
    const state = await getAudioState(userId, database);
    if (state.lease && state.lease.owner !== owner && state.lease.until > now) return false;
    await database.audio_runtime_state.put({ ...state, lease: { owner, until: now + AUDIO_LEASE_MS } });
    return true;
  });
}

export async function releaseAudioLease(userId: string, owner: string, database: CadenceDB = db) {
  return database.transaction('rw', database.audio_runtime_state, async () => {
    const state = await getAudioState(userId, database);
    if (state.lease?.owner === owner) await database.audio_runtime_state.put({ ...state, lease: null });
  });
}
