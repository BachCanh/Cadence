import { useEffect, useState } from 'react';
import { sessionElapsedSec } from '@/utils/sessionElapsed';
import { Activity, Check, ChevronDown, ChevronUp, Focus, Pause, SkipForward } from 'lucide-react';
import { formatClock, formatMinutesSeconds, cn } from '@/lib/utils';
import type {
  PomoRuntimeState,
  StretchRuntimeState,
  Task,
  TimeSession,
  UserSettings,
} from '@/types/models';

export interface ActiveTimersBarProps {
  nowMs: number;
  activeSessions: TimeSession[];
  pomoBreakStates: PomoRuntimeState[];
  tasksById: Map<string, Task>;
  closedElapsedByTaskId: Map<string, number>;
  stretchState: StretchRuntimeState | undefined;
  settings: UserSettings | undefined;
  onPauseTask: (taskId: string) => void;
  onOpenFocus: (taskId: string) => void;
  onSkipPomodoroBreak: (taskId: string) => void;
  onCompletePomodoroBreak: (taskId: string) => void;
  onOpenStretchEarly: () => void;
}

export function ActiveTimersBar({
  nowMs,
  activeSessions,
  pomoBreakStates,
  tasksById,
  closedElapsedByTaskId,
  stretchState,
  settings,
  onPauseTask,
  onOpenFocus,
  onSkipPomodoroBreak,
  onCompletePomodoroBreak,
  onOpenStretchEarly,
}: ActiveTimersBarProps) {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (pomoBreakStates.length > 0) setExpanded(true);
  }, [pomoBreakStates.length]);
  const stretchIntervalMin = settings?.stretch_interval_min ?? 60;
  const stretchIntervalSec = stretchIntervalMin * 60;

  let liveActiveStretchSec = stretchState?.accumulated_active_sec ?? 0;
  if (
    stretchState?.status === 'tracking' &&
    stretchState.last_tick_at !== null &&
    activeSessions.length > 0
  ) {
    const delta = Math.max(
      0,
      Math.floor((nowMs - Date.parse(stretchState.last_tick_at)) / 1000),
    );
    liveActiveStretchSec += delta;
  }

  const stretchElapsedMin = Math.floor(liveActiveStretchSec / 60);
  const remainingStretchSec = stretchIntervalSec - liveActiveStretchSec;
  const isStretchNearOrDue =
    remainingStretchSec <= 300 ||
    stretchState?.status === 'prompting' ||
    stretchState?.status === 'resting' ||
    stretchState?.status === 'ready_to_resume';

  const hasAnyItem =
    activeSessions.length > 0 ||
    pomoBreakStates.length > 0 ||
    liveActiveStretchSec > 0 ||
    stretchState?.status === 'prompting' ||
    stretchState?.status === 'resting' ||
    stretchState?.status === 'ready_to_resume';
  const hideOnMobile =
    activeSessions.length === 0 &&
    pomoBreakStates.length === 0 &&
    liveActiveStretchSec === 0;

  if (!hasAnyItem) {
    return null;
  }

  return (
    <div className={cn('active-timers fixed z-30 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-5 left-3 right-3 lg:left-[calc(120px+50%)] lg:right-auto lg:-translate-x-1/2 lg:w-[min(860px,calc(100%-280px))]', hideOnMobile && 'hidden lg:block')}>
      <div className="active-timers-shell flex items-center gap-2.5 p-2 rounded-xl border border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md shadow-lg overflow-x-auto">
        <button type="button" className="timer-summary lg:hidden" aria-expanded={expanded} aria-controls="active-timer-list" onClick={() => setExpanded(value => !value)}>
          <Activity size={16} />
          <span>{activeSessions.length} đang chạy{pomoBreakStates.length > 0 ? ` · ${pomoBreakStates.length} đang nghỉ` : ''}</span>
          {expanded ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronUp size={16} aria-hidden="true" />}
        </button>
        <div id="active-timer-list" className={cn('timer-list flex items-center gap-2.5 flex-1 min-w-0 overflow-x-auto', expanded && 'timer-list-expanded')}>
          {activeSessions.map((session) => {
            const task = tasksById.get(session.task_id);
            const activeSec = sessionElapsedSec(session, nowMs);
            const totalElapsed =
              (closedElapsedByTaskId.get(session.task_id) ?? 0) + activeSec;
            const modeBadge =
              session.mode === 'pomodoro' && session.pomo_state
                ? `Pomo Work #${session.pomo_state.cycle}`
                : 'Stopwatch';

            return (
              <div
                key={session.id}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] shrink-0"
              >
                <span className="w-2 h-2 rounded-full bg-[var(--indigo)] animate-pulse shrink-0" />
                <span className="text-xs font-medium max-w-[110px] sm:max-w-[150px] truncate">
                  {task?.title ?? 'Task'}
                </span>
                <span className="hidden sm:inline-block text-[10px] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--muted-text)]">
                  {modeBadge}
                </span>
                <strong className="text-xs font-semibold text-[var(--indigo)] tabnums">
                  {formatClock(totalElapsed)}
                </strong>
                <button
                  type="button"
                  aria-label="Pause timer"
                  onClick={() => onPauseTask(session.task_id)}
                  className="w-6 h-6 rounded grid place-items-center border border-[var(--border)] bg-[var(--surface)] text-[var(--muted-text)] hover:text-[var(--text)]"
                >
                  <Pause size={12} />
                </button>
                <button
                  type="button"
                  aria-label="Open focus mode"
                  onClick={() => onOpenFocus(session.task_id)}
                  className="w-6 h-6 rounded grid place-items-center text-[var(--muted-text)] hover:text-[var(--indigo)]"
                >
                  <Focus size={13} />
                </button>
              </div>
            );
          })}

          {pomoBreakStates.map((pomo) => {
            const task = tasksById.get(pomo.task_id);
            const elapsedBreak = Math.max(
              0,
              Math.floor((nowMs - Date.parse(pomo.phase_started_at)) / 1000),
            );
            const remaining = Math.max(0, pomo.phase_target_sec - elapsedBreak);
            const label =
              pomo.phase === 'long_break' ? 'Long Break' : 'Short Break';

            return (
              <div
                key={`break-${pomo.task_id}`}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--green)]/10 border border-[var(--green)]/30 shrink-0"
              >
                <span className="text-[11px] font-medium text-[var(--green)] truncate max-w-[100px]">
                  {task?.title ?? 'Task'} · {label}
                </span>
                <strong className="text-xs font-semibold text-[var(--green)] tabnums">
                  {formatMinutesSeconds(remaining)}
                </strong>
                <button
                  type="button"
                  onClick={() => onSkipPomodoroBreak(pomo.task_id)}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border border-[var(--border)] bg-[var(--surface)] text-[var(--muted-text)] hover:text-[var(--text)]"
                >
                  <SkipForward size={11} />
                  Bỏ qua nghỉ
                </button>
                <button
                  type="button"
                  disabled={remaining > 0}
                  onClick={() => onCompletePomodoroBreak(pomo.task_id)}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-[var(--green)] text-white"
                >
                  <Check size={11} />
                  Hoàn tất nghỉ
                </button>
              </div>
            );
          })}
        </div>

        {/* Stretch Break Mini Pill */}
        <button
          type="button"
          onClick={onOpenStretchEarly}
          className={cn(
            'ml-auto h-8 px-2.5 rounded-lg border flex items-center gap-1.5 text-xs shrink-0 transition-colors',
            isStretchNearOrDue
              ? 'border-[var(--amber)] bg-[var(--amber)]/10 text-[var(--amber)]'
              : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--muted-text)] hover:text-[var(--text)]',
          )}
          title="Nhắc giãn cơ"
        >
          <Activity
            size={14}
            className={isStretchNearOrDue ? 'text-[var(--amber)]' : 'text-[var(--green)]'}
          />
          <span className="tabnums font-medium">
            {stretchElapsedMin}/{stretchIntervalMin}m
          </span>
        </button>
      </div>
    </div>
  );
}
