import { sessionElapsedSec } from '@/utils/sessionElapsed';
import { useLiveQuery } from '@/hooks/useForegroundLiveQuery';
import {
  Activity,
  Check,
  Pause,
  Play,
  SkipForward,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { db } from '@/db/dexie';
import { listSessionsByTask } from '@/db/repositories/sessionRepo';
import { toggleSubtask, updateTask } from '@/db/repositories/taskRepo';
import { pauseTimer, startTimer } from '@/engines/timerEngine';
import { cn, formatClock, formatMinutesSeconds } from '@/lib/utils';
import type { Tag, TimeSession, TimerMode } from '@/types/models';
import type { AudioRuntime } from '@/hooks/useAudioRuntime';
import { FocusAudioControls } from './FocusAudioControls';

export interface FocusModeOverlayProps {
  audio: AudioRuntime;
  focusWorking: boolean;
  taskId: string;
  userId: string;
  nowMs: number;
  tags: Tag[];
  onClose: () => void;
  onCompletePomodoroBreak: (taskId: string) => Promise<void>;
  onSkipPomodoroBreak: (taskId: string) => Promise<void>;
}

export function FocusModeOverlay({
  audio,
  focusWorking,
  taskId,
  userId,
  nowMs,
  tags,
  onClose,
  onCompletePomodoroBreak,
  onSkipPomodoroBreak,
}: FocusModeOverlayProps) {
  const [selectedMode, setSelectedMode] = useState<TimerMode>('stopwatch');
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const task = useLiveQuery(async () => {
    const t = await db.tasks.get(taskId);
    return t && t.user_id === userId && t.deleted_at === null ? t : undefined;
  }, [taskId, userId]);

  const sessions = useLiveQuery(
    async () =>
      (await listSessionsByTask(taskId, db)).filter((s) => s.user_id === userId),
    [taskId, userId],
    [] as TimeSession[],
  );

  const pomoRuntime = useLiveQuery(
    async () => {
      const state = await db.pomo_runtime_state.get(taskId);
      return state?.user_id === userId ? state : undefined;
    },
    [taskId, userId],
  );

  const activeSession = sessions.find((s) => s.ended_at === null);

  useEffect(() => {
    if (activeSession) {
      setSelectedMode(activeSession.mode);
    } else if (pomoRuntime) {
      setSelectedMode('pomodoro');
    }
  }, [activeSession, pomoRuntime]);

  useEffect(() => {
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  if (!task) {
    return null;
  }

  const isCompleted = task.status === 'completed';
  const closedSec = sessions
    .filter((s) => s.ended_at !== null)
    .reduce((sum, s) => sum + s.duration_sec, 0);
  const liveSec = activeSession ? sessionElapsedSec(activeSession, nowMs) : 0;
  const totalElapsedSec = closedSec + liveSec;

  const targetSec = task.target_duration_sec;
  const isOvertime =
    targetSec !== null && (task.is_overtime || totalElapsedSec > targetSec);
  const overtimeSec =
    targetSec !== null && totalElapsedSec > targetSec
      ? totalElapsedSec - targetSec
      : 0;

  const isBreakPhase =
    pomoRuntime &&
    (pomoRuntime.phase === 'short_break' || pomoRuntime.phase === 'long_break');

  const breakRemainingSec = isBreakPhase
    ? Math.max(
        0,
        pomoRuntime.phase_target_sec -
          Math.max(
            0,
            Math.floor((nowMs - Date.parse(pomoRuntime.phase_started_at)) / 1000),
          ),
      )
    : 0;

  const progressRatio = isBreakPhase
    ? pomoRuntime.phase_target_sec > 0
      ? 1 - breakRemainingSec / pomoRuntime.phase_target_sec
      : 1
    : targetSec && targetSec > 0
      ? Math.min(1, totalElapsedSec / targetSec)
      : activeSession?.pomo_state
        ? Math.min(1, liveSec / activeSession.pomo_state.work_target_sec)
        : 0;

  const ringCircumference = 2 * Math.PI * 118;
  const strokeDashoffset = ringCircumference * (1 - progressRatio);

  const taskTags = task.tag_ids
    .map((id) => tags.find((t) => t.id === id))
    .filter((t): t is Tag => t !== undefined);

  const handleTogglePlay = async () => {
    if (activeSession) {
      await pauseTimer({ taskId: task.id, now: new Date(), database: db });
    } else {
      await startTimer({
        taskId: task.id,
        mode: selectedMode,
        now: new Date(),
        database: db,
      });
    }
  };

  const handleStartOvertime = async () => {
    await updateTask(
      task.id,
      { status: 'in_progress', completed_at: null, is_overtime: true },
      db,
    );
    await startTimer({
      taskId: task.id,
      mode: selectedMode,
      now: new Date(),
      database: db,
    });
  };

  const handleCompleteTask = async () => {
    if (activeSession) {
      await pauseTimer({ taskId: task.id, now: new Date(), database: db });
    }
    await updateTask(
      task.id,
      { status: 'completed', completed_at: new Date().toISOString() },
      db,
    );
    onClose();
  };

  const handleSwitchMode = async (nextMode: TimerMode) => {
    setSelectedMode(nextMode);
    if (activeSession && activeSession.mode !== nextMode) {
      const now = new Date();
      await pauseTimer({ taskId: task.id, now, database: db });
      await startTimer({
        taskId: task.id,
        mode: nextMode,
        now,
        database: db,
      });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Chế độ tập trung"
      className="fixed inset-0 z-[65] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] bg-[var(--canvas)] flex flex-col overflow-y-auto"
    >
      {/* Header */}
      <header className="min-h-14 px-4 flex items-center justify-between border-b border-[var(--border)] shrink-0">
        <div className="flex items-center gap-2 font-bold text-sm">
          <div className="w-7 h-7 rounded-lg bg-[var(--primary)] text-[var(--primary-ink)] grid place-items-center">
            <Activity size={15} />
          </div>
          <span>Cadence</span>
        </div>

        <div className="flex items-center gap-2 text-xs font-medium text-[var(--muted-text)]">
          <span
            className={cn(
              'w-2 h-2 rounded-full',
              isBreakPhase
                ? 'bg-[var(--green)]'
                : activeSession
                  ? 'bg-[var(--primary)] animate-pulse'
                  : 'bg-[var(--faint)]',
            )}
          />
          <span>
            {isBreakPhase
              ? pomoRuntime.phase === 'long_break'
                ? 'Pomodoro · Nghỉ dài'
                : 'Pomodoro · Nghỉ ngắn'
              : 'Phiên tập trung'}
          </span>
        </div>

        <button
          ref={closeBtnRef}
          type="button"
          aria-label="Thoát chế độ tập trung"
          onClick={onClose}
          className="min-h-11 min-w-11 -mr-2 rounded-xl grid place-items-center text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]"
        >
          <X size={20} />
        </button>
      </header>

      {/* Center Stage */}
      <div className="flex-1 flex flex-col items-center justify-center px-4 py-6 max-w-lg mx-auto w-full text-center">
        {taskTags.length > 0 && (
          <div className="flex flex-wrap justify-center gap-1.5 mb-3">
            {taskTags.map((tag) => (
              <span
                key={tag.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--muted-text)]"
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: tag.color }}
                />
                {tag.name}
              </span>
            ))}
          </div>
        )}

        <h1 className="text-xl sm:text-2xl font-bold tracking-tight break-words max-w-full">
          {task.title}
        </h1>

        {/* Progress Ring */}
        <div className="relative w-60 h-60 sm:w-64 sm:h-64 my-6">
          <svg viewBox="0 0 260 260" className="w-full h-full -rotate-90">
            <circle
              cx="130"
              cy="130"
              r="118"
              fill="none"
              stroke="var(--border)"
              strokeWidth="4"
            />
            <circle
              cx="130"
              cy="130"
              r="118"
              fill="none"
              stroke={
                isBreakPhase
                  ? 'var(--green)'
                  : isOvertime
                    ? 'var(--amber)'
                    : 'var(--primary)'
              }
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={ringCircumference}
              strokeDashoffset={strokeDashoffset}
              className="transition-[stroke-dashoffset] duration-300"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <strong className="text-4xl sm:text-5xl font-semibold tracking-tight tabnums">
              {isBreakPhase
                ? formatMinutesSeconds(breakRemainingSec)
                : formatClock(totalElapsedSec)}
            </strong>
            <span className="mt-2 text-xs text-[var(--muted-text)] tabnums">
              {isBreakPhase
                ? `Nghỉ · Chu kỳ #${pomoRuntime.cycle}`
                : targetSec
                  ? `Mục tiêu ${formatClock(targetSec)}`
                  : 'Thời gian đã làm'}
            </span>
            {!isBreakPhase && isOvertime && overtimeSec > 0 && (
              <span className="mt-1 text-xs font-semibold text-[var(--amber)] tabnums">
                +{Math.ceil(overtimeSec / 60)}p làm thêm
              </span>
            )}
          </div>
        </div>

        {/* Mode Switcher */}
        {!isBreakPhase && (
          <div className="inline-flex p-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] mb-5">
            <button
              type="button"
              onClick={() => void handleSwitchMode('stopwatch')}
              className={cn(
                'min-h-10 lg:min-h-8 px-4 lg:px-3 rounded-lg text-xs transition-colors',
                selectedMode === 'stopwatch'
                  ? 'bg-[var(--surface-2)] text-[var(--text)] font-semibold'
                  : 'text-[var(--muted-text)]',
              )}
            >
              Bấm giờ
            </button>
            <button
              type="button"
              onClick={() => void handleSwitchMode('pomodoro')}
              className={cn(
                'min-h-10 lg:min-h-8 px-4 lg:px-3 rounded-lg text-xs transition-colors',
                selectedMode === 'pomodoro'
                  ? 'bg-[var(--surface-2)] text-[var(--text)] font-semibold'
                  : 'text-[var(--muted-text)]',
              )}
            >
              Pomodoro
              {activeSession?.pomo_state && (
                <span className="ml-1.5 text-[11px] text-[var(--primary)]">
                  #{activeSession.pomo_state.cycle}
                </span>
              )}
            </button>
          </div>
        )}

        {/* Controls */}
        <div className="flex flex-wrap items-center justify-center gap-3">
          {isBreakPhase ? (
            <>
              {breakRemainingSec === 0 && (
                <Button
                  variant="primary"
                  onClick={() => void onCompletePomodoroBreak(task.id)}
                >
                  <Check size={16} />
                  <span>Hoàn tất nghỉ</span>
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => void onSkipPomodoroBreak(task.id)}
              >
                <SkipForward size={16} />
                <span>Bỏ qua nghỉ</span>
              </Button>
            </>
          ) : isCompleted ? (
            <Button
              variant="primary"
              onClick={() => void handleStartOvertime()}
            >
              <Play size={16} fill="currentColor" />
              <span>Làm thêm (Overtime)</span>
            </Button>
          ) : (
            <>
              <Button
                variant="primary"
                className="min-w-[140px]"
                onClick={() => void handleTogglePlay()}
              >
                {activeSession ? (
                  <>
                    <Pause size={16} fill="currentColor" />
                    <span>Tạm dừng</span>
                  </>
                ) : (
                  <>
                    <Play size={16} fill="currentColor" />
                    <span>{totalElapsedSec > 0 ? 'Tiếp tục' : 'Bắt đầu'}</span>
                  </>
                )}
              </Button>
              <Button
                variant="outline"
                onClick={() => void handleCompleteTask()}
              >
                <Check size={16} />
                <span>Hoàn thành</span>
              </Button>
            </>
          )}
        </div>

        <FocusAudioControls audio={audio} working={focusWorking} />

        {/* Subtask Checklist */}
        {task.subtasks.length > 0 && (
          <div className="w-full max-w-xs mt-7 text-left">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--muted-text)] mb-2">
              <span>Việc nhỏ</span>
              <span className="tabnums">
                {task.subtasks.filter((s) => s.completed).length}/
                {task.subtasks.length}
              </span>
            </div>
            <div className="space-y-1">
              {task.subtasks.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => void toggleSubtask(task.id, sub.id, db)}
                  className="w-full min-h-11 flex items-center gap-3 py-1.5 px-2.5 rounded-xl hover:bg-[var(--surface)] text-xs text-left"
                >
                  <span
                    className={cn(
                      'w-5 h-5 rounded-md border grid place-items-center shrink-0',
                      sub.completed
                        ? 'bg-[var(--green)] border-[var(--green)] text-[var(--green-ink)]'
                        : 'border-[var(--faint)]',
                    )}
                  >
                    {sub.completed && <Check size={12} strokeWidth={2.5} />}
                  </span>
                  <span
                    className={cn(
                      'flex-1 truncate',
                      sub.completed && 'line-through text-[var(--faint)]',
                    )}
                  >
                    {sub.title}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="mt-6 min-h-11 px-4 rounded-xl inline-flex items-center gap-2 text-xs text-[var(--muted-text)] hover:text-[var(--text)]"
        >
          <span>Thoát chế độ tập trung</span>
          <kbd className="hidden lg:inline-flex px-1.5 py-0.5 rounded border border-[var(--border)] text-[11px]">
            Esc
          </kbd>
        </button>
      </div>
    </div>
  );
}
