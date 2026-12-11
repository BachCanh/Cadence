import { Activity, Check, Play, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { AnimatedCheckIcon, CADENCE_EASE } from '@/components/ui/MotionPrimitives';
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

  useEffect(() => {
    if (!isVisible || status === 'resting') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (status === 'prompting') {
          void snoozeStretchBreak(userId, new Date(), db).then(() =>
            onCloseForceOpen(),
          );
        } else {
          onCloseForceOpen();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isVisible, status, userId, onCloseForceOpen]);

  const intervalMin = settings?.stretch_interval_min ?? 60;
  const durationMin = settings?.stretch_duration_min ?? 3;
  const snoozeMin = settings?.stretch_snooze_min ?? 5;
  const checklist = settings?.stretch_checklist ?? [];
  const pausedCount = stretchState?.paused_task_ids.length ?? 0;

  let actualActiveSec = stretchState?.accumulated_active_sec ?? 0;
  if (
    stretchState?.status === 'tracking' &&
    stretchState.last_tick_at !== null
  ) {
    actualActiveSec += Math.max(
      0,
      Math.floor((nowMs - Date.parse(stretchState.last_tick_at)) / 1000),
    );
  }
  const actualElapsedMin = Math.max(0, Math.floor(actualActiveSec / 60));
  const isEarlyOpen = forceOpen && status !== 'prompting';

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
    <AnimatePresence>
      {isVisible && (
        <m.div
          key="stretch-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Nhắc nhở giãn cơ"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.16 } }}
          transition={{ duration: 0.22 }}
          className="fixed inset-0 z-[65] pt-[max(16px,env(safe-area-inset-top))] pb-[max(16px,env(safe-area-inset-bottom))] px-4 bg-black/55 backdrop-blur-xs grid place-items-center"
        >
          <m.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8, transition: { duration: 0.16, ease: CADENCE_EASE.exit } }}
            transition={{ duration: 0.26, ease: CADENCE_EASE.outExpo }}
            className="relative w-full max-w-[390px] max-h-full overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] cadence-glass-panel p-6 text-center shadow-2xl"
          >
            {viewState === 'prompting' && (
              <button
                type="button"
                aria-label="Đóng nhắc nhở giãn cơ"
                onClick={() =>
                  status === 'prompting' ? void handleSnooze() : onCloseForceOpen()
                }
                className="min-h-11 min-w-11 absolute top-2 right-2 rounded-xl grid place-items-center text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors"
              >
                <X size={18} />
              </button>
            )}

            <AnimatePresence mode="wait">
              {/* State 1: Prompting */}
              {viewState === 'prompting' && (
                <m.div
                  key="stretch-prompting"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: CADENCE_EASE.outExpo }}
                >
            <div className="w-11 h-11 rounded-2xl bg-[var(--primary)]/12 text-[var(--primary)] grid place-items-center mx-auto mb-3.5">
              <Activity size={22} />
            </div>
            <h2 className="text-xl font-bold tracking-tight mb-1.5">
              {isEarlyOpen ? 'Nghỉ giãn cơ ngay?' : 'Đã đến lúc đứng dậy!'}
            </h2>
            <p className="text-xs text-[var(--muted-text)] leading-relaxed mb-5">
              {isEarlyOpen
                ? `Bạn đã tập trung ${actualElapsedMin} phút — muốn đứng dậy giãn cơ ${durationMin} phút ngay bây giờ?`
                : `Bạn đã ngồi làm việc liên tục ${intervalMin} phút. Hãy đứng dậy vận động nhẹ trong ${durationMin} phút.`}
            </p>

            <div className="space-y-2.5">
              <Button
                variant="primary"
                className="w-full"
                onClick={() => void handleStartBreak()}
              >
                <Play size={15} fill="currentColor" />
                <span>Bắt đầu nghỉ giãn cơ ({durationMin} phút)</span>
              </Button>
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => void handleQuickDone()}
              >
                <Check size={15} />
                <span>Đã giãn cơ xong</span>
              </Button>
              {status === 'prompting' && (
                <Button
                  variant="ghost"
                  className="w-full text-[var(--muted-text)]"
                  onClick={() => void handleSnooze()}
                >
                  <span>Nhắc lại sau {snoozeMin} phút</span>
                </Button>
              )}
            </div>
                </m.div>
              )}

              {/* State 2: Resting */}
              {viewState === 'resting' && (
                <m.div
                  key="stretch-resting"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: CADENCE_EASE.outExpo }}
                >
                  <h2 className="text-sm font-semibold text-[var(--muted-text)]">
                    Đang nghỉ giãn cơ
                  </h2>

                  {/* Countdown ring + 8s Breathing Pacer Halo */}
                  <div className="relative w-40 h-40 mx-auto my-4 grid place-items-center">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-1 rounded-full border border-[var(--green)]/35 bg-[var(--green)]/[0.06] cadence-pacer"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-3 rounded-full border border-[var(--primary)]/20 cadence-pacer"
                      style={{ animationDelay: '1.2s' }}
                    />
                    <svg viewBox="0 0 144 144" className="relative z-10 w-36 h-36 -rotate-90">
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
                        stroke="var(--green)"
                        strokeWidth="4"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={ringOffset}
                        className="transition-[stroke-dashoffset] duration-300"
                      />
                    </svg>
                    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center">
                      <strong className="text-2xl font-semibold tabnums">
                        {formatMinutesSeconds(breakRemainingSec)}
                      </strong>
                      <span className="mt-1 text-[11px] text-[var(--muted-text)]">
                        Hít sâu · Thở chậm
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-[var(--muted-text)] mb-4">
                    Đã tạm dừng {pausedCount} việc đang chạy
                    {checklist.length > 0 && ` · ${checkedIds.size}/${checklist.length} động tác`}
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
                            className="w-full min-h-11 flex items-center gap-3 py-2 border-b border-[var(--border)] text-xs text-left transition-colors"
                          >
                            <span
                              className={cn(
                                'w-5 h-5 rounded-md border grid place-items-center shrink-0 transition-colors',
                                checked
                                  ? 'bg-[var(--green)] border-[var(--green)] text-[var(--green-ink)]'
                                  : 'border-[var(--faint)]',
                              )}
                            >
                              <AnimatedCheckIcon checked={checked} size={12} />
                            </span>
                            <span
                              className={cn(
                                'flex-1 transition-colors',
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
                    <p className="text-xs text-[var(--muted-text)] mb-4">
                      Vươn vai, xoay cổ nhẹ và nhìn xa để thư giãn mắt.
                    </p>
                  )}

                  <Button
                    variant="secondary"
                    className="w-full"
                    onClick={() => void handleResume()}
                  >
                    Kết thúc sớm &amp; quay lại làm việc
                  </Button>
                </m.div>
              )}

              {/* State 3: Ready to Resume */}
              {viewState === 'ready_to_resume' && (
                <m.div
                  key="stretch-ready"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: CADENCE_EASE.outExpo }}
                >
                  <div className="w-11 h-11 rounded-2xl bg-[var(--green)]/15 text-[var(--green)] grid place-items-center mx-auto mb-3.5">
                    <Check size={22} />
                  </div>
                  <h2 className="text-xl font-bold tracking-tight mb-1.5">
                    Sẵn sàng tiếp tục?
                  </h2>
                  <p className="text-xs text-[var(--muted-text)] leading-relaxed mb-5">
                    Bộ đếm ngồi liên tục đã được đặt lại về 0.
                  </p>

                  <div className="space-y-2.5">
                    <Button
                      variant="primary"
                      className="w-full"
                      onClick={() => void handleResume()}
                    >
                      <Play size={15} fill="currentColor" />
                      <span>
                        Quay lại làm việc (tiếp tục {pausedCount} việc)
                      </span>
                    </Button>
                    <Button
                      variant="secondary"
                      className="w-full"
                      onClick={() => void handleCloseWithoutResume()}
                    >
                      Đóng (giữ tạm dừng)
                    </Button>
                  </div>
                </m.div>
              )}
            </AnimatePresence>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
