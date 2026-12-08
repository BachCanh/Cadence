import { useEffect, useSyncExternalStore } from 'react';
import { useLiveQuery } from '@/hooks/useForegroundLiveQuery';
import { AudioLines } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { getAudioState, updateAudioPreferences } from '@/db/repositories/audioRepo';
import { DEFAULT_AUDIO_PREFERENCES } from '@/engines/audioEngine';
import type { AlarmTone } from '@/types/audio';
import { ALARM_TONES } from '@/utils/audioCatalog';
import { audioPlayer } from '@/utils/sound';

export function AlarmSoundSettings({ userId, onError }: { userId: string; onError: (message: string) => void }) {
  const runtime = useLiveQuery(() => getAudioState(userId), [userId]);
  const preferences = runtime?.preferences ?? DEFAULT_AUDIO_PREFERENCES;
  const status = useSyncExternalStore(audioPlayer.subscribe, audioPlayer.getSnapshot);
  useEffect(() => () => audioPlayer.stopPreview(), []);
  const save = async (patch: Parameters<typeof updateAudioPreferences>[1]) => {
    try { await updateAudioPreferences(userId, patch); }
    catch { onError('Không lưu được cài đặt chuông. Hãy thử lại.'); }
  };
  return <div className="space-y-3 border-t border-[var(--border)] pt-3">
    <label htmlFor="alarm-tone" className="block text-xs font-medium">Mẫu chuông báo thức</label>
    <div className="flex flex-wrap items-center gap-2">
      <select id="alarm-tone" value={preferences.alarmTone}
        onChange={event => { audioPlayer.stopPreview(); void save({ alarmTone: event.target.value as AlarmTone }); }}
        className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs">
        {ALARM_TONES.map(tone => <option key={tone.id} value={tone.id}>{tone.label}</option>)}
      </select>
      <Button size="sm" variant="outline" disabled={status.alarmPlaying}
        onClick={() => status.previewPlaying ? audioPlayer.stopPreview() : void audioPlayer.previewAlarm(preferences.alarmTone, preferences.alarmVolume)}>
        <AudioLines size={14} /> {status.previewPlaying ? 'Dừng thử chuông' : 'Thử chuông'}
      </Button>
    </div>
    <label className="flex items-center gap-3 text-xs text-[var(--muted-text)]">
      <span className="shrink-0">Âm lượng chuông</span>
      <input type="range" min="0" max="100" aria-label="Âm lượng chuông báo thức"
        value={Math.round(preferences.alarmVolume * 100)}
        onChange={event => void save({ alarmVolume: Number(event.target.value) / 100 })}
        className="min-h-11 min-w-0 flex-1 accent-[var(--primary)]" />
      <span className="tabnums w-8 text-right">{Math.round(preferences.alarmVolume * 100)}%</span>
    </label>
    <p className="text-xs text-[var(--muted-text)]">Lặp tối đa 60 giây khi đủ giờ làm hoặc đến giờ nghỉ. Lựa chọn âm thanh lưu riêng trên thiết bị này.</p>
    {status.error && <p role="alert" className="text-xs text-[var(--rose)]">{status.error}</p>}
  </div>;
}
