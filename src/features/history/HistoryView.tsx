import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  format,
  getISODay,
  parseISO,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock3,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { cn, formatDurationShort } from '@/lib/utils';
import type { Tag, Task, TimeSession, UserSettings } from '@/types/models';

export interface HistoryViewProps {
  logicalDate: string;
  tasks: Task[];
  sessions: TimeSession[];
  tags: Tag[];
  settings: UserSettings | undefined;
  onOpenDetail: (taskId: string) => void;
}

type HistoryMode = 'calendar' | 'grouped';
type GroupBy = 'day' | 'week' | 'month';

export function HistoryView({
  logicalDate,
  tasks,
  sessions,
  tags,
  settings,
  onOpenDetail,
}: HistoryViewProps) {
  const [mode, setMode] = useState<HistoryMode>('calendar');
  const [groupBy, setGroupBy] = useState<GroupBy>('day');
  const [monthCursor, setMonthCursor] = useState<Date>(() =>
    startOfMonth(parseISO(logicalDate)),
  );
  const [selectedDate, setSelectedDate] = useState<string>(logicalDate);

  const thresholdPct = settings?.streak_threshold_pct ?? 80;
  const tagsById = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const t of tasks) {
      const arr = map.get(t.logical_date) ?? [];
      arr.push(t);
      map.set(t.logical_date, arr);
    }
    return map;
  }, [tasks]);

  const sessionSecByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sessions) {
      if (s.ended_at !== null) {
        map.set(s.logical_date, (map.get(s.logical_date) ?? 0) + s.duration_sec);
      }
    }
    return map;
  }, [sessions]);

  const sessionSecByTaskId = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sessions) {
      if (s.ended_at !== null) {
        map.set(s.task_id, (map.get(s.task_id) ?? 0) + s.duration_sec);
      }
    }
    return map;
  }, [sessions]);

  const calendarDays = useMemo(() => {
    const start = startOfMonth(monthCursor);
    const end = endOfMonth(monthCursor);
    const leadingBlanks = getISODay(start) - 1; // 0 for Monday .. 6 for Sunday
    const days = eachDayOfInterval({ start, end });
    return { leadingBlanks, days };
  }, [monthCursor]);

  const getDayStatus = (dateStr: string): 'met' | 'partial' | 'muted' | null => {
    const dayTasks = (tasksByDate.get(dateStr) ?? []).filter(
      (t) => t.status !== 'carried_over',
    );
    if (dayTasks.length === 0) return null;
    const completed = dayTasks.filter((t) => t.status === 'completed').length;
    if (completed === 0) return 'muted';
    const pct = (completed / dayTasks.length) * 100;
    return pct >= thresholdPct ? 'met' : 'partial';
  };

  const selectedDayTasks = (tasksByDate.get(selectedDate) ?? []).sort(
    (a, b) => a.sort_order - b.sort_order,
  );
  const selectedDayLoggedSec = sessionSecByDate.get(selectedDate) ?? 0;

  const groupedEntries = useMemo(() => {
    const groups = new Map<
      string,
      { label: string; sortKey: string; tasks: Task[]; totalSec: number }
    >();

    for (const task of tasks) {
      const d = parseISO(task.logical_date);
      let key = task.logical_date;
      let label = format(d, 'EEEE, MMM d, yyyy');

      if (groupBy === 'week') {
        const ws = startOfWeek(d, { weekStartsOn: 1 });
        key = format(ws, 'yyyy-MM-dd');
        label = `Tuần từ ${format(ws, 'dd/MM/yyyy')}`;
      } else if (groupBy === 'month') {
        key = format(d, 'yyyy-MM');
        label = format(d, 'MMMM yyyy');
      }

      const existing = groups.get(key) ?? {
        label,
        sortKey: key,
        tasks: [],
        totalSec: 0,
      };
      existing.tasks.push(task);
      existing.totalSec += sessionSecByTaskId.get(task.id) ?? 0;
      groups.set(key, existing);
    }

    return Array.from(groups.values()).sort((a, b) =>
      b.sortKey.localeCompare(a.sortKey),
    );
  }, [tasks, groupBy, sessionSecByTaskId]);

  const renderStatusBadge = (task: Task) => {
    if (task.status === 'completed') {
      return (
        <span className="px-2 py-0.5 rounded bg-[var(--green)]/12 text-[var(--green)] text-[10px] font-medium shrink-0">
          Completed
        </span>
      );
    }
    if (task.status === 'carried_over') {
      return (
        <span className="px-2 py-0.5 rounded bg-[var(--amber)]/12 text-[var(--amber)] text-[10px] font-medium shrink-0">
          Carried Over
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded bg-[var(--surface-2)] text-[var(--muted-text)] text-[10px] font-medium shrink-0">
        Unfinished
      </span>
    );
  };

  return (
    <div className="history-view">
      <div className="mb-6">
        <div className="text-[10px] font-bold tracking-widest text-[var(--faint)] uppercase">
          Your Activity
        </div>
        <h1 className="text-3xl font-bold tracking-tight mt-1.5 mb-2">
          History<span className="text-[var(--indigo)]">.</span>
        </h1>
        <p className="text-xs text-[var(--muted-text)]">
          Xem lại tiến độ và thời gian đã ghi nhận theo ngày, tuần, tháng.
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="inline-flex p-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] mb-5">
        <button
          type="button"
          onClick={() => setMode('calendar')}
          className={cn(
            'px-3 py-1.5 rounded-md text-xs transition-colors',
            mode === 'calendar'
              ? 'bg-[var(--surface-2)] text-[var(--text)] font-medium'
              : 'text-[var(--muted-text)]',
          )}
        >
          Calendar
        </button>
        <button
          type="button"
          onClick={() => setMode('grouped')}
          className={cn(
            'px-3 py-1.5 rounded-md text-xs transition-colors',
            mode === 'grouped'
              ? 'bg-[var(--surface-2)] text-[var(--text)] font-medium'
              : 'text-[var(--muted-text)]',
          )}
        >
          Grouped List
        </button>
      </div>

      {mode === 'calendar' ? (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.15fr] gap-4">
          {/* Calendar Panel */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex items-center justify-between mb-4">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => setMonthCursor((d) => subMonths(d, 1))}
                className="w-7 h-7 rounded-md grid place-items-center text-[var(--muted-text)] hover:bg-[var(--surface-2)]"
              >
                <ChevronLeft size={16} />
              </button>
              <strong className="text-xs font-semibold">
                {format(monthCursor, 'MMMM yyyy')}
              </strong>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => setMonthCursor((d) => addMonths(d, 1))}
                className="w-7 h-7 rounded-md grid place-items-center text-[var(--muted-text)] hover:bg-[var(--surface-2)]"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center">
              {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((w) => (
                <div
                  key={w}
                  className="text-[10px] font-medium text-[var(--faint)] pb-1.5"
                >
                  {w}
                </div>
              ))}

              {Array.from({ length: calendarDays.leadingBlanks }).map((_, i) => (
                <div key={`blank-${i}`} className="h-9" />
              ))}

              {calendarDays.days.map((day) => {
                const dateStr = format(day, 'yyyy-MM-dd');
                const isSelected = dateStr === selectedDate;
                const isToday = dateStr === logicalDate;
                const status = getDayStatus(dateStr);

                return (
                  <button
                    key={dateStr}
                    type="button"
                    onClick={() => setSelectedDate(dateStr)}
                    className={cn(
                      'relative h-9 rounded-lg grid place-items-center text-xs tabnums transition-colors',
                      isSelected
                        ? 'bg-[var(--indigo)] text-white font-semibold'
                        : isToday
                          ? 'bg-[var(--indigo)]/15 text-[var(--indigo)] font-semibold'
                          : 'text-[var(--muted-text)] hover:bg-[var(--surface-2)]',
                    )}
                  >
                    <span>{format(day, 'd')}</span>
                    {status && (
                      <span
                        className={cn(
                          'absolute bottom-1 w-1.5 h-1.5 rounded-full',
                          isSelected
                            ? 'bg-white'
                            : status === 'met'
                              ? 'bg-[var(--green)]'
                              : status === 'partial'
                                ? 'bg-[var(--amber)]'
                                : 'bg-[var(--faint)]',
                        )}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 pt-3 border-t border-[var(--border)] flex flex-wrap gap-4 text-[11px] text-[var(--faint)]">
              <span className="inline-flex items-center gap-1.5">
                <i className="w-2 h-2 rounded-full bg-[var(--green)]" />
                Đạt Streak (≥{thresholdPct}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <i className="w-2 h-2 rounded-full bg-[var(--amber)]" />
                Hoàn thành một phần
              </span>
              <span className="inline-flex items-center gap-1.5">
                <i className="w-2 h-2 rounded-full bg-[var(--faint)]" />
                Chưa xong
              </span>
            </div>
          </section>

          {/* Selected Day Details Panel */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
              <div>
                <div className="text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase">
                  {format(parseISO(selectedDate), 'EEEE')}
                </div>
                <h2 className="text-base font-semibold mt-0.5">
                  {format(parseISO(selectedDate), 'dd/MM/yyyy')}
                </h2>
              </div>
              <div className="inline-flex items-center gap-1.5 text-xs text-[var(--muted-text)] tabnums">
                <Clock3 size={14} />
                <span>{formatDurationShort(selectedDayLoggedSec)} logged</span>
              </div>
            </div>

            {selectedDayTasks.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--faint)]">
                Không có task nào trong ngày này.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {selectedDayTasks.map((task) => {
                  const taskSec = sessionSecByTaskId.get(task.id) ?? 0;
                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => onOpenDetail(task.id)}
                      className="w-full py-2.5 flex items-center gap-2.5 text-left hover:bg-[var(--surface-2)]/50 px-1 rounded transition-colors"
                    >
                      <span
                        className={cn(
                          'w-4 h-4 rounded-full border grid place-items-center shrink-0',
                          task.status === 'completed'
                            ? 'border-[var(--green)] bg-[var(--green)]/15 text-[var(--green)]'
                            : 'border-[var(--border)] text-[var(--faint)]',
                        )}
                      >
                        {task.status === 'completed' ? (
                          <Check size={10} />
                        ) : (
                          <Circle size={8} />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium truncate">
                          {task.title}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px] text-[var(--faint)]">
                          {task.tag_ids.map((tid) => {
                            const tag = tagsById.get(tid);
                            if (!tag) return null;
                            return <span key={tid}>#{tag.name}</span>;
                          })}
                          <span className="tabnums">
                            {formatDurationShort(taskSec)}
                          </span>
                        </div>
                      </div>
                      {renderStatusBadge(task)}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="inline-flex p-1 rounded-lg border border-[var(--border)] bg-[var(--canvas)] mb-4">
            {(['day', 'week', 'month'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGroupBy(g)}
                className={cn(
                  'px-3 py-1 rounded-md text-xs capitalize',
                  groupBy === g
                    ? 'bg-[var(--surface-2)] text-[var(--text)] font-medium'
                    : 'text-[var(--muted-text)]',
                )}
              >
                {g}
              </button>
            ))}
          </div>

          {groupedEntries.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--faint)]">
              Chưa có dữ liệu lịch sử.
            </div>
          ) : (
            <div className="space-y-4">
              {groupedEntries.map((group) => (
                <div
                  key={group.sortKey}
                  className="pt-3 first:pt-0 border-t first:border-t-0 border-[var(--border)]"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold">{group.label}</span>
                    <span className="text-[11px] text-[var(--faint)] tabnums">
                      {formatDurationShort(group.totalSec)} focused
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--border)]">
                    {group.tasks.map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => onOpenDetail(task.id)}
                        className="w-full py-2 flex items-center gap-2.5 text-left hover:bg-[var(--surface-2)]/50 px-1 rounded"
                      >
                        <span className="text-xs font-medium flex-1 truncate">
                          {task.title}
                        </span>
                        <span className="text-[11px] text-[var(--faint)] tabnums">
                          {formatDurationShort(
                            sessionSecByTaskId.get(task.id) ?? 0,
                          )}
                        </span>
                        {renderStatusBadge(task)}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
