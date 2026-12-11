import { memo, useEffect, useRef, useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlarmClock,
  CheckCheck,
  Clock3,
  Coffee,
  Focus,
  GripVertical,
  Pause,
  Play,
  Repeat,
  Timer,
} from 'lucide-react';
import { m } from 'motion/react';
import { AnimatedCheckIcon } from '@/components/ui/MotionPrimitives';
import { cn, formatClock } from '@/lib/utils';
import type { Tag, Task, TimerMode } from '@/types/models';
import { formatPreviousLogged } from '@/utils/format';

export interface TaskCardProps {
  task: Task;
  tagsById: Map<string, Tag>;
  elapsedSec: number;
  isRunning: boolean;
  isSelected?: boolean;
  preferredMode: TimerMode;
  onOpenDetail: (task: Task) => void;
  onToggleComplete: (task: Task) => void;
  onToggleTimer: (task: Task) => void;
  onToggleMode: (task: Task) => void;
  onOpenFocus: (task: Task) => void;
}

const PRIORITY_BORDER: Record<Task['priority'], string> = {
  high: 'border-[var(--rose)] border-2',
  medium: 'border-[var(--amber)] border-2',
  low: 'border-[var(--primary)] border-2',
  none: 'border-[var(--faint)] border-[1.5px]',
};

