import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { sessionElapsedSec } from '@/utils/sessionElapsed';
import {
  Activity,
  Check,
  ChevronDown,
  ChevronUp,
  Focus,
  Pause,
  SkipForward,
} from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { LiquidGlassSurface } from '@/components/ui/LiquidGlassSurface';
import { CADENCE_EASE } from '@/components/ui/MotionPrimitives';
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
  const barRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (pomoBreakStates.length > 0) setExpanded(true);
    else if (activeSessions.length < 2) setExpanded(false);
  }, [pomoBreakStates.length, activeSessions.length]);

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

  useLayoutEffect(() => {
    const root = document.documentElement;
    const measure = () => {
      const bar = barRef.current;
      if (!bar || hideOnMobile || window.innerWidth >= 1024) {
        root.style.removeProperty('--mobile-fab-bottom');
        if (listRef.current) listRef.current.style.maxHeight = '';
        return;
      }
      let top = bar.getBoundingClientRect().top;
      if (listRef.current) {
        const fab = document.getElementById('mobile-quick-add');
        const header = document.querySelector('header');
        const safeTop = header ? parseFloat(getComputedStyle(header).paddingTop) || 0 : 0;
        const fabHeight = fab?.getBoundingClientRect().height ?? 48;
        listRef.current.style.maxHeight = `${Math.max(44, Math.min(window.innerHeight / 2, 340, top - fabHeight - safeTop - 24))}px`;
        if (expanded) top = Math.min(top, listRef.current.getBoundingClientRect().top);
      }
      root.style.setProperty('--mobile-fab-bottom', `${Math.max(0, window.innerHeight - top) + 8}px`);
    };
    const observer = new ResizeObserver(measure);
    if (barRef.current) observer.observe(barRef.current);
    if (listRef.current) observer.observe(listRef.current);
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
      root.style.removeProperty('--mobile-fab-bottom');
      if (listRef.current) listRef.current.style.maxHeight = '';
    };
  }, [expanded, hasAnyItem, hideOnMobile]);

  const primarySession = activeSessions[0];
  const primaryTask = primarySession ? tasksById.get(primarySession.task_id) : undefined;
  const primaryTotalElapsed = primarySession
    ? (closedElapsedByTaskId.get(primarySession.task_id) ?? 0) +
      sessionElapsedSec(primarySession, nowMs)
    : 0;
  const primaryBreak = !primarySession ? pomoBreakStates[0] : undefined;
  const primaryBreakTask = primaryBreak ? tasksById.get(primaryBreak.task_id) : undefined;
  const primaryBreakRemaining = primaryBreak
    ? Math.max(
        0,
        primaryBreak.phase_target_sec -
          Math.max(0, Math.floor((nowMs - Date.parse(primaryBreak.phase_started_at)) / 1000)),
      )
    : 0;
  const totalRunningCount = activeSessions.length + pomoBreakStates.length;

  const stretchRatio = stretchIntervalSec > 0 ? Math.min(1, liveActiveStretchSec / stretchIntervalSec) : 0;
  const stretchRingCirc = 2 * Math.PI * 5.5;

  return (
    <AnimatePresence>
      {hasAnyItem && (
        <m.div
          key="active-timers-dock"
          ref={barRef}
          data-testid="active-timers-bar"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12, transition: { duration: 0.16, ease: CADENCE_EASE.exit } }}
          transition={{ duration: 0.24, ease: CADENCE_EASE.outExpo }}
          className={cn(
            'fixed z-30 bottom-[calc(5.1rem+env(safe-area-inset-bottom))] lg:bottom-5 left-3 right-3 lg:left-[calc(120px+50%)] lg:right-auto lg:-translate-x-1/2 lg:w-[min(860px,calc(100%-280px))]',
            hideOnMobile && 'hidden lg:block',
          )}
        >
          <LiquidGlassSurface variant="dock" refractionScale={15} bevelWidth={15}>
          <div className="relative w-full flex flex-wrap lg:flex-nowrap items-center gap-1.5 lg:gap-2.5 p-1.5 lg:p-2">
        {/* Mobile Collapsed Summary Bar */}
        <div className="lg:hidden flex flex-wrap items-center gap-1 flex-1 min-w-[min(100%,14rem)]">
          {primarySession ? (
            <>
              <button
                type="button"
                onClick={() => onOpenFocus(primarySession.task_id)}
                className="min-h-11 flex-1 min-w-[min(100%,7rem)] flex items-center gap-2 px-2.5 rounded-xl text-left hover:bg-[var(--surface-2)] transition-colors"
              >
                <span className="w-2 h-2 rounded-full bg-[var(--primary)] animate-pulse shrink-0" />
                <span className="text-xs font-medium truncate text-[var(--text)]">
                  {primaryTask?.title ?? 'Đang chạy'}
                </span>
                <span className="ml-auto text-xs font-semibold text-[var(--primary)] tabnums shrink-0">
                  {formatClock(primaryTotalElapsed)}
                </span>
              </button>
              <button
                type="button"
                aria-label="Tạm dừng đồng hồ"
                onClick={() => onPauseTask(primarySession.task_id)}
                className="min-h-11 min-w-11 rounded-xl grid place-items-center bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] shrink-0 active:scale-[0.97]"
              >
                <Pause size={16} />
              </button>
            </>
          ) : primaryBreak ? (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls="active-timer-list"
              onClick={() => setExpanded((v) => !v)}
              className="min-h-11 flex-1 min-w-[min(100%,7rem)] flex items-center gap-2 px-2.5 rounded-xl text-left"
            >
              <span className="w-2 h-2 rounded-full bg-[var(--green)] shrink-0" />
              <span className="text-xs font-medium truncate text-[var(--green)]">
                {primaryBreakTask?.title ?? 'Nghỉ Pomodoro'}
              </span>
              <span className="ml-auto text-xs font-semibold text-[var(--green)] tabnums shrink-0">
                {formatMinutesSeconds(primaryBreakRemaining)}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenStretchEarly}
              className="min-h-11 flex-1 min-w-0 flex items-center gap-2 px-2.5 rounded-xl text-left text-xs text-[var(--muted-text)]"
            >
              <Activity size={15} className="text-[var(--green)] shrink-0" />
              <span className="truncate">Thời gian ngồi liên tục</span>
            </button>
          )}

          {totalRunningCount > 1 || pomoBreakStates.length > 0 ? (
            <button
              type="button"
              aria-label={expanded ? 'Thu gọn danh sách đồng hồ' : 'Mở danh sách đồng hồ'}
              aria-expanded={expanded}
              aria-controls="active-timer-list"
              onClick={() => setExpanded((v) => !v)}
              className="min-h-11 min-w-11 px-2 rounded-xl flex items-center justify-center gap-1 border border-[var(--border)] bg-[var(--surface-2)] text-xs font-semibold text-[var(--text)] shrink-0"
            >
              {totalRunningCount > 1 && <span className="tabnums">+{totalRunningCount - 1}</span>}
              {expanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
            </button>
          ) : null}
        </div>

        {/* Desktop inline list + Mobile expanded popover */}
        <div
          ref={listRef}
          id="active-timer-list"
          className={cn(
            'lg:flex items-center gap-2.5 flex-1 min-w-0 overflow-x-auto',
            expanded
              ? 'flex flex-col items-stretch absolute bottom-[calc(100%+8px)] left-0 right-0 max-h-[min(50dvh,340px)] overflow-y-auto p-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[0_12px_32px_rgba(14,13,11,0.2)] dark:shadow-[0_14px_36px_rgba(0,0,0,0.55)] lg:static lg:flex-row lg:p-0 lg:border-0 lg:shadow-none lg:max-h-none'
              : 'hidden',
          )}
        >
          {activeSessions.map((session) => {
            const task = tasksById.get(session.task_id);
            const activeSec = sessionElapsedSec(session, nowMs);
            const totalElapsed =
              (closedElapsedByTaskId.get(session.task_id) ?? 0) + activeSec;
            const modeBadge =
              session.mode === 'pomodoro' && session.pomo_state
                ? `Pomodoro #${session.pomo_state.cycle}`
                : 'Bấm giờ';

            return (
              <div
                key={session.id}
                className="flex flex-wrap lg:flex-nowrap items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] shrink-0"
              >
                <span className="w-2 h-2 rounded-full bg-[var(--primary)] animate-pulse shrink-0" />
                <span className="text-xs font-medium flex-1 min-w-[6rem] lg:min-w-0 lg:flex-initial lg:max-w-[150px] truncate">
                  {task?.title ?? 'Việc đang làm'}
                </span>
                <span className="hidden sm:inline-block text-[11px] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--muted-text)] shrink-0">
                  {modeBadge}
                </span>
                <strong className="text-xs font-semibold text-[var(--primary)] tabnums shrink-0">
                  {formatClock(totalElapsed)}
                </strong>
                <button
                  type="button"
                  aria-label="Tạm dừng đồng hồ"
                  onClick={() => onPauseTask(session.task_id)}
                  className="min-h-11 min-w-11 lg:min-h-7 lg:min-w-7 rounded-lg grid place-items-center border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--primary)] shrink-0"
                >
                  <Pause size={14} />
                </button>
                <button
                  type="button"
                  aria-label="Mở chế độ tập trung"
                  onClick={() => onOpenFocus(session.task_id)}
                  className="min-h-11 min-w-11 lg:min-h-7 lg:min-w-7 rounded-lg grid place-items-center text-[var(--muted-text)] hover:text-[var(--primary)] shrink-0"
                >
                  <Focus size={15} />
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
              pomo.phase === 'long_break' ? 'Nghỉ dài' : 'Nghỉ ngắn';

            return (
              <div
                key={`break-${pomo.task_id}`}
                className="flex flex-wrap lg:flex-nowrap items-center gap-2 px-3 py-2 lg:py-1.5 rounded-xl bg-[var(--green)]/10 border border-[var(--green)]/30 shrink-0"
              >
                <span className="text-xs font-medium text-[var(--green)] truncate flex-1 min-w-[120px] lg:max-w-[140px]">
                  {task?.title ?? 'Pomodoro'} · {label}
                </span>
                <strong className="text-xs font-semibold text-[var(--green)] tabnums">
                  {formatMinutesSeconds(remaining)}
                </strong>
                <button
                  type="button"
                  onClick={() => onSkipPomodoroBreak(pomo.task_id)}
                  className="inline-flex items-center gap-1.5 min-h-10 lg:min-h-7 px-3 lg:px-2 rounded-lg text-xs border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--primary)]"
                >
                  <SkipForward size={13} />
                  <span>Bỏ qua nghỉ</span>
                </button>
                {remaining === 0 && (
                  <button
                    type="button"
                    onClick={() => onCompletePomodoroBreak(pomo.task_id)}
                    className="inline-flex items-center gap-1.5 min-h-10 lg:min-h-7 px-3 lg:px-2.5 rounded-lg text-xs font-semibold bg-[var(--green)] text-[var(--green-ink)]"
                  >
                    <Check size={13} />
                    <span>Hoàn tất nghỉ</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Stretch Break Mini Pill with integrated progress ring */}
        <button
          type="button"
          onClick={onOpenStretchEarly}
          className={cn(
            'lg:ml-auto min-h-11 lg:min-h-8 px-2.5 rounded-xl border flex items-center gap-1.5 text-xs shrink-0 transition-colors active:scale-[0.97]',
            isStretchNearOrDue
              ? 'border-[var(--amber)] bg-[var(--amber)]/12 text-[var(--amber)]'
              : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--muted-text)] hover:text-[var(--text)]',
          )}
          title="Nhắc đứng dậy giãn cơ"
        >
          <svg width="15" height="15" viewBox="0 0 16 16" className="-rotate-90 shrink-0" aria-hidden="true">
            <circle cx="8" cy="8" r="5.5" fill="none" stroke="var(--border)" strokeWidth="2" />
            <circle
              cx="8"
              cy="8"
              r="5.5"
              fill="none"
              stroke={isStretchNearOrDue ? 'var(--amber)' : 'var(--green)'}
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray={stretchRingCirc}
              strokeDashoffset={stretchRingCirc * (1 - stretchRatio)}
              className="transition-[stroke-dashoffset,stroke] duration-300"
            />
          </svg>
          <span className="tabnums font-medium">
            {stretchElapsedMin}/{stretchIntervalMin}p
          </span>
        </button>
      </div>
          </LiquidGlassSurface>
        </m.div>
      )}
    </AnimatePresence>
  );
}
