import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useLiveQuery } from '@/hooks/useForegroundLiveQuery';
import { alarmDeadline, AUDIO_LEASE_MS, DEFAULT_AUDIO_PREFERENCES, pendingAlarms } from '@/engines/audioEngine';
import { claimAudioLease, dismissAlarms, getAudioState, releaseAudioLease, silenceAlarms, updateAudioPreferences } from '@/db/repositories/audioRepo';
import type { FocusPreset } from '@/types/audio';
import { audioPlayer } from '@/utils/sound';
import { isPageFrozen } from '@/runtime/pageLifecycle';

export function useAudioRuntime(userId: string, ready: boolean, soundEnabled: boolean, focusTaskId: string | null, focusWorking: boolean, backgroundRuntime = false) {
  const status = useSyncExternalStore(audioPlayer.subscribe, audioPlayer.getSnapshot);
  const runtime = useLiveQuery(() => ready ? getAudioState(userId) : undefined, [userId, ready], undefined,
    backgroundRuntime || status.focusPlaying || status.alarmPlaying);
  const [now, setNow] = useState(Date.now);
  const [ownsAudio, setOwnsAudio] = useState(false);
  const [leaseUntil, setLeaseUntil] = useState(0);
  const [focusIntent, setFocusIntent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const owner = useRef(crypto.randomUUID());
  const preferences = runtime?.preferences ?? DEFAULT_AUDIO_PREFERENCES;
  const alarms = useMemo(() => pendingAlarms(runtime?.alarms ?? []), [runtime?.alarms]);
  const deadline = soundEnabled ? alarmDeadline(alarms, now) : null;
  const wantsFocus = focusIntent && focusTaskId !== null && focusWorking && preferences.focusPreset !== 'off';
  const needsAudio = ready && status.ready && (deadline !== null || wantsFocus);

  useEffect(() => { setFocusIntent(false); audioPlayer.stopFocus(); }, [focusTaskId]);

  useEffect(() => {
    const gesture = () => { if (!audioPlayer.getSnapshot().ready) void audioPlayer.unlock(); };
    document.addEventListener('pointerdown', gesture);
    document.addEventListener('keydown', gesture);
    const visible = () => { setNow(Date.now()); if (document.visibilityState === 'visible') gesture(); };
    document.addEventListener('visibilitychange', visible);
    return () => {
      document.removeEventListener('pointerdown', gesture);
      document.removeEventListener('keydown', gesture);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);

  useEffect(() => {
    if (!alarms.length) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [alarms.length]);

  useEffect(() => {
    let active = true, busy = false;
    const ownerId = owner.current;
    const claim = async () => {
      if (busy || isPageFrozen()) return;
      busy = true;
      try {
        const claimedAt = Date.now();
        const owns = needsAudio && await claimAudioLease(userId, ownerId, claimedAt);
        if (active) { setOwnsAudio(owns); setLeaseUntil(owns ? claimedAt + AUDIO_LEASE_MS : 0); }
        else if (owns) await releaseAudioLease(userId, ownerId);
      } catch { if (active && !isPageFrozen()) setError('Không lưu được trạng thái âm thanh. Hãy thử tải lại.'); }
      finally { busy = false; }
    };
    void claim();
    const timer = window.setInterval(() => { void claim(); }, 2000);
    return () => {
      active = false; window.clearInterval(timer);
      audioPlayer.stopAll();
      void releaseAudioLease(userId, ownerId).catch(() => {});
    };
  }, [userId, needsAudio]);

  useEffect(() => {
    void audioPlayer.setAlarm(preferences.alarmTone, preferences.alarmVolume, ownsAudio && ready ? deadline : null, leaseUntil);
  }, [ownsAudio, ready, deadline, preferences.alarmTone, preferences.alarmVolume, status.ready, leaseUntil]);

  useEffect(() => {
    void audioPlayer.setFocus(preferences.focusPreset, preferences.focusVolume,
      ownsAudio && wantsFocus && !deadline && !status.previewPlaying, leaseUntil);
  }, [ownsAudio, wantsFocus, deadline, preferences.focusPreset, preferences.focusVolume, status.ready, status.previewPlaying, leaseUntil]);

  useEffect(() => {
    if (!ready || soundEnabled) return;
    audioPlayer.stopAlarm();
    void silenceAlarms(userId).catch(() => setError('Chưa lưu được thao tác tắt âm thanh.'));
  }, [userId, ready, soundEnabled, runtime?.alarms]);

  useEffect(() => () => audioPlayer.stopAll(), [userId]);

  const savePreferences = useCallback(async (patch: Parameters<typeof updateAudioPreferences>[1]) => {
    try { await updateAudioPreferences(userId, patch); setError(null); }
    catch { setError('Không lưu được lựa chọn âm thanh. Hãy thử lại.'); }
  }, [userId]);

  const choosePreset = async (preset: FocusPreset) => {
    if (preset === 'off') audioPlayer.stopFocus();
    else await audioPlayer.unlock();
    setFocusIntent(preset !== 'off');
    await savePreferences({ focusPreset: preset });
  };

  const toggleFocus = async () => {
    if (focusIntent) { audioPlayer.stopFocus(); setFocusIntent(false); }
    else if (await audioPlayer.unlock()) setFocusIntent(true);
  };

  const dismiss = async (ids?: string[]) => {
    audioPlayer.stopAlarm();
    try { await dismissAlarms(userId, ids ? { ids } : undefined); }
    catch { setError('Chưa lưu được thao tác tắt chuông. Hãy thử lại.'); }
  };

  return { preferences, status, alarms, deadline, focusIntent, ownsAudio,
    error: error ?? status.error, savePreferences, choosePreset, toggleFocus, dismiss };
}

export type AudioRuntime = ReturnType<typeof useAudioRuntime>;