function TaskCardContent({
  task,
  tagsById,
  elapsedSec,
  isRunning,
  isSelected = false,
  preferredMode,
  onOpenDetail,
  onToggleComplete,
  onToggleTimer,
  onToggleMode,
  onOpenFocus,
}: TaskCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const isCompleted = task.status === 'completed';
  const prevCompletedRef = useRef(isCompleted);
  const [justCompleted, setJustCompleted] = useState(false);

  useEffect(() => {
    if (!prevCompletedRef.current && isCompleted) {
      setJustCompleted(true);
      const t = window.setTimeout(() => setJustCompleted(false), 360);
      prevCompletedRef.current = isCompleted;
      return () => window.clearTimeout(t);
    }
    prevCompletedRef.current = isCompleted;
  }, [isCompleted]);

  const targetSec = task.target_duration_sec;
  const isOvertime =
    targetSec !== null && (task.is_overtime || elapsedSec > targetSec);
  const overtimeSec =
    targetSec !== null && elapsedSec > targetSec ? elapsedSec - targetSec : 0;

  const progressRatio =
    targetSec !== null && targetSec > 0
      ? Math.min(1, elapsedSec / targetSec)
      : isCompleted
        ? 1
        : isRunning
          ? 0.35
          : 0;

  const subtasksTotal = task.subtasks.length;
  const subtasksDone = task.subtasks.filter((s) => s.completed).length;
  const prevLoggedLabel = formatPreviousLogged(task.previous_logged_sec);

  return (
    <article
      ref={setNodeRef}
      style={style}
      className={cn(
        'cadence-task-card group relative flex flex-col lg:flex-row lg:items-center gap-2 lg:gap-3 px-2 lg:px-3 py-3 border-b border-[var(--border)] transition-[background-color,border-color,opacity,box-shadow] duration-150 hover:bg-[var(--surface)]/75',
        isRunning &&
          'bg-[var(--primary)]/[0.045] dark:bg-[var(--primary)]/[0.07] hover:bg-[var(--primary)]/[0.07]',
        isCompleted && 'opacity-72',
        isSelected &&
          !isDragging &&
          'rounded-xl bg-[var(--surface)] border border-[var(--primary)]/45 shadow-[0_2px_10px_rgba(14,13,11,0.06)]',
        isDragging &&
          'z-20 bg-[var(--surface)] shadow-[0_10px_28px_rgba(14,13,11,0.18)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.5)] opacity-95 rounded-xl scale-[1.015]',
      )}
    >
      {/* Top/Left Group: Slim Drag Handle + 44px Checkbox + Title & Metadata */}
      <div className="flex items-start lg:items-center gap-1 lg:gap-2 flex-1 min-w-0">
        {/* Dedicated Drag Handle */}
        <button
          type="button"
          aria-label="Kéo để sắp xếp"
          {...attributes}
          {...listeners}
          className="touch-none cursor-grab active:cursor-grabbing w-[24px] min-h-[44px] lg:w-6 lg:min-h-7 grid place-items-center text-[var(--faint)] opacity-70 lg:opacity-35 lg:group-hover:opacity-85 shrink-0"
        >
          <GripVertical size={15} />
        </button>

        {/* Priority-colored circular checkbox with 44px hit-area */}
        <m.button
          type="button"
          whileTap={{ scale: 0.88 }}
          aria-label={isCompleted ? 'Đánh dấu chưa xong' : 'Hoàn thành việc'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleComplete(task);
          }}
          className="relative min-h-[44px] min-w-[44px] lg:min-h-7 lg:min-w-7 -ml-1 lg:ml-0 grid place-items-center shrink-0"
        >
          {justCompleted && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute w-[22px] h-[22px] lg:w-[18px] lg:h-[18px] rounded-full border-2 border-[var(--green)] cadence-check-halo"
            />
          )}
          <span
            className={cn(
              'w-[22px] h-[22px] lg:w-[18px] lg:h-[18px] rounded-full grid place-items-center transition-colors duration-150',
              isCompleted
                ? 'bg-[var(--green)] border border-[var(--green)] text-[var(--green-ink)]'
                : PRIORITY_BORDER[task.priority],
            )}
          >
            <AnimatedCheckIcon checked={isCompleted} size={13} />
          </span>
        </m.button>

        {/* Main clickable title + metadata */}
        <button
          type="button"
          onClick={() => onOpenDetail(task)}
          className="flex-1 min-w-0 py-1.5 text-left flex flex-col gap-1.5"
        >
          <div
            className={cn(
              'text-[15px] lg:text-[13px] font-medium leading-snug line-clamp-3 lg:line-clamp-none lg:truncate text-[var(--text)]',
              isCompleted && 'line-through text-[var(--muted-text)]',
            )}
          >
            {task.title}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs lg:text-[11px] text-[var(--muted-text)]">
            {preferredMode === 'pomodoro' && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[var(--primary)]/12 text-[var(--primary)] font-semibold text-[11px]">
                Pomo
              </span>
            )}

            {task.tag_ids.map((tid) => {
              const tag = tagsById.get(tid);
              if (!tag) return null;
              return (
                <span
                  key={tag.id}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-[var(--border)] bg-[var(--surface-2)]/60 text-[11px] text-[var(--text)]"
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: tag.color }}
                  />
                  {tag.name}
                </span>
              );
            })}

            {task.scheduled_time && (
              <span
                className={cn(
                  'inline-flex items-center gap-1',
                  task.is_deadline && 'text-[var(--rose)] font-semibold',
                )}
              >
                {task.is_deadline ? (
                  <AlarmClock size={12} />
                ) : (
                  <Clock3 size={12} />
                )}
                <span className="tabnums">{task.scheduled_time}</span>
              </span>
            )}

            {subtasksTotal > 0 && (
              <span className="inline-flex items-center gap-1 tabnums">
                <CheckCheck size={12} />
                <span>
                  {subtasksDone}/{subtasksTotal}
                </span>
              </span>
            )}

            {task.recurring_rule_id !== null && (
              <span
                className="inline-flex items-center gap-0.5"
                title="Việc lặp lại"
              >
                <Repeat size={12} />
              </span>
            )}

            {prevLoggedLabel && (
              <span className="text-[11px] text-[var(--muted-text)]">
                · {prevLoggedLabel}
              </span>
            )}
          </div>
        </button>
      </div>

      {/* Bottom/Right Group: Timer Readout + Streamlined Controls */}
      <div className="flex items-center justify-between lg:justify-end gap-2 pl-11 lg:pl-0 shrink-0">
        {/* Timer readout */}
        <div className="flex flex-row lg:flex-col items-baseline lg:items-end gap-1.5 lg:gap-0 min-w-[74px] lg:min-w-[84px] shrink-0">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 text-xs font-semibold tabnums',
              isRunning
                ? 'text-[var(--primary)]'
                : isCompleted
                  ? 'text-[var(--green)]'
                  : 'text-[var(--text)]',
            )}
          >
            {isRunning && (
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full bg-[var(--primary)] cadence-beat shrink-0"
              />
            )}
            {formatClock(elapsedSec)}
          </span>
          <span className="text-[11px] text-[var(--faint)] tabnums">
            {targetSec !== null
              ? `/ ${formatClock(targetSec)}`
              : preferredMode === 'pomodoro'
                ? 'Pomodoro'
                : 'Bấm giờ'}
          </span>
          {isOvertime && overtimeSec > 0 && (
            <span className="text-[11px] font-semibold text-[var(--amber)] tabnums">
              +{Math.ceil(overtimeSec / 60)}p OT
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 lg:gap-1.5">
          {/* Desktop quick mode toggle (Stopwatch / Pomodoro); on mobile available in Focus Mode */}
          <button
            type="button"
            aria-label="Chuyển chế độ Bấm giờ / Pomodoro"
            aria-pressed={preferredMode === 'pomodoro'}
            title={
              preferredMode === 'pomodoro'
                ? 'Chế độ Pomodoro'
                : 'Chế độ Bấm giờ'
            }
            onClick={(e) => {
              e.stopPropagation();
              onToggleMode(task);
            }}
            className={cn(
              'hidden lg:grid w-7 h-7 rounded-md place-items-center shrink-0 transition-colors',
              preferredMode === 'pomodoro'
                ? 'text-[var(--primary)] bg-[var(--primary)]/12'
                : 'text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]',
            )}
          >
            {preferredMode === 'pomodoro' ? (
              <Coffee size={14} />
            ) : (
              <Timer size={14} />
            )}
          </button>

          {/* Prominent Play/Pause button */}
          <button
            type="button"
            aria-label={isRunning ? 'Tạm dừng đồng hồ' : 'Bắt đầu đồng hồ'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleTimer(task);
            }}
            className={cn(
              'min-h-[44px] min-w-[44px] lg:min-h-8 lg:min-w-8 rounded-xl lg:rounded-lg border grid place-items-center shrink-0 transition-colors active:scale-[0.97]',
              isRunning
                ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-ink)]'
                : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--primary)]',
            )}
          >
            {isRunning ? (
              <Pause size={16} fill="currentColor" />
            ) : (
              <Play size={16} fill="currentColor" />
            )}
          </button>

          {/* Focus Mode button */}
          <button
            type="button"
            aria-label="Mở chế độ tập trung"
            onClick={(e) => {
              e.stopPropagation();
              onOpenFocus(task);
            }}
            className="min-h-[44px] min-w-[44px] lg:min-h-8 lg:min-w-8 rounded-xl lg:rounded-lg grid place-items-center text-[var(--muted-text)] hover:text-[var(--primary)] hover:bg-[var(--surface-2)] shrink-0"
          >
            <Focus size={17} />
          </button>
        </div>
      </div>

      {/* 2px GPU-accelerated bottom progress bar */}
      <div
        aria-hidden="true"
        className={cn(
          'absolute bottom-0 left-0 right-0 h-[2px] origin-left transition-transform duration-200',
          isCompleted
            ? 'bg-[var(--green)]'
            : isOvertime
              ? 'bg-[var(--amber)]'
              : 'bg-[var(--primary)]',
        )}
        style={{ transform: `scaleX(${progressRatio})` }}
      />
    </article>
  );
}

export const TaskCard = memo(TaskCardContent);
