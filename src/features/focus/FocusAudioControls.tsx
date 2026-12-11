import { Headphones, Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { AudioEqualizer } from '@/components/ui/MotionPrimitives';
import type { AudioRuntime } from '@/hooks/useAudioRuntime';
import type { FocusPreset } from '@/types/audio';
import { FOCUS_PRESETS } from '@/utils/audioCatalog';

export function FocusAudioControls({ audio, working }: { audio: AudioRuntime; working: boolean }) {
  const selected = FOCUS_PRESETS.find(preset => preset.id === audio.preferences.focusPreset)!;
  return (
    <section aria-label="Nhạc Focus" className="w-full max-w-xs mt-6 border-t border-[var(--border)] pt-4 text-left">
      <label htmlFor="focus-audio-preset" className="flex items-center gap-2 text-xs font-semibold mb-2">
        <Headphones size={15} />
        <span>Nhạc tập trung</span>
        {selected.id !== 'off' && (
          <AudioEqualizer active={audio.status.focusPlaying} className="ml-auto" />
        )}
      </label>
      <div className="flex items-center gap-2">
        <select id="focus-audio-preset" value={audio.preferences.focusPreset}
          onChange={event => void audio.choosePreset(event.target.value as FocusPreset)}
          className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs">
          {FOCUS_PRESETS.map(preset => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
        </select>
        <Button variant="outline" disabled={selected.id === 'off'}
          aria-label={audio.focusIntent ? 'Tạm dừng nhạc Focus' : 'Phát nhạc Focus'}
          onClick={() => void audio.toggleFocus()}>
          {audio.focusIntent ? <Pause size={16} /> : <Play size={16} />}
        </Button>
      </div>
      <p className="mt-2 text-xs text-[var(--muted-text)]" role="status">
        {selected.id === 'off' ? selected.description
          : audio.deadline ? 'Nhạc tạm dừng để phát báo thức'
          : audio.focusIntent && !working ? 'Nhạc sẽ phát khi tiếp tục làm việc'
          : audio.preferences.focusVolume === 0 ? 'Nhạc đang tắt tiếng'
          : audio.focusIntent && !audio.ownsAudio && audio.status.ready ? 'Âm thanh đang được phát ở tab khác'
          : audio.status.focusPlaying ? `${selected.description} · Đang phát`
          : audio.focusIntent ? 'Đang chuẩn bị âm thanh…' : selected.description}
      </p>
      <label className="flex items-center gap-3 mt-3 text-xs text-[var(--muted-text)]">
        <span className="shrink-0">Âm lượng nhạc</span>
        <input type="range" min="0" max="100" aria-label="Âm lượng nhạc Focus"
          value={Math.round(audio.preferences.focusVolume * 100)}
          onChange={event => void audio.savePreferences({ focusVolume: Number(event.target.value) / 100 })}
          className="min-h-11 min-w-0 flex-1 accent-[var(--primary)]" />
        <span className="tabnums w-8 text-right">{Math.round(audio.preferences.focusVolume * 100)}%</span>
      </label>
      <p className="text-xs text-[var(--muted-text)]">Có sẵn offline sau khi ứng dụng cập nhật xong.</p>
      {audio.error && <p role="alert" className="mt-2 text-xs text-[var(--rose)]">{audio.error}</p>}
    </section>
  );
}
