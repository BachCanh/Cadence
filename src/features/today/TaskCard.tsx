import { memo } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlarmClock,
  Check,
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
  high: 'border-[var(--rose)]',
  medium: 'border-[var(--amber)]',
  low: 'border-[var(--indigo)]',
  none: 'border-[var(--faint)]',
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
  const targetSec = task.target_duration_sec;
  const isOvertime =
    targetSec !== null && (task.is_overtime || elapsedSec > targetSec);
  const overtimeSec =
    targetSec !== null && elapsedSec > targetSec ? elapsedSec - targetSec : 0;

  const progressPct =
    targetSec !== null && targetSec > 0
      ? Math.min(100, (elapsedSec / targetSec) * 100)
      : isCompleted
        ? 100
        : isRunning
          ? 35
          : 0;

  const subtasksTotal = task.subtasks.length;
  const subtasksDone = task.subtasks.filter((s) => s.completed).length;
  const prevLoggedLabel = formatPreviousLogged(task.previous_logged_sec);

  return (
    <article
      ref={setNodeRef}
      style={style}
      className={cn(
        'task-card group relative flex flex-col lg:flex-row lg:items-center gap-2 sm:gap-2.5 px-2 sm:px-2.5 py-3 border-b border-[var(--border)] transition-colors hover:bg-[var(--surface)]/60',
        isCompleted && 'opacity-75',
        isSelected && 'bg-[var(--surface)] ring-1 ring-inset ring-[var(--indigo)]/50',
        isDragging && 'z-20 bg-[var(--surface)] shadow-lg opacity-90',
      )}
    >
      {/* Top/Left Group: Drag Handle + Checkbox + Title & Metadata */}
      <div className="task-main flex items-start lg:items-center gap-2 lg:gap-2.5 flex-1 min-w-0">
        {/* Dedicated Drag Handle */}
        <button
          type="button"
          aria-label="Kéo để sắp xếp"
          {...attributes}
          {...listeners}
          className="drag-handle touch-none cursor-grab active:cursor-grabbing text-[var(--faint)] opacity-60 sm:opacity-30 sm:group-hover:opacity-80 p-0.5 mt-0.5 sm:mt-0 shrink-0"
        >
          <GripVertical size={14} />
        </button>

        {/* Priority-colored circular checkbox */}
        <button
          type="button"
          aria-label={isCompleted ? 'Đánh dấu chưa xong' : 'Hoàn thành task'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleComplete(task);
          }}
          className={cn(
            'task-check w-[18px] h-[18px] mt-0.5 sm:mt-0 rounded-full border grid place-items-center shrink-0 transition-colors',
            isCompleted
              ? 'bg-[var(--green)] border-[var(--green)] text-white'
              : PRIORITY_BORDER[task.priority],
          )}
        >
          {isCompleted && <Check size={12} />}
        </button>

        {/* Main clickable title + metadata */}
        <button
          type="button"
          onClick={() => onOpenDetail(task)}
          className="flex-1 min-w-0 text-left flex flex-col gap-1"
        >
          <div
            className={cn(
              'task-title text-[13px] font-medium leading-snug line-clamp-2 lg:line-clamp-none lg:truncate',
              isCompleted && 'line-through text-[var(--muted-text)]',
            )}
          >
            {task.title}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--faint)]">
            {task.tag_ids.map((tid) => {
              const tag = tagsById.get(tid);
              if (!tag) return null;
              return (
                <span
                  key={tag.id}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--border)] text-[10px] text-[var(--muted-text)]"
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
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
                  task.is_deadline && 'text-[var(--rose)] font-medium',
                )}
              >
                {task.is_deadline ? (
                  <AlarmClock size={11} />
                ) : (
                  <Clock3 size={11} />
                )}
                <span className="tabnums">{task.scheduled_time}</span>
              </span>
            )}

            {subtasksTotal > 0 && (
              <span className="inline-flex items-center gap-1 tabnums">
                <CheckCheck size={11} />
                <span>
                  {subtasksDone}/{subtasksTotal}
                </span>
              </span>
            )}

            {task.recurring_rule_id !== null && (
              <span
                className="inline-flex items-center gap-0.5"
                title="Task lặp lại"
              >
                <Repeat size={11} />
              </span>
            )}

            {prevLoggedLabel && (
              <span className="text-[10px] text-[var(--muted-text)]">
                · {prevLoggedLabel}
              </span>
            )}
          </div>
        </button>
      </div>

      {/* Bottom/Right Group: Timer Readout + Controls */}
      <div className="task-actions flex items-center justify-between lg:justify-end gap-2 pl-7 lg:pl-0 shrink-0">
        {/* Timer readout */}
        <div className="flex flex-row sm:flex-col items-baseline sm:items-end gap-1.5 sm:gap-0 min-w-[68px] sm:min-w-[82px] shrink-0">
          <span
            className={cn(
              'text-xs font-semibold tabnums',
              isRunning
                ? 'text-[var(--indigo)]'
                : isCompleted
                  ? 'text-[var(--green)]'
                  : 'text-[var(--text)]',
            )}
          >
            {formatClock(elapsedSec)}
          </span>
          <span className="text-[10px] text-[var(--faint)] tabnums">
            {targetSec !== null ? `/ ${formatClock(targetSec)}` : preferredMode}
          </span>
          {isOvertime && overtimeSec > 0 && (
            <span className="text-[10px] font-medium text-[var(--amber)] tabnums">
              +{Math.ceil(overtimeSec / 60)}m OT
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Mode toggle (Stopwatch / Pomodoro) */}
          <button
            type="button"
            aria-label="Chuyển chế độ Stopwatch / Pomodoro"
            aria-pressed={preferredMode === 'pomodoro'}
            title={
              preferredMode === 'pomodoro' ? 'Pomodoro mode' : 'Stopwatch mode'
            }
            onClick={(e) => {
              e.stopPropagation();
              onToggleMode(task);
            }}
            className={cn(
              'w-8 h-8 sm:w-7 sm:h-7 rounded-md grid place-items-center shrink-0 transition-colors',
              preferredMode === 'pomodoro'
                ? 'text-[var(--indigo)] bg-[var(--indigo)]/10'
                : 'text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]',
            )}
          >
            {preferredMode === 'pomodoro' ? (
              <Coffee size={14} />
            ) : (
              <Timer size={14} />
            )}
          </button>

          {/* Play/Pause button (always visible on Desktop & Mobile) */}
          <button
            type="button"
            aria-label={isRunning ? 'Pause timer' : 'Start timer'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleTimer(task);
            }}
            className={cn(
              'w-8 h-8 sm:w-7 sm:h-7 rounded-md border grid place-items-center shrink-0 transition-colors',
              isRunning
                ? 'border-[var(--indigo)]/40 bg-[var(--indigo)]/15 text-[var(--indigo)]'
                : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--indigo)]/50',
            )}
          >
            {isRunning ? (
              <Pause size={13} fill="currentColor" />
            ) : (
              <Play size={13} fill="currentColor" />
            )}
          </button>

          {/* Focus Mode button */}
          <button
            type="button"
            aria-label="Mở Focus Mode"
            onClick={(e) => {
              e.stopPropagation();
              onOpenFocus(task);
            }}
            className="w-8 h-8 sm:w-7 sm:h-7 rounded-md grid place-items-center text-[var(--faint)] hover:text-[var(--indigo)] hover:bg-[var(--surface-2)] shrink-0"
          >
            <Focus size={14} />
          </button>
        </div>
      </div>

      {/* 2px bottom progress bar */}
      <div
        className={cn(
          'absolute bottom-0 left-0 h-[2px] transition-all duration-300',
          isCompleted
            ? 'bg-[var(--green)]'
            : isOvertime
              ? 'bg-[var(--amber)]'
              : 'bg-[var(--indigo)]',
        )}
        style={{ width: `${progressPct}%` }}
      />
    </article>
  );
}

export const TaskCard = memo(TaskCardContent);
