import { sessionElapsedSec } from '@/utils/sessionElapsed';
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { format, parseISO } from 'date-fns';
import { vi } from 'date-fns/locale';
import { CheckCircle2, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { useCallback, useMemo, useState, type RefObject } from 'react';
import { CADENCE_SPRING } from '@/components/ui/MotionPrimitives';
import { db } from '@/db/dexie';
import { updateTask, updateTaskSortOrder } from '@/db/repositories/taskRepo';
import { pauseTimer, startTimer } from '@/engines/timerEngine';
import type { ToastAction } from '@/hooks/useRuntimeTicker';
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

const STATUS_LABELS: Record<StatusFilter, string> = {
  All: 'Tất cả',
  Active: 'Chưa xong',
  Done: 'Đã xong',
};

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
  onNotify: (message: string, action?: ToastAction) => void;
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
  const [showMobileFilter, setShowMobileFilter] = useState(false);
  const [quickAddSheetOpen, setQuickAddSheetOpen] = useState(false);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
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
  const completionPct = totalCount > 0 ? completedCount / totalCount : 0;
  const allDoneToday = totalCount > 0 && completedCount === totalCount;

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
  const dateSubtitle = format(parsedDate, 'EEEE, d MMMM', { locale: vi });

  const handleToggleComplete = useCallback(
    async (task: Task) => {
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
    },
    [activeSessionByTaskId],
  );

  const handleToggleTimer = useCallback(
    async (task: Task) => {
      if (activeSessionByTaskId.has(task.id)) {
        await pauseTimer({ taskId: task.id, now: new Date(), database: db });
      } else {
        const mode = taskModes[task.id] ?? 'stopwatch';
        await startTimer({ taskId: task.id, mode, now: new Date(), database: db });
      }
    },
    [activeSessionByTaskId, taskModes],
  );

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

  const openDetail = useCallback(
    (task: Task) => onOpenDetail(task.id),
    [onOpenDetail],
  );
  const openFocus = useCallback(
    (task: Task) => onOpenFocus(task.id),
    [onOpenFocus],
  );
  const sortableTaskIds = useMemo(
    () => filteredTasks.map((task) => task.id),
    [filteredTasks],
  );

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

  const hasActiveFilter =
    searchQuery.trim().length > 0 || priorityFilter !== 'all';
  const filterBarOpen = showMobileFilter || hasActiveFilter;

  return (
    <div className="today-view">
      {/* Page Heading */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-4 lg:mb-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-[26px] lg:text-3xl font-bold tracking-tight leading-tight">
              Hôm nay
            </h1>
            <p className="text-xs text-[var(--muted-text)] flex flex-wrap items-center gap-2 mt-1 tabnums">
              <span className="capitalize">{dateSubtitle}</span>
              <span aria-hidden="true">·</span>
              <span>
                {completedCount}/{totalCount} xong
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="text-[var(--primary)] font-semibold">
                  {formatDurationShort(totalActualSec)}
                </strong>
                {totalTargetSec > 0 && (
                  <span className="text-[var(--faint)]">
                    {' '}
                    / {formatDurationShort(totalTargetSec)}
                  </span>
                )}
              </span>
            </p>
          </div>

          <button
            type="button"
            aria-label={filterBarOpen ? 'Ẩn tìm kiếm và lọc' : 'Tìm kiếm và lọc'}
            aria-expanded={filterBarOpen}
            onClick={() => setShowMobileFilter((v) => !v)}
            className={cn(
              'lg:hidden min-h-11 min-w-11 rounded-xl border grid place-items-center shrink-0 transition-colors',
              filterBarOpen
                ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted-text)]',
            )}
          >
            <SlidersHorizontal size={17} />
          </button>
        </div>

        {/* Search + Priority filter (always visible on lg, toggleable on mobile) */}
        <div
          className={cn(
            'items-center gap-2 w-full sm:w-auto',
            filterBarOpen ? 'flex' : 'hidden lg:flex',
          )}
        >
          <div className="min-h-11 lg:min-h-8 flex-1 sm:flex-none flex items-center gap-1.5 px-3 lg:px-2.5 rounded-xl lg:rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs focus-within:border-[var(--primary)] transition-colors">
            <Search size={14} className="text-[var(--faint)] shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              aria-label="Tìm kiếm việc"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm việc..."
              className="w-full sm:w-36 bg-transparent border-0 outline-none text-xs text-[var(--text)] placeholder:text-[var(--faint)]"
            />
            <span aria-hidden="true" className="hidden lg:inline text-[var(--faint)]">
              (/)
            </span>
            {searchQuery && (
              <button
                type="button"
                aria-label="Xóa tìm kiếm"
                onClick={() => setSearchQuery('')}
                className="min-h-8 min-w-8 grid place-items-center text-[var(--faint)] hover:text-[var(--text)]"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <select
            aria-label="Lọc theo độ ưu tiên"
            value={priorityFilter}
            onChange={(e) =>
              setPriorityFilter(e.target.value as Priority | 'all')
            }
            className="min-h-11 lg:min-h-8 px-3 lg:px-2.5 rounded-xl lg:rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] outline-none shrink-0"
          >
            <option value="all">Mọi ưu tiên</option>
            <option value="high">Cao</option>
            <option value="medium">Trung bình</option>
            <option value="low">Thấp</option>
            <option value="none">Không có</option>
          </select>
        </div>
      </div>

      {/* Daily Rhythm Progress Strip */}
      {totalCount > 0 && (
        <div className="mb-4 lg:mb-5">
          <div className="relative h-1.5 w-full rounded-full bg-[var(--surface-2)] overflow-hidden">
            <div
              className={cn(
                'h-full w-full origin-left rounded-full transition-[transform,background-color] duration-300',
                allDoneToday ? 'bg-[var(--green)]' : 'bg-[var(--primary)]',
              )}
              style={{ transform: `scaleX(${Math.max(0.02, completionPct)})` }}
            />
            {allDoneToday && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/45 to-transparent cadence-shimmer-once"
              />
            )}
          </div>
          {allDoneToday && (
            <div className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--green)]">
              <CheckCircle2 size={14} className="shrink-0" />
              <span>Trọn nhịp hôm nay · {completedCount}/{totalCount} việc hoàn thành</span>
            </div>
          )}
        </div>
      )}

      {/* Carry-over Banner */}
      <CarryOverBanner
        userId={userId}
        logicalDate={logicalDate}
        onMoved={(count) => onNotify(`Đã chuyển ${count} việc sang hôm nay`)}
      />

      {/* Desktop Inline Smart Quick Add */}
      <div className="hidden lg:block">
        <SmartQuickAdd
          userId={userId}
          logicalDate={logicalDate}
          tags={tags}
          voiceLang={voiceLang}
          isOnline={isOnline}
          inputRef={quickAddInputRef}
          variant="inline"
          onTaskCreated={() => onNotify('Đã thêm việc vào Hôm nay')}
        />
      </div>

      {/* Mobile Horizontal Tag Filter Strip */}
      {tags.length > 0 && (
        <div
          aria-label="Lọc theo nhãn"
          className="lg:hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2 mb-2"
        >
          <button
            type="button"
            onClick={() => onSelectTagFilter(null)}
            className={cn(
              'min-h-9 px-3 rounded-full border text-xs font-medium shrink-0 transition-colors',
              selectedTagFilter === null
                ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-ink)]'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted-text)]',
            )}
          >
            Tất cả
          </button>
          {tags.map((tag) => {
            const active = selectedTagFilter === tag.id;
            return (
              <button
                key={tag.id}
                type="button"
                onClick={() => onSelectTagFilter(active ? null : tag.id)}
                className={cn(
                  'min-h-9 px-3 rounded-full border inline-flex items-center gap-1.5 text-xs font-medium shrink-0 transition-colors',
                  active
                    ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted-text)]',
                )}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: tag.color }}
                />
                <span>{tag.name}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[var(--muted-text)]">
            Danh sách việc
          </span>
          <span className="px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[11px] font-semibold tabnums">
            {filteredTasks.length}
          </span>
          {selectedTagFilter && tagsById.has(selectedTagFilter) && (
            <button
              type="button"
              onClick={() => onSelectTagFilter(null)}
              className="hidden lg:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-xs text-[var(--text)]"
            >
              <span>#{tagsById.get(selectedTagFilter)?.name}</span>
              <X size={12} />
            </button>
          )}
        </div>

        <div className="inline-flex p-0.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
          {(['All', 'Active', 'Done'] as const).map((tab) => {
            const active = statusFilter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={cn(
                  'relative min-h-9 lg:min-h-7 px-3 lg:px-2.5 rounded-[10px] lg:rounded-md text-xs transition-colors',
                  active
                    ? 'text-[var(--text)] font-semibold'
                    : 'text-[var(--muted-text)] hover:text-[var(--text)]',
                )}
              >
                {active && (
                  <m.span
                    layoutId="today-status-pill"
                    aria-hidden="true"
                    transition={CADENCE_SPRING.pill}
                    className="absolute inset-0 rounded-[10px] lg:rounded-md bg-[var(--surface)] shadow-xs"
                  />
                )}
                <span className="relative z-10">{STATUS_LABELS[tab]}</span>
              </button>
            );
          })}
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
          <div className="cadence-task-list border-t border-[var(--border)]">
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
              <div className="py-12 px-4 text-center flex flex-col items-center">
                <svg
                  width="44"
                  height="44"
                  viewBox="0 0 44 44"
                  fill="none"
                  aria-hidden="true"
                  className="mb-3 text-[var(--faint)]/70"
                >
                  <circle cx="22" cy="22" r="18" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 4" />
                  <circle cx="22" cy="22" r="2.2" fill="var(--primary)" />
                  <path d="M22 22V13" stroke="var(--primary)" strokeWidth="1.75" strokeLinecap="round" />
                  <path d="M22 22L28 25.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
                <p className="text-sm font-semibold text-[var(--text)]">
                  {totalCount === 0 ? 'Bắt đầu nhịp làm việc hôm nay' : 'Không có việc nào khớp bộ lọc'}
                </p>
                <p className="text-xs text-[var(--muted-text)] mt-1 max-w-xs leading-relaxed">
                  {totalCount === 0
                    ? 'Nhập nhanh kèm thời lượng như "30p đọc tài liệu 20:00" để Cadence tự nhận diện.'
                    : 'Thử bỏ lọc nhãn hoặc chuyển sang tab Tất cả để xem toàn bộ danh sách.'}
                </p>
              </div>
            )}
          </div>
        </SortableContext>
      </DndContext>

      {/* Mobile Thumb-Zone Quick Add FAB */}
      <button
        type="button"
        aria-label="Thêm việc mới"
        id="mobile-quick-add"
        onClick={() => setQuickAddSheetOpen(true)}
        className={cn(
          'lg:hidden fixed right-4 z-30 min-h-12 px-4 rounded-full bg-[var(--primary)] text-[var(--primary-ink)] font-semibold text-sm inline-flex items-center gap-2 shadow-[0_8px_24px_rgba(14,13,11,0.22)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.5)] active:scale-[0.96] transition-[transform,bottom] duration-200',
          'bottom-[var(--mobile-fab-bottom,calc(4.65rem+env(safe-area-inset-bottom)))]',
        )}
      >
        <Plus size={18} strokeWidth={2.5} />
        <span>Thêm việc</span>
      </button>

      {/* Mobile Quick Add Bottom Sheet */}
      <AnimatePresence>
        {quickAddSheetOpen && (
          <SmartQuickAdd
            userId={userId}
            logicalDate={logicalDate}
            tags={tags}
            voiceLang={voiceLang}
            isOnline={isOnline}
            inputRef={quickAddInputRef}
            variant="sheet"
            onClose={() => setQuickAddSheetOpen(false)}
            onTaskCreated={() => onNotify('Đã thêm việc vào Hôm nay')}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
