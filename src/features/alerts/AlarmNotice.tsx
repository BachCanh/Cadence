import { BellRing, Volume2, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { AudioRuntime } from '@/hooks/useAudioRuntime';
import { audioPlayer } from '@/utils/sound';
import { startTimer } from '@/engines/timerEngine';
import { getTaskById } from '@/db/repositories/taskRepo';
import { useState } from 'react';

export function AlarmNotice({ audio, userId, onCompletePomodoroBreak }: {
  audio: AudioRuntime; userId: string; onCompletePomodoroBreak: (taskId: string) => Promise<void>;
}) {
  const [actionError, setActionError] = useState<string | null>(null);
  const runAction = (action: () => Promise<unknown>) => {
    setActionError(null);
    void action().catch(() => setActionError('Chưa thực hiện được thao tác. Hãy thử lại.'));
  };
  if (!audio.alarms.length) return null;
  return (
    <section aria-label="Báo thức Cadence" role="region"
      className="fixed z-[85] top-[calc(3.75rem+env(safe-area-inset-top))] left-1/2 -translate-x-1/2 w-[min(94vw,420px)] rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm shadow-[0_8px_24px_rgba(14,13,11,0.18)]">
      <div className="flex items-center gap-2">
        <BellRing size={18} className="text-[var(--primary)] shrink-0" />
        <strong className="flex-1">{audio.deadline ? 'Báo thức' : 'Thông báo chờ xác nhận'}</strong>
        <button type="button" aria-label="Đóng tất cả báo thức" onClick={() => void audio.dismiss()}
          className="min-h-11 min-w-11 grid place-items-center rounded-xl hover:bg-[var(--surface-2)]"><X size={18} /></button>
      </div>
      <ul aria-live="polite" className="max-h-32 overflow-y-auto mt-1 space-y-2 text-xs">
        {audio.alarms.map(alarm => <li key={alarm.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="flex-1 min-w-0 break-words">{alarm.message}</span>
          {alarm.task_id && alarm.kind === 'target_reached' && <button type="button"
            className="min-h-11 px-2 rounded-lg font-semibold text-[var(--primary)] hover:bg-[var(--surface-2)]"
            onClick={() => runAction(async () => {
              const task = await getTaskById(alarm.task_id!);
              if (task?.user_id === userId && task.deleted_at === null && task.status === 'completed') {
                await startTimer({ taskId: task.id, mode: 'stopwatch' });
              }
              await audio.dismiss([alarm.id]);
            })}>Làm thêm</button>}
          {alarm.task_id && alarm.kind === 'pomo_break_completed' && <button type="button"
            className="min-h-11 px-2 rounded-lg font-semibold text-[var(--primary)] hover:bg-[var(--surface-2)]"
            onClick={() => runAction(() => onCompletePomodoroBreak(alarm.task_id!))}>Hoàn tất nghỉ</button>}
        </li>)}
      </ul>
      <p className="mt-2 text-xs text-[var(--muted-text)]">
        {audio.deadline ? 'Chuông tự dừng sau tối đa 60 giây.' : 'Chuông đã dừng. Các đồng hồ giữ nguyên trạng thái.'}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => void audio.dismiss()}>
          {audio.deadline ? 'Tắt chuông' : 'Đã xem'}
        </Button>
        {!audio.status.ready && audio.deadline && <Button variant="outline" onClick={() => void audioPlayer.unlock()}>
          <Volume2 size={15} /> Bật âm thanh
        </Button>}
      </div>
      {(actionError || audio.error) && <p role="alert" className="mt-2 text-xs text-[var(--rose)]">{actionError || audio.error}</p>}
    </section>
  );
}
