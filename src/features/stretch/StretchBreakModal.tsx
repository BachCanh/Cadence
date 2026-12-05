import { Activity, Check, Play, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { db } from '@/db/dexie';
import {
  closeStretchWithoutResume,
  markQuickStretchDone,
  resumeFromStretchBreak,
  snoozeStretchBreak,
  startStretchBreak,
} from '@/engines/stretchEngine';
import { cn, formatMinutesSeconds } from '@/lib/utils';
import type { StretchRuntimeState, UserSettings } from '@/types/models';

export interface StretchBreakModalProps {
  userId: string;
  nowMs: number;
  stretchState: StretchRuntimeState | undefined;
  settings: UserSettings | undefined;
  forceOpen: boolean;
  onCloseForceOpen: () => void;
}

export function StretchBreakModal({
  userId,
  nowMs,
  stretchState,
  settings,
  forceOpen,
  onCloseForceOpen,
}: StretchBreakModalProps) {
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());

  const status = stretchState?.status ?? 'idle';
  const isVisible =
    forceOpen ||
    status === 'prompting' ||
    status === 'resting' ||
    status === 'ready_to_resume';

  useEffect(() => {
    if (status === 'resting') {
      setCheckedIds(new Set());
    }
  }, [status]);

  if (!isVisible) {
    return null;
  }

  const intervalMin = settings?.stretch_interval_min ?? 60;
  const durationMin = settings?.stretch_duration_min ?? 3;
  const snoozeMin = settings?.stretch_snooze_min ?? 5;
  const checklist = settings?.stretch_checklist ?? [];
  const pausedCount = stretchState?.paused_task_ids.length ?? 0;

  const breakTargetSec = stretchState?.break_target_sec ?? durationMin * 60;
  const breakElapsedSec =
    stretchState?.break_started_at !== null &&
    stretchState?.break_started_at !== undefined
      ? Math.max(
          0,
          Math.floor(
            (nowMs - Date.parse(stretchState.break_started_at)) / 1000,
          ),
        )
      : 0;
  const breakRemainingSec = Math.max(0, breakTargetSec - breakElapsedSec);
  const ringCircumference = 2 * Math.PI * 64;
  const ringOffset =
    breakTargetSec > 0
      ? ringCircumference * (1 - breakRemainingSec / breakTargetSec)
      : 0;

  const toggleCheckItem = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleStartBreak = async () => {
    await startStretchBreak(userId, new Date(), db);
    onCloseForceOpen();
  };

  const handleQuickDone = async () => {
    await markQuickStretchDone(userId, new Date(), db);
    onCloseForceOpen();
  };

  const handleSnooze = async () => {
    await snoozeStretchBreak(userId, new Date(), db);
    onCloseForceOpen();
  };

  const handleResume = async () => {
    await resumeFromStretchBreak(userId, new Date(), db);
    onCloseForceOpen();
  };

  const handleCloseWithoutResume = async () => {
    await closeStretchWithoutResume(userId, new Date(), db);
    onCloseForceOpen();
  };

  const viewState: 'prompting' | 'resting' | 'ready_to_resume' =
    status === 'resting'
      ? 'resting'
      : status === 'ready_to_resume'
        ? 'ready_to_resume'
        : 'prompting';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Nhắc nhở giãn cơ"
      className="stretch-modal fixed inset-0 z-50 bg-black/55 backdrop-blur-xs grid place-items-center p-4"
    >
      <div className="stretch-panel relative w-full max-w-[380px] rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center shadow-2xl">
        {viewState === 'prompting' && (
          <button
            type="button"
            aria-label="Đóng nhắc nhở giãn cơ"
            onClick={() =>
              status === 'prompting' ? void handleSnooze() : onCloseForceOpen()
            }
            className="absolute top-3 right-3 p-1.5 rounded-md text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors"
          >
            <X size={16} />
          </button>
        )}

        {/* State 1: Prompting */}
        {viewState === 'prompting' && (
          <div>
            <div className="w-10 h-10 rounded-xl bg-[var(--indigo)]/15 text-[var(--indigo)] grid place-items-center mx-auto mb-3.5">
              <Activity size={20} />
            </div>
            <div className="text-[10px] font-bold tracking-widest text-[var(--faint)] uppercase">
              Nhắc nhở giãn cơ
            </div>
            <h2 className="text-xl font-bold tracking-tight mt-2 mb-1.5">
              Đã đến lúc đứng dậy!
            </h2>
            <p className="text-xs text-[var(--muted-text)] leading-relaxed mb-5">
              Bạn đã ngồi làm việc liên tục {intervalMin} phút. Hãy đứng dậy
              vận động nhẹ trong {durationMin} phút.
            </p>

            <div className="space-y-2">
              <Button
                variant="primary"
                className="w-full h-10"
                onClick={() => void handleStartBreak()}
              >
                <Play size={14} fill="currentColor" />
                <span>Bắt đầu nghỉ giãn cơ ({durationMin}m)</span>
              </Button>
              <Button
                variant="secondary"
                className="w-full h-9"
                onClick={() => void handleQuickDone()}
              >
                <Check size={14} />
                <span>Đã giãn cơ xong</span>
              </Button>
              <Button
                variant="ghost"
                className="w-full h-8 text-[var(--faint)]"
                onClick={() => void handleSnooze()}
              >
                <span>Nhắc lại sau {snoozeMin} phút</span>
              </Button>
            </div>
          </div>
        )}

        {/* State 2: Resting (Countdown + temporary checklist + ONLY 1 secondary button) */}
        {viewState === 'resting' && (
          <div>
            <div className="text-[10px] font-bold tracking-widest text-[var(--faint)] uppercase">
              Đang nghỉ giãn cơ
            </div>

            <div className="relative w-36 h-36 mx-auto my-4">
              <svg viewBox="0 0 144 144" className="w-full h-full -rotate-90">
                <circle
                  cx="72"
                  cy="72"
                  r="64"
                  fill="none"
                  stroke="var(--border)"
                  strokeWidth="4"
                />
                <circle
                  cx="72"
                  cy="72"
                  r="64"
                  fill="none"
                  stroke="var(--indigo)"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="transition-all duration-500"
                />
              </svg>
              <strong className="absolute inset-0 grid place-items-center text-2xl font-semibold tabnums">
                {formatMinutesSeconds(breakRemainingSec)}
              </strong>
            </div>

            <p className="text-xs text-[var(--muted-text)] mb-4">
              Đã tạm dừng {pausedCount} task đang chạy
            </p>

            {checklist.length > 0 ? (
              <div className="text-left border-t border-[var(--border)] mb-4">
                {checklist.map((item) => {
                  const checked = checkedIds.has(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleCheckItem(item.id)}
                      className="w-full flex items-center gap-2.5 py-2 border-b border-[var(--border)] text-xs text-left"
                    >
                      <span
                        className={cn(
                          'w-4 h-4 rounded border grid place-items-center shrink-0',
                          checked
                            ? 'bg-[var(--green)] border-[var(--green)] text-white'
                            : 'border-[var(--faint)]',
                        )}
                      >
                        {checked && <Check size={10} />}
                      </span>
                      <span
                        className={cn(
                          'flex-1',
                          checked && 'line-through text-[var(--faint)]',
                        )}
                      >
                        {item.text}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-[11px] text-[var(--faint)] mb-4">
                Vươn vai, xoay cổ nhẹ và nhìn xa để thư giãn mắt.
              </p>
            )}

            <Button
              variant="secondary"
              className="w-full h-9"
              onClick={() => void handleResume()}
            >
              Kết thúc sớm &amp; Quay lại làm việc
            </Button>
          </div>
        )}

        {/* State 3: Ready to Resume */}
        {viewState === 'ready_to_resume' && (
          <div>
            <div className="w-10 h-10 rounded-xl bg-[var(--green)]/15 text-[var(--green)] grid place-items-center mx-auto mb-3.5">
              <Check size={20} />
            </div>
            <div className="text-[10px] font-bold tracking-widest text-[var(--faint)] uppercase">
              Nghỉ giãn cơ hoàn tất
            </div>
            <h2 className="text-xl font-bold tracking-tight mt-2 mb-1.5">
              Sẵn sàng tiếp tục?
            </h2>
            <p className="text-xs text-[var(--muted-text)] leading-relaxed mb-5">
              Bộ đếm ngồi liên tục đã được đặt lại về 0.
            </p>

            <div className="space-y-2">
              <Button
                variant="primary"
                className="w-full h-10"
                onClick={() => void handleResume()}
              >
                <Play size={14} fill="currentColor" />
                <span>
                  Quay lại làm việc (Tiếp tục {pausedCount} task)
                </span>
              </Button>
              <Button
                variant="secondary"
                className="w-full h-9"
                onClick={() => void handleCloseWithoutResume()}
              >
                Đóng (Giữ tạm dừng)
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
