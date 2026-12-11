import { isValidSessionRange } from '@/utils/validation';
import { useLiveQuery } from '@/hooks/useForegroundLiveQuery';
import { format } from 'date-fns';
import {
  Check,
  Clock3,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { m, type PanInfo } from 'motion/react';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { AnimatedCheckIcon, CADENCE_EASE, CADENCE_SPRING } from '@/components/ui/MotionPrimitives';
import { db } from '@/db/dexie';
import { restoreSoftDeletedRecord } from '@/db/repositories/outbox';
import {
  addManualSession,
  listSessionsByTask,
  softDeleteSession,
  updateManualSession,
} from '@/db/repositories/sessionRepo';
import {
  addSubtask,
  removeSubtask,
  softDeleteTask,
  toggleSubtask,
  updateTask,
} from '@/db/repositories/taskRepo';
import { pauseTimer } from '@/engines/timerEngine';
import { useTaskDraft } from '@/hooks/useTaskDraft';
import type { ToastAction } from '@/hooks/useRuntimeTicker';
import { cn, formatDurationShort, formatTimeRange } from '@/lib/utils';
import type { Priority, Tag, TimeSession, TimerMode } from '@/types/models';

export interface TaskDetailDrawerProps {
  taskId: string;
  userId: string;
  tags: Tag[];
  onClose: () => void;
  onNotify: (message: string, action?: ToastAction) => void;
}

function toLocalDateAndTime(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  return {
    date: format(d, 'yyyy-MM-dd'),
    time: format(d, 'HH:mm'),
  };
}

function combineLocalDateTime(dateStr: string, timeStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

export function TaskDetailDrawer({
  taskId,
  userId,
  tags,
  onClose,
  onNotify,
}: TaskDetailDrawerProps) {
  const [tab, setTab] = useState<'Details' | 'Sessions'>('Details');
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [showAddSession, setShowAddSession] = useState(false);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [sessionDate, setSessionDate] = useState(() =>
    format(new Date(), 'yyyy-MM-dd'),
  );
  const [sessionStart, setSessionStart] = useState('09:00');
  const [sessionEnd, setSessionEnd] = useState('09:30');
  const [sessionMode, setSessionMode] = useState<TimerMode>('stopwatch');

  const task = useLiveQuery(async () => {
    const t = await db.tasks.get(taskId);
    return t && t.user_id === userId && t.deleted_at === null ? t : null;
  }, [taskId, userId]);

  const sessions = useLiveQuery(
    async () =>
      (await listSessionsByTask(taskId, db)).filter((s) => s.user_id === userId),
    [taskId, userId],
    [] as TimeSession[],
  );

  const { draft, change, save, error: draftError } = useTaskDraft(task);
  const titleDraft = draft.title;
  const notesDraft = draft.notes;
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const closingRef = useRef(false);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (task) {
      setSessionDate(task.logical_date);
    }
  }, [task?.logical_date]);

  const flushDraftsAndClose = useCallback(async () => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    if (await save()) closeRef.current();
    closingRef.current = false;
    setClosing(false);
  }, [save]);

  const saveOnEnter = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    void save();
  };

  useEffect(() => {
    if (task) closeBtnRef.current?.focus();
  }, [Boolean(task)]);

  useEffect(() => {
    if (task === null) {
      onNotify('Việc không còn tồn tại hoặc đã bị xóa.');
      closeRef.current();
    }
  }, [task === null]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        void flushDraftsAndClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flushDraftsAndClose]);

  if (!task) {
    return null;
  }

  const isCompleted = task.status === 'completed';

  const handleToggleComplete = async () => {
    if (!isCompleted) {
      await pauseTimer({ taskId: task.id, now: new Date(), database: db });
      await updateTask(
        task.id,
        { status: 'completed', completed_at: new Date().toISOString() },
        db,
      );
    } else {
      await updateTask(task.id, { status: 'todo', completed_at: null }, db);
    }
  };

  const handleToggleTag = async (tagId: string) => {
    const has = task.tag_ids.includes(tagId);
    const next = has
      ? task.tag_ids.filter((id) => id !== tagId)
      : [...task.tag_ids, tagId];
    await updateTask(task.id, { tag_ids: next }, db);
  };

  const handleAddSubtask = async () => {
    const trimmed = newSubtaskTitle.trim();
    if (!trimmed) return;
    await addSubtask(task.id, trimmed, db);
    setNewSubtaskTitle('');
  };

  const handleSaveManualSession = async () => {
    setSessionError(null);
    const startDt = combineLocalDateTime(sessionDate, sessionStart);
    const endDt = combineLocalDateTime(sessionDate, sessionEnd);
    if (
      !isValidSessionRange(startDt, endDt) ||
      format(startDt, 'yyyy-MM-dd') !== sessionDate ||
      format(endDt, 'yyyy-MM-dd') !== sessionDate
    ) {
      setSessionError('Giờ kết thúc phải sau giờ bắt đầu trong cùng ngày.');
      return;
    }

    let saved: TimeSession[];
    try {
      if (editingSessionId) {
        saved = await updateManualSession(
          editingSessionId,
          { startedAt: startDt, endedAt: endDt, mode: sessionMode },
          db,
        );
        if (!saved.length) {
          setSessionError('Phiên làm việc không hợp lệ.');
          return;
        }
        setEditingSessionId(null);
        onNotify('Đã cập nhật phiên làm việc');
      } else {
        saved = await addManualSession(
          userId,
          {
            taskId: task.id,
            startedAt: startDt,
            endedAt: endDt,
            mode: sessionMode,
          },
          db,
        );
        if (!saved.length) {
          setSessionError('Phiên làm việc không hợp lệ.');
          return;
        }
        onNotify('Đã thêm phiên thủ công');
      }
      setShowAddSession(false);
    } catch (error) {
      setSessionError(
        error instanceof Error ? error.message : 'Phiên làm việc không hợp lệ.',
      );
    }
  };

  const beginEditSession = (s: TimeSession) => {
    if (!s.ended_at) return;
    const startLocal = toLocalDateAndTime(s.started_at);
    const endLocal = toLocalDateAndTime(s.ended_at);
    setSessionDate(startLocal.date);
    setSessionStart(startLocal.time);
    setSessionEnd(endLocal.time);
    setSessionMode(s.mode);
    setSessionError(null);
    setEditingSessionId(s.id);
    setShowAddSession(true);
  };

  const handleDeleteTask = async () => {
    const deletedId = task.id;
    const deletedTitle = task.title;
    await pauseTimer({ taskId: deletedId, now: new Date(), database: db });
    await softDeleteTask(deletedId, db);
    onNotify(`Đã xóa "${deletedTitle}"`, {
      label: 'Hoàn tác',
      onClick: async () => {
        await restoreSoftDeletedRecord('tasks', deletedId, db);
      },
    });
    onClose();
  };

  const handleDeleteSession = async (sessionId: string) => {
    await softDeleteSession(sessionId, db);
    onNotify('Đã xóa phiên làm việc', {
      label: 'Hoàn tác',
      onClick: async () => {
        await restoreSoftDeletedRecord('time_sessions', sessionId, db);
      },
    });
  };

  const isDesktop = typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches;

  const handleSheetDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (!isDesktop && (info.offset.y > 95 || info.velocity.y > 500)) {
      flushDraftsAndClose();
    }
  };

  return (
    <>
      <m.button
        type="button"
        aria-label="Đóng chi tiết việc"
        onClick={flushDraftsAndClose}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        className="fixed inset-0 z-[55] lg:z-40 bg-black/45 backdrop-blur-[2px] border-0"
      />
      <m.aside
        role="dialog"
        aria-modal="true"
        aria-label="Chi tiết việc"
        initial={isDesktop ? { x: '100%' } : { y: '100%' }}
        animate={isDesktop ? { x: 0 } : { y: 0 }}
        exit={
          isDesktop
            ? { x: '100%', transition: { duration: 0.19, ease: CADENCE_EASE.exit } }
            : { y: '100%', transition: { duration: 0.19, ease: CADENCE_EASE.exit } }
        }
        transition={{ duration: 0.28, ease: CADENCE_EASE.outExpo }}
        drag={isDesktop ? false : 'y'}
        dragConstraints={{ top: 0 }}
        dragElastic={{ top: 0.04, bottom: 0.35 }}
        onDragEnd={handleSheetDragEnd}
        className="fixed z-[60] lg:z-50 right-0 bottom-0 lg:top-0 w-full lg:w-[400px] h-[min(92dvh,calc(100dvh-env(safe-area-inset-top)))] lg:h-dvh bg-[var(--canvas)] cadence-glass-panel border-t lg:border-t-0 lg:border-l border-[var(--border)] rounded-t-[22px] lg:rounded-none shadow-[0_-12px_32px_rgba(14,13,11,0.2)] dark:shadow-[0_-14px_36px_rgba(0,0,0,0.55)] flex flex-col"
      >
        <div className="lg:hidden flex justify-center pt-2.5 pb-0.5 cursor-grab active:cursor-grabbing shrink-0" aria-hidden="true">
          <span className="w-9 h-1 rounded-full bg-[var(--border)]" />
        </div>
        <div className="min-h-12 px-4 flex items-center justify-between border-b border-[var(--border)] shrink-0">
          <span className="text-sm font-semibold">Chi tiết việc</span>
          <button
            ref={closeBtnRef}
            type="button"
            aria-label="Đóng chi tiết"
            onClick={flushDraftsAndClose}
            className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 -mr-2 rounded-xl grid place-items-center text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tabs */}
        <div className="h-11 px-4 flex items-center gap-6 border-b border-[var(--border)] shrink-0">
          {(['Details', 'Sessions'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn(
                'relative h-full text-xs flex items-center gap-1.5 transition-colors',
                tab === t
                  ? 'text-[var(--text)] font-semibold'
                  : 'text-[var(--faint)] hover:text-[var(--text)]',
              )}
            >
              <span>{t === 'Details' ? 'Chi tiết' : 'Phiên làm việc'}</span>
              {t === 'Sessions' && (
                <span className="px-1.5 py-0.5 rounded-full bg-[var(--surface-2)] text-[11px] tabnums">
                  {sessions.length}
                </span>
              )}
              {tab === t && (
                <m.span
                  layoutId="drawer-tab-underline"
                  transition={CADENCE_SPRING.pill}
                  className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--primary)]"
                />
              )}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          {draftError && <p role="alert" className="text-xs text-[var(--rose)] mb-3">{draftError}</p>}
          {tab === 'Details' ? (
            <div className="space-y-4">
              {/* Title + complete checkbox */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label={isCompleted ? 'Đánh dấu chưa xong' : 'Hoàn thành việc'}
                  onClick={() => void handleToggleComplete()}
                  className="min-h-11 min-w-11 -ml-2 grid place-items-center shrink-0"
                >
                  <span
                    className={cn(
                      'w-6 h-6 rounded-full border grid place-items-center transition-colors',
                      isCompleted
                        ? 'bg-[var(--green)] border-[var(--green)] text-[var(--green-ink)]'
                        : 'border-[var(--faint)]',
                    )}
                  >
                    <AnimatedCheckIcon checked={isCompleted} size={13} />
                  </span>
                </button>
                <input
                  type="text"
                  aria-label="Tên việc"
                  value={titleDraft}
                  disabled={closing}
                  onChange={(e) => change('title', e.target.value)}
                  onBlur={() => void save()}
                  onKeyDown={saveOnEnter}
                  className="flex-1 min-h-11 bg-transparent border-0 outline-none text-base font-semibold text-[var(--text)]"
                />
              </div>

              {/* Notes */}
              <div>
                <label
                  htmlFor="drawer-notes"
                  className="block text-xs font-semibold text-[var(--muted-text)] mb-1.5"
                >
                  Ghi chú
                </label>
                <textarea
                  id="drawer-notes"
                  value={notesDraft}
                  disabled={closing}
                  onChange={(e) => change('notes', e.target.value)}
                  onBlur={() => void save()}
                  placeholder="Thêm ghi chú..."
                  rows={3}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-xs text-[var(--text)] outline-none focus:border-[var(--primary)] resize-y"
                />
              </div>

              {/* Priority — 4-option tactile segmented control */}
              <div>
                <span className="block text-xs font-semibold text-[var(--muted-text)] mb-1.5">
                  Độ ưu tiên
                </span>
                <div
                  role="group"
                  aria-label="Độ ưu tiên"
                  className="grid grid-cols-4 gap-1 p-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]"
                >
                  {(
                    [
                      { value: 'none', label: 'Không', dot: 'bg-[var(--faint)]' },
                      { value: 'low', label: 'Thấp', dot: 'bg-[var(--primary)]' },
                      { value: 'medium', label: 'Vừa', dot: 'bg-[var(--amber)]' },
                      { value: 'high', label: 'Cao', dot: 'bg-[var(--rose)]' },
                    ] as const
                  ).map((opt) => {
                    const active = task.priority === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          void updateTask(task.id, { priority: opt.value as Priority }, db)
                        }
                        className={cn(
                          'relative min-h-10 lg:min-h-8 rounded-lg text-xs inline-flex items-center justify-center gap-1.5 transition-colors',
                          active
                            ? 'text-[var(--text)] font-semibold'
                            : 'text-[var(--muted-text)] hover:text-[var(--text)]',
                        )}
                      >
                        {active && (
                          <m.span
                            layoutId="drawer-priority-pill"
                            aria-hidden="true"
                            transition={CADENCE_SPRING.pill}
                            className="absolute inset-0 rounded-lg bg-[var(--surface)] shadow-xs"
                          />
                        )}
                        <span className={cn('relative z-10 w-2 h-2 rounded-full shrink-0', opt.dot)} />
                        <span className="relative z-10">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Multi-Tags */}
              <div>
                <span className="block text-xs font-semibold text-[var(--muted-text)] mb-1.5">
                  Nhãn
                </span>
                <div className="flex flex-wrap gap-2">
                  {tags.map((tag) => {
                    const picked = task.tag_ids.includes(tag.id);
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        onClick={() => void handleToggleTag(tag.id)}
                        className={cn(
                          'inline-flex items-center gap-1.5 min-h-9 px-3 rounded-full border text-xs transition-colors',
                          picked
                            ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)] font-semibold'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted-text)] hover:text-[var(--text)]',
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
              </div>

              {/* Target Duration + Scheduled Time & Deadline */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="drawer-target-min"
                    className="block text-xs font-semibold text-[var(--muted-text)] mb-1.5"
                  >
                    Mục tiêu (phút)
                  </label>
                  <input
                    id="drawer-target-min"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    disabled={closing}
                    value={draft.targetMinutes}
                    placeholder="0"
                    onChange={(e) => change('targetMinutes', e.target.value, e.target.validity.badInput)}
                    onBlur={() => void save()}
                    onKeyDown={saveOnEnter}
                    className="w-full min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabnums outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="drawer-scheduled-time"
                    className="block text-xs font-semibold text-[var(--muted-text)] mb-1.5"
                  >
                    Giờ hẹn / Hạn chót
                  </label>
                  <input
                    id="drawer-scheduled-time"
                    type="time"
                    value={task.scheduled_time ?? ''}
                    onChange={(e) =>
                      void updateTask(
                        task.id,
                        { scheduled_time: e.target.value || null },
                        db,
                      )
                    }
                    className="w-full min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabnums outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between py-1">
                <label
                  htmlFor="drawer-deadline-switch"
                  className="text-xs font-medium text-[var(--text)]"
                >
                  Đánh dấu là hạn chót (Deadline)
                </label>
                <button
                  id="drawer-deadline-switch"
                  type="button"
                  role="switch"
                  aria-checked={task.is_deadline}
                  onClick={() =>
                    void updateTask(
                      task.id,
                      { is_deadline: !task.is_deadline },
                      db,
                    )
                  }
                  className="min-h-11 min-w-11 grid place-items-center -mr-1.5"
                >
                  <span
                    className={cn(
                      'w-10 h-6 rounded-full p-0.5 transition-colors border flex items-center',
                      task.is_deadline
                        ? 'bg-[var(--rose)] border-[var(--rose)]'
                        : 'bg-[var(--surface-2)] border-[var(--border)]',
                    )}
                  >
                    <span
                      className={cn(
                        'block w-4 h-4 rounded-full bg-white transition-transform shadow-xs',
                        task.is_deadline && 'translate-x-4',
                      )}
                    />
                  </span>
                </button>
              </div>

              {/* Subtasks */}
              <div className="pt-3 border-t border-[var(--border)]">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold">
                    Việc nhỏ ({task.subtasks.filter((s) => s.completed).length}/
                    {task.subtasks.length})
                  </span>
                </div>

                <div className="space-y-1 mb-2.5">
                  {task.subtasks.map((sub) => (
                    <div
                      key={sub.id}
                      className="flex items-center gap-1 text-xs"
                    >
                      <button
                        type="button"
                        aria-label={
                          sub.completed
                            ? `Đánh dấu chưa xong: ${sub.title}`
                            : `Hoàn thành việc nhỏ: ${sub.title}`
                        }
                        aria-pressed={sub.completed}
                        onClick={() => void toggleSubtask(task.id, sub.id, db)}
                        className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 -ml-2 grid place-items-center shrink-0"
                      >
                        <span
                          className={cn(
                            'w-5 h-5 lg:w-4 lg:h-4 rounded-md border grid place-items-center',
                            sub.completed
                              ? 'bg-[var(--green)] border-[var(--green)] text-[var(--green-ink)]'
                              : 'border-[var(--faint)]',
                          )}
                        >
                          {sub.completed && <Check size={11} strokeWidth={2.5} />}
                        </span>
                      </button>
                      <span
                        className={cn(
                          'flex-1 min-w-0 truncate',
                          sub.completed && 'line-through text-[var(--faint)]',
                        )}
                      >
                        {sub.title}
                      </span>
                      <button
                        type="button"
                        aria-label={`Xóa việc nhỏ ${sub.title}`}
                        onClick={() => void removeSubtask(task.id, sub.id, db)}
                        className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 -mr-2 rounded-xl grid place-items-center text-[var(--faint)] hover:text-[var(--rose)]"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label="Thêm việc nhỏ"
                    value={newSubtaskTitle}
                    onChange={(e) => setNewSubtaskTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleAddSubtask();
                      }
                    }}
                    placeholder="Thêm việc nhỏ..."
                    className="flex-1 min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs outline-none"
                  />
                  <Button
                    size="md"
                    variant="secondary"
                    aria-label="Thêm việc nhỏ"
                    onClick={() => void handleAddSubtask()}
                    disabled={!newSubtaskTitle.trim()}
                  >
                    <Plus size={15} />
                  </Button>
                </div>

                <p className="mt-2 text-[11px] text-[var(--muted-text)]">
                  Hoàn thành 100% việc nhỏ không tự động hoàn thành việc chính.
                </p>
              </div>

              {/* Footer Delete */}
              <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between">
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => void handleDeleteTask()}
                >
                  <Trash2 size={14} />
                  <span>Xóa việc</span>
                </Button>
                <span className="text-[11px] text-[var(--muted-text)]">
                  Tự động lưu trên máy
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--muted-text)]">
                  Lịch sử phiên
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditingSessionId(null);
                    setSessionError(null);
                    setShowAddSession((s) => !s);
                  }}
                >
                  <Plus size={14} />
                  <span>Thêm phiên</span>
                </Button>
              </div>

              {showAddSession && (
                <div className="p-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] space-y-2.5">
                  <div className="text-xs font-semibold">
                    {editingSessionId ? 'Sửa phiên làm việc' : 'Thêm phiên thủ công'}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      aria-label="Ngày phiên"
                      value={sessionDate}
                      onChange={(e) => setSessionDate(e.target.value)}
                      className="min-h-10 px-2.5 rounded-xl border border-[var(--border)] bg-[var(--canvas)] text-xs"
                    />
                    <select
                      aria-label="Chế độ phiên"
                      value={sessionMode}
                      onChange={(e) =>
                        setSessionMode(e.target.value as TimerMode)
                      }
                      className="min-h-10 px-2.5 rounded-xl border border-[var(--border)] bg-[var(--canvas)] text-xs"
                    >
                      <option value="stopwatch">Bấm giờ</option>
                      <option value="pomodoro">Pomodoro</option>
                    </select>
                    <input
                      type="time"
                      aria-label="Giờ bắt đầu"
                      value={sessionStart}
                      onChange={(e) => setSessionStart(e.target.value)}
                      className="min-h-10 px-2.5 rounded-xl border border-[var(--border)] bg-[var(--canvas)] text-xs tabnums"
                    />
                    <input
                      type="time"
                      aria-label="Giờ kết thúc"
                      value={sessionEnd}
                      onChange={(e) => setSessionEnd(e.target.value)}
                      className="min-h-10 px-2.5 rounded-xl border border-[var(--border)] bg-[var(--canvas)] text-xs tabnums"
                    />
                  </div>
                  {sessionError && (
                    <p role="alert" className="text-xs text-[var(--rose)] font-medium">
                      {sessionError}
                    </p>
                  )}
                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setShowAddSession(false);
                        setEditingSessionId(null);
                        setSessionError(null);
                      }}
                    >
                      Hủy
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => void handleSaveManualSession()}
                    >
                      Lưu phiên
                    </Button>
                  </div>
                </div>
              )}

              {sessions.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--muted-text)]">
                  Chưa có phiên nào được ghi nhận.
                </div>
              ) : (
                <div className="divide-y divide-[var(--border)]">
                  {sessions.map((s) => (
                    <div
                      key={s.id}
                      className="py-2.5 flex items-center gap-2 text-xs"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[var(--surface-2)] grid place-items-center text-[var(--muted-text)] shrink-0">
                        <Clock3 size={14} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-medium tabnums">
                          {formatTimeRange(s.started_at, s.ended_at)}
                        </div>
                        <div className="text-[11px] text-[var(--muted-text)]">
                          {s.mode === 'pomodoro' ? 'Pomodoro' : 'Bấm giờ'}
                          {s.is_manual ? ' · Thủ công' : ''} · {s.logical_date}
                        </div>
                      </div>
                      <strong className="text-xs tabnums text-[var(--text)]">
                        {s.ended_at
                          ? formatDurationShort(s.duration_sec)
                          : 'Đang chạy'}
                      </strong>
                      {s.ended_at && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            aria-label="Sửa phiên"
                            onClick={() => beginEditSession(s)}
                            className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 rounded-xl grid place-items-center text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            aria-label="Xóa phiên"
                            onClick={() => void handleDeleteSession(s.id)}
                            className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 -mr-2 rounded-xl grid place-items-center text-[var(--muted-text)] hover:text-[var(--rose)] hover:bg-[var(--surface-2)]"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </m.aside>
    </>
  );
}
