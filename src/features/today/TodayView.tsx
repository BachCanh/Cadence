import { sessionElapsedSec } from '@/utils/sessionElapsed';
import {
  DndContext,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { format, parseISO } from 'date-fns';
import { Search, X } from 'lucide-react';
import { useCallback, useMemo, useState, type RefObject } from 'react';
import { db } from '@/db/dexie';
import { updateTask, updateTaskSortOrder } from '@/db/repositories/taskRepo';
import { pauseTimer, startTimer } from '@/engines/timerEngine';
import { cn, formatDurationShort } from '@/lib/utils';
import type {
  Priority,
  Tag,
  Task,
  TimeSession,
  TimerMode,
  VoiceLang,
} from '@/types/models';
import { getMidSortOrder } from '@/utils/format';
import { CarryOverBanner } from './CarryOverBanner';
import { SmartQuickAdd } from './SmartQuickAdd';
import { TaskCard } from './TaskCard';

export type StatusFilter = 'All' | 'Active' | 'Done';

export interface TodayViewProps {
  userId: string;
  logicalDate: string;
  nowMs: number;
  tasks: Task[];
  tags: Tag[];
  activeSessions: TimeSession[];
  closedElapsedByTaskId: Map<string, number>;
  selectedTagFilter: string | null;
  onSelectTagFilter: (tagId: string | null) => void;
  voiceLang: VoiceLang;
  isOnline: boolean;
  quickAddInputRef?: RefObject<HTMLInputElement | null>;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  focusedTaskId?: string | null;
  onOpenDetail: (taskId: string) => void;
  onOpenFocus: (taskId: string) => void;
  onNotify: (message: string) => void;
}

export function TodayView({
  userId,
  logicalDate,
  nowMs,
  tasks,
  tags,
  activeSessions,
  closedElapsedByTaskId,
  selectedTagFilter,
  onSelectTagFilter,
  voiceLang,
  isOnline,
  quickAddInputRef,
  searchInputRef,
  focusedTaskId = null,
  onOpenDetail,
  onOpenFocus,
  onNotify,
}: TodayViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [priorityFilter, setPriorityFilter] = useState<Priority | 'all'>('all');
  const [taskModes, setTaskModes] = useState<Record<string, TimerMode>>({});

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 5 },
    }),
  );

  const tagsById = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);
  const activeSessionByTaskId = useMemo(
    () => new Map(activeSessions.map((s) => [s.task_id, s])),
    [activeSessions],
  );

  const dayTasks = useMemo(
    () => tasks.filter((t) => t.status !== 'carried_over'),
    [tasks],
  );

  const getElapsedForTask = (taskId: string): number => {
    const closed = closedElapsedByTaskId.get(taskId) ?? 0;
    const active = activeSessionByTaskId.get(taskId);
    if (!active) return closed;
    const live = sessionElapsedSec(active, nowMs);
    return closed + live;
  };

  const completedCount = dayTasks.filter((t) => t.status === 'completed').length;
  const totalCount = dayTasks.length;

  const totalTargetSec = dayTasks.reduce(
    (sum, t) => sum + (t.target_duration_sec ?? 0),
    0,
  );
  const totalActualSec = dayTasks.reduce(
    (sum, t) => sum + getElapsedForTask(t.id),
    0,
  );

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dayTasks.filter((task) => {
      if (q && !task.title.toLowerCase().includes(q)) return false;
      if (selectedTagFilter && !task.tag_ids.includes(selectedTagFilter)) {
        return false;
      }
      if (priorityFilter !== 'all' && task.priority !== priorityFilter) {
        return false;
      }
      if (statusFilter === 'Active' && task.status === 'completed') {
        return false;
      }
      if (statusFilter === 'Done' && task.status !== 'completed') {
        return false;
      }
      return true;
    });
  }, [dayTasks, searchQuery, selectedTagFilter, priorityFilter, statusFilter]);

  const parsedDate = parseISO(logicalDate);
  const eyebrowDate = format(parsedDate, 'EEEE, MMMM d').toUpperCase();

  const handleToggleComplete = useCallback(async (task: Task) => {
    const isDone = task.status === 'completed';
    if (!isDone) {
      if (activeSessionByTaskId.has(task.id)) {
        await pauseTimer({ taskId: task.id, now: new Date(), database: db });
      }
      await updateTask(
        task.id,
        { status: 'completed', completed_at: new Date().toISOString() },
        db,
      );
    } else {
      await updateTask(task.id, { status: 'todo', completed_at: null }, db);
    }
 }, [activeSessionByTaskId]);

  const handleToggleTimer = useCallback(async (task: Task) => {
    if (activeSessionByTaskId.has(task.id)) {
      await pauseTimer({ taskId: task.id, now: new Date(), database: db });
    } else {
      const mode = taskModes[task.id] ?? 'stopwatch';
      await startTimer({ taskId: task.id, mode, now: new Date(), database: db });
    }
 }, [activeSessionByTaskId, taskModes]);

  const handleToggleMode = useCallback((task: Task) => {
    const taskId = task.id;
    setTaskModes((prev) => {
      const current = prev[taskId] ?? 'stopwatch';
      return {
        ...prev,
        [taskId]: current === 'stopwatch' ? 'pomodoro' : 'stopwatch',
      };
    });
 }, []);

  const openDetail = useCallback((task: Task) => onOpenDetail(task.id), [onOpenDetail]);
  const openFocus = useCallback((task: Task) => onOpenFocus(task.id), [onOpenFocus]);
  const sortableTaskIds = useMemo(() => filteredTasks.map(task => task.id), [filteredTasks]);

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = filteredTasks.findIndex((t) => t.id === active.id);
    const newIndex = filteredTasks.findIndex((t) => t.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;

    const reordered = [...filteredTasks];
    const [moved] = reordered.splice(oldIndex, 1);
    reordered.splice(newIndex, 0, moved);

    const prevSortOrder =
      newIndex > 0 ? reordered[newIndex - 1].sort_order : null;
    const nextSortOrder =
      newIndex < reordered.length - 1
        ? reordered[newIndex + 1].sort_order
        : null;

    const nextOrder = getMidSortOrder(prevSortOrder, nextSortOrder);
    await updateTaskSortOrder(moved.id, nextOrder, db);
  };

  return (
    <div className="today-view">
      {/* Page Heading */}
      <div className="today-heading flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <div className="hidden lg:block text-[10px] font-bold tracking-widest text-[var(--faint)]">
            YOUR DAY · {eyebrowDate}
          </div>
          <h1 className="text-3xl font-bold tracking-tight mt-1.5 mb-2">
            Today<span className="text-[var(--indigo)]">.</span>
          </h1>
          <p className="text-xs text-[var(--muted-text)] flex items-center gap-2 tabnums">
            <span>
              {completedCount}/{totalCount} xong
            </span>
            <span>·</span>
            <span>
              <strong className="text-[var(--indigo)] font-semibold">
                {formatDurationShort(totalActualSec)}
              </strong>{' '}
              {totalTargetSec > 0 && (
                <span className="text-[var(--faint)]">
                  / {formatDurationShort(totalTargetSec)}
                </span>
              )}
            </span>
          </p>
        </div>

        {/* Search + Priority filter */}
        <div className="today-search flex items-center gap-2 w-full sm:w-auto">
          <div className="h-9 sm:h-8 flex-1 sm:flex-none flex items-center gap-1.5 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs focus-within:border-[var(--indigo)]/60 transition-colors">
            <Search size={13} className="text-[var(--faint)] shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm task..."
              className="w-full sm:w-36 bg-transparent border-0 outline-none text-xs text-[var(--text)] placeholder:text-[var(--faint)]"
            />
            <span aria-hidden="true" className="hidden lg:inline text-[var(--faint)]">(/)</span>
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchQuery('')}
                className="text-[var(--faint)] hover:text-[var(--text)]"
              >
                <X size={12} />
              </button>
            )}
          </div>

          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) =>
              setPriorityFilter(e.target.value as Priority | 'all')
            }
            className="h-9 sm:h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--muted-text)] outline-none shrink-0"
          >
            <option value="all">All Priority</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
            <option value="none">None</option>
          </select>
        </div>
      </div>

      {/* Carry-over Banner */}
      <CarryOverBanner
        userId={userId}
        logicalDate={logicalDate}
        onMoved={(count) => onNotify(`Đã chuyển ${count} task sang hôm nay`)}
      />

      {/* Smart Quick Add */}
      <SmartQuickAdd
        userId={userId}
        logicalDate={logicalDate}
        tags={tags}
        voiceLang={voiceLang}
        isOnline={isOnline}
        inputRef={quickAddInputRef}
        onTaskCreated={() => onNotify('Đã thêm task vào Today')}
      />

      {/* Toolbar */}
      <div className="today-toolbar flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold tracking-wider text-[var(--muted-text)] uppercase">
            Tasks
          </span>
          <span className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[10px] font-medium tabnums">
            {filteredTasks.length}
          </span>
          {selectedTagFilter && tagsById.has(selectedTagFilter) && (
            <button
              type="button"
              onClick={() => onSelectTagFilter(null)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[10px] text-[var(--text)]"
            >
              <span>#{tagsById.get(selectedTagFilter)?.name}</span>
              <X size={10} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1">
          {(['All', 'Active', 'Done'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={cn(
                'px-2.5 py-1 rounded-md text-xs transition-colors',
                statusFilter === tab
                  ? 'bg-[var(--surface-2)] text-[var(--text)] font-medium'
                  : 'text-[var(--faint)] hover:text-[var(--text)]',
              )}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {/* Sortable Task List */}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={(e) => void handleDragEnd(e)}
      >
        <SortableContext
          items={sortableTaskIds}
          strategy={verticalListSortingStrategy}
        >
          <div className="border-t border-[var(--border)]">
            {filteredTasks.map((task) => {
              const active = activeSessionByTaskId.get(task.id);
              const mode: TimerMode =
                active?.mode ?? taskModes[task.id] ?? 'stopwatch';

              return (
                <TaskCard
                  key={task.id}
                  task={task}
                  tagsById={tagsById}
                  elapsedSec={getElapsedForTask(task.id)}
                  isRunning={Boolean(active)}
                  isSelected={focusedTaskId === task.id}
                  preferredMode={mode}
                  onOpenDetail={openDetail}
                  onToggleComplete={handleToggleComplete}
                  onToggleTimer={handleToggleTimer}
                  onToggleMode={handleToggleMode}
                  onOpenFocus={openFocus}
                />
              );
            })}

            {filteredTasks.length === 0 && (
              <div className="py-12 text-center text-xs text-[var(--muted-text)]">
                Không có task nào phù hợp. Hãy thêm task mới ở trên.
              </div>
            )}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
}
