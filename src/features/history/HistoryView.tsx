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
import { vi } from 'date-fns/locale';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock3,
} from 'lucide-react';
import { m } from 'motion/react';
import { useMemo, useRef, useState } from 'react';
import { CADENCE_EASE, CADENCE_SPRING } from '@/components/ui/MotionPrimitives';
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

const GROUP_LABELS: Record<GroupBy, string> = {
  day: 'Ngày',
  week: 'Tuần',
  month: 'Tháng',
};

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
  const [monthDirection, setMonthDirection] = useState<-1 | 1>(1);
  const [selectedDate, setSelectedDate] = useState<string>(logicalDate);
  const detailPanelRef = useRef<HTMLElement>(null);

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
        map.set(
          s.logical_date,
          (map.get(s.logical_date) ?? 0) + s.duration_sec,
        );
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
    const leadingBlanks = getISODay(start) - 1;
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
      let label = format(d, 'EEEE, dd/MM/yyyy', { locale: vi });

      if (groupBy === 'week') {
        const ws = startOfWeek(d, { weekStartsOn: 1 });
        key = format(ws, 'yyyy-MM-dd');
        label = `Tuần từ ${format(ws, 'dd/MM/yyyy')}`;
      } else if (groupBy === 'month') {
        key = format(d, 'yyyy-MM');
        label = format(d, 'MMMM yyyy', { locale: vi });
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
        <span className="px-2 py-0.5 rounded-md bg-[var(--green)]/12 text-[var(--green)] text-[11px] font-medium shrink-0">
          Hoàn thành
        </span>
      );
    }
    if (task.status === 'carried_over') {
      return (
        <span className="px-2 py-0.5 rounded-md bg-[var(--amber)]/12 text-[var(--amber)] text-[11px] font-medium shrink-0">
          Chuyển ngày
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-md bg-[var(--surface-2)] text-[var(--muted-text)] text-[11px] font-medium shrink-0">
        Chưa xong
      </span>
    );
  };

  const handleJumpToday = () => {
    setMonthCursor(startOfMonth(parseISO(logicalDate)));
    setSelectedDate(logicalDate);
  };

  return (
    <div className="history-view">
      <div className="flex items-start justify-between gap-3 mb-5">
        <div>
          <h1 className="text-[26px] lg:text-3xl font-bold tracking-tight leading-tight">
            Lịch sử
          </h1>
          <p className="text-xs text-[var(--muted-text)] mt-1">
            Xem lại tiến độ và thời gian đã ghi nhận theo ngày, tuần, tháng.
          </p>
        </div>

        <button
          type="button"
          onClick={handleJumpToday}
          className="min-h-10 lg:min-h-8 px-3 rounded-full border border-[var(--border)] bg-[var(--surface)] text-xs font-medium text-[var(--primary)] hover:border-[var(--primary)] shrink-0"
        >
          Hôm nay
        </button>
      </div>

      {/* Mode Switcher */}
      <div className="inline-flex p-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] mb-5">
        {(
          [
            { id: 'calendar', label: 'Lịch' },
            { id: 'grouped', label: 'Danh sách gộp' },
          ] as const
        ).map((item) => {
          const active = mode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setMode(item.id)}
              className={cn(
                'relative min-h-10 lg:min-h-8 px-4 lg:px-3 rounded-lg text-xs transition-colors',
                active
                  ? 'text-[var(--text)] font-semibold'
                  : 'text-[var(--muted-text)] hover:text-[var(--text)]',
              )}
            >
              {active && (
                <m.span
                  layoutId="history-mode-pill"
                  aria-hidden="true"
                  transition={CADENCE_SPRING.pill}
                  className="absolute inset-0 rounded-lg bg-[var(--surface-2)]"
                />
              )}
              <span className="relative z-10">{item.label}</span>
            </button>
          );
        })}
      </div>

      {mode === 'calendar' ? (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.15fr] gap-4">
          {/* Calendar Panel */}
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 sm:p-4 overflow-hidden">
            <div className="flex items-center justify-between mb-3">
              <button
                type="button"
                aria-label="Tháng trước"
                onClick={() => {
                  setMonthDirection(-1);
                  setMonthCursor((d) => subMonths(d, 1));
                }}
                className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 rounded-xl grid place-items-center text-[var(--muted-text)] hover:bg-[var(--surface-2)] active:scale-[0.95] transition-transform"
              >
                <ChevronLeft size={18} />
              </button>
              <strong className="text-sm font-semibold capitalize">
                {format(monthCursor, 'MMMM yyyy', { locale: vi })}
              </strong>
              <button
                type="button"
                aria-label="Tháng sau"
                onClick={() => {
                  setMonthDirection(1);
                  setMonthCursor((d) => addMonths(d, 1));
                }}
                className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 rounded-xl grid place-items-center text-[var(--muted-text)] hover:bg-[var(--surface-2)] active:scale-[0.95] transition-transform"
              >
                <ChevronRight size={18} />
              </button>
            </div>

            <m.div
              key={format(monthCursor, 'yyyy-MM')}
              initial={{ opacity: 0, x: monthDirection * 14 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.18, ease: CADENCE_EASE.outExpo }}
              className="grid grid-cols-7 gap-1 text-center"
            >
              {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((w) => (
                <div
                  key={w}
                  className="text-[11px] font-semibold text-[var(--faint)] pb-1.5"
                >
                  {w}
                </div>
              ))}

              {Array.from({ length: calendarDays.leadingBlanks }).map((_, i) => (
                <div key={`blank-${i}`} className="h-10" />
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
                    onClick={() => {
                      setSelectedDate(dateStr);
                      if (window.innerWidth < 1024) {
                        detailPanelRef.current?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'nearest',
                        });
                      }
                    }}
                    className={cn(
                      'relative min-h-10 rounded-xl grid place-items-center text-xs tabnums transition-colors',
                      isSelected
                        ? 'bg-[var(--primary)] text-[var(--primary-ink)] font-semibold'
                        : isToday
                          ? 'bg-[var(--primary)]/14 text-[var(--primary)] font-semibold'
                          : 'text-[var(--text)] hover:bg-[var(--surface-2)]',
                    )}
                  >
                    <span>{format(day, 'd')}</span>
                    {status && (
                      <span
                        className={cn(
                          'absolute bottom-1 w-1.5 h-1.5 rounded-full',
                          isSelected
                            ? 'bg-[var(--primary-ink)]'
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
            </m.div>

            <div className="mt-4 pt-3 border-t border-[var(--border)] flex flex-wrap gap-4 text-[11px] text-[var(--muted-text)]">
              <span className="inline-flex items-center gap-1.5">
                <i className="w-2 h-2 rounded-full bg-[var(--green)]" />
                Đạt chuỗi (≥{thresholdPct}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <i className="w-2 h-2 rounded-full bg-[var(--amber)]" />
                Xong một phần
              </span>
              <span className="inline-flex items-center gap-1.5">
                <i className="w-2 h-2 rounded-full bg-[var(--faint)]" />
                Chưa xong
              </span>
            </div>
          </section>

          {/* Selected Day Details Panel */}
          <section
            ref={detailPanelRef}
            className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
              <div>
                <div className="text-xs font-medium text-[var(--muted-text)] capitalize">
                  {format(parseISO(selectedDate), 'EEEE', { locale: vi })}
                </div>
                <h2 className="text-base font-semibold mt-0.5 tabnums">
                  {format(parseISO(selectedDate), 'dd/MM/yyyy')}
                </h2>
              </div>
              <div className="inline-flex items-center gap-1.5 text-xs text-[var(--muted-text)] tabnums">
                <Clock3 size={14} />
                <span>{formatDurationShort(selectedDayLoggedSec)} đã làm</span>
              </div>
            </div>

            {selectedDayTasks.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--muted-text)]">
                Không có việc nào trong ngày này.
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
                      className="w-full min-h-12 py-2.5 flex items-center gap-3 text-left hover:bg-[var(--surface-2)]/50 px-1.5 rounded-xl transition-colors"
                    >
                      <span
                        className={cn(
                          'w-5 h-5 rounded-full border grid place-items-center shrink-0',
                          task.status === 'completed'
                            ? 'border-[var(--green)] bg-[var(--green)]/15 text-[var(--green)]'
                            : 'border-[var(--border)] text-[var(--faint)]',
                        )}
                      >
                        {task.status === 'completed' ? (
                          <Check size={12} />
                        ) : (
                          <Circle size={8} />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium truncate">
                          {task.title}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-[var(--muted-text)]">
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
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="inline-flex p-1 rounded-xl border border-[var(--border)] bg-[var(--canvas)] mb-4">
            {(['day', 'week', 'month'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGroupBy(g)}
                className={cn(
                  'min-h-9 lg:min-h-7 px-3.5 lg:px-3 rounded-lg text-xs',
                  groupBy === g
                    ? 'bg-[var(--surface-2)] text-[var(--text)] font-semibold'
                    : 'text-[var(--muted-text)]',
                )}
              >
                {GROUP_LABELS[g]}
              </button>
            ))}
          </div>

          {groupedEntries.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--muted-text)]">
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
                    <span className="text-xs font-semibold capitalize">
                      {group.label}
                    </span>
                    <span className="text-[11px] text-[var(--muted-text)] tabnums">
                      {formatDurationShort(group.totalSec)} tập trung
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--border)]">
                    {group.tasks.map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => onOpenDetail(task.id)}
                        className="w-full min-h-11 py-2 flex items-center gap-2.5 text-left hover:bg-[var(--surface-2)]/50 px-1.5 rounded-xl"
                      >
                        <span className="text-xs font-medium flex-1 truncate">
                          {task.title}
                        </span>
                        <span className="text-[11px] text-[var(--muted-text)] tabnums">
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
