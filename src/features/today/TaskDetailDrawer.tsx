import { isValidSessionRange } from '@/utils/validation';
import { useLiveQuery } from 'dexie-react-hooks';
import { format } from 'date-fns';
import {
  Check,
  Clock3,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { db } from '@/db/dexie';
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
import { cn, formatDurationShort, formatTimeRange } from '@/lib/utils';
import type { Priority, Tag, TimeSession, TimerMode } from '@/types/models';

export interface TaskDetailDrawerProps {
  taskId: string;
  userId: string;
  tags: Tag[];
  onClose: () => void;
  onNotify: (message: string) => void;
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

  const [sessionDate, setSessionDate] = useState(() =>
    format(new Date(), 'yyyy-MM-dd'),
  );
  const [sessionStart, setSessionStart] = useState('09:00');
  const [sessionEnd, setSessionEnd] = useState('09:30');
  const [sessionMode, setSessionMode] = useState<TimerMode>('stopwatch');

  const task = useLiveQuery(async () => {
    const t = await db.tasks.get(taskId);
    return t && t.user_id === userId && t.deleted_at === null ? t : undefined;
  }, [taskId, userId]);

  const sessions = useLiveQuery(
    async () => (await listSessionsByTask(taskId, db)).filter(s => s.user_id === userId),
    [taskId, userId],
    [] as TimeSession[],
  );

  const [titleDraft, setTitleDraft] = useState('');
  const [notesDraft, setNotesDraft] = useState('');

  useEffect(() => {
    if (task) {
      setTitleDraft(task.title);
      setNotesDraft(task.notes ?? '');
      setSessionDate(task.logical_date);
    }
  }, [task]);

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

  const handleTargetMinutesChange = async (minutesStr: string) => {
    const num = Number(minutesStr);
    if (!minutesStr.trim() || Number.isNaN(num) || num <= 0) {
      await updateTask(task.id, { target_duration_sec: null }, db);
    } else {
      await updateTask(
        task.id,
        { target_duration_sec: Math.round(num * 60) },
        db,
      );
    }
  };

  const handleAddSubtask = async () => {
    const trimmed = newSubtaskTitle.trim();
    if (!trimmed) return;
    await addSubtask(task.id, trimmed, db);
    setNewSubtaskTitle('');
  };

  const handleSaveManualSession = async () => {
    const startDt = combineLocalDateTime(sessionDate, sessionStart);
    const endDt = combineLocalDateTime(sessionDate, sessionEnd);
    if (!isValidSessionRange(startDt, endDt) || format(startDt, 'yyyy-MM-dd') !== sessionDate || format(endDt, 'yyyy-MM-dd') !== sessionDate) {
      onNotify('Giờ kết thúc phải sau giờ bắt đầu');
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
      if (!saved.length) { onNotify('Phiên làm việc không hợp lệ'); return; }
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
      if (!saved.length) { onNotify('Phiên làm việc không hợp lệ'); return; }
      onNotify('Đã thêm phiên thủ công');
    }
    setShowAddSession(false);
    } catch (error) { onNotify(error instanceof Error ? error.message : 'Phiên làm việc không hợp lệ'); }
  };

  const beginEditSession = (s: TimeSession) => {
    if (!s.ended_at) return;
    const startLocal = toLocalDateAndTime(s.started_at);
    const endLocal = toLocalDateAndTime(s.ended_at);
    setSessionDate(startLocal.date);
    setSessionStart(startLocal.time);
    setSessionEnd(endLocal.time);
    setSessionMode(s.mode);
    setEditingSessionId(s.id);
    setShowAddSession(true);
  };

  const handleDeleteTask = async () => {
    await pauseTimer({ taskId: task.id, now: new Date(), database: db });
    await softDeleteTask(task.id, db);
    onNotify('Đã xóa task');
    onClose();
  };

  const targetMinutes =
    task.target_duration_sec !== null
      ? Math.round(task.target_duration_sec / 60)
      : '';

  return (
    <>
      <button
        type="button"
        aria-label="Close task details"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-black/40 border-0"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Chi tiết Task"
        className="task-drawer fixed z-50 right-0 bottom-0 lg:top-0 w-full lg:w-[380px] h-[90dvh] lg:h-dvh bg-[var(--canvas)] border-t lg:border-t-0 lg:border-l border-[var(--border)] rounded-t-2xl lg:rounded-none shadow-2xl flex flex-col"
      >
        <div className="lg:hidden flex justify-center pt-2 pb-0.5 shrink-0">
          <span className="w-9 h-1 rounded-full bg-[var(--border)]" />
        </div>
        <div className="h-12 px-4 flex items-center justify-between border-b border-[var(--border)] shrink-0">
          <span className="text-xs font-semibold">Chi tiết Task</span>
          <button
            type="button"
            aria-label="Close details"
            onClick={onClose}
            className="w-7 h-7 rounded-md grid place-items-center text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]"
          >
            <X size={16} />
          </button>
        </div>

        {/* Tabs */}
        <div className="h-10 px-4 flex items-center gap-5 border-b border-[var(--border)] shrink-0">
          {(['Details', 'Sessions'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn(
                'relative h-full text-xs flex items-center gap-1.5',
                tab === t
                  ? 'text-[var(--text)] font-medium'
                  : 'text-[var(--faint)] hover:text-[var(--text)]',
              )}
            >
              <span>{t === 'Details' ? 'Chi tiết' : 'Phiên làm việc'}</span>
              {t === 'Sessions' && (
                <span className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[10px] tabnums">
                  {sessions.length}
                </span>
              )}
              {tab === t && (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--indigo)]" />
              )}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          {tab === 'Details' ? (
            <div className="space-y-4">
              {/* Title + complete checkbox */}
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  aria-label="Toggle task complete"
                  onClick={() => void handleToggleComplete()}
                  className={cn(
                    'w-5 h-5 rounded-full border grid place-items-center shrink-0',
                    isCompleted
                      ? 'bg-[var(--green)] border-[var(--green)] text-white'
                      : 'border-[var(--faint)]',
                  )}
                >
                  {isCompleted && <Check size={12} />}
                </button>
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={() => {
                    const trimmed = titleDraft.trim();
                    if (trimmed && trimmed !== task.title) {
                      void updateTask(task.id, { title: trimmed }, db);
                    }
                  }}
                  className="flex-1 bg-transparent border-0 outline-none text-sm font-semibold text-[var(--text)]"
                />
              </div>

              {titleDraft.length > 35 && (
                <p aria-hidden="true" className="lg:hidden text-sm text-[var(--muted-text)] break-words">{titleDraft}</p>
              )}

              {/* Notes */}
              <div>
                <label className="block text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase mb-1.5">
                  Ghi chú
                </label>
                <textarea
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  onBlur={() => {
                    const nextNotes = notesDraft.trim() || null;
                    if (nextNotes !== task.notes) {
                      void updateTask(task.id, { notes: nextNotes }, db);
                    }
                  }}
                  placeholder="Thêm ghi chú..."
                  rows={3}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--indigo)] resize-y"
                />
              </div>

              {/* Priority */}
              <div>
                <label className="block text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase mb-1.5">
                  Độ ưu tiên
                </label>
                <select
                  value={task.priority}
                  onChange={(e) =>
                    void updateTask(
                      task.id,
                      { priority: e.target.value as Priority },
                      db,
                    )
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] outline-none"
                >
                  <option value="none">Không có</option>
                  <option value="low">Thấp</option>
                  <option value="medium">Trung bình</option>
                  <option value="high">Cao</option>
                </select>
              </div>

              {/* Multi-Tags */}
              <div>
                <label className="block text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase mb-1.5">
                  Tags
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {tags.map((tag) => {
                    const picked = task.tag_ids.includes(tag.id);
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        onClick={() => void handleToggleTag(tag.id)}
                        className={cn(
                          'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs transition-colors',
                          picked
                            ? 'border-[var(--indigo)] bg-[var(--surface-2)] text-[var(--text)]'
                            : 'border-[var(--border)] text-[var(--muted-text)] hover:text-[var(--text)]',
                        )}
                      >
                        <span
                          className="w-2 h-2 rounded-full"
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
                  <label className="block text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase mb-1.5">
                    Mục tiêu (phút)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={targetMinutes}
                    placeholder="0"
                    onChange={(e) =>
                      void handleTargetMinutesChange(e.target.value)
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabnums outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase mb-1.5">
                    Giờ hẹn / Deadline
                  </label>
                  <input
                    type="time"
                    value={task.scheduled_time ?? ''}
                    onChange={(e) =>
                      void updateTask(
                        task.id,
                        { scheduled_time: e.target.value || null },
                        db,
                      )
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabnums outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between py-1">
                <span className="text-xs text-[var(--muted-text)]">
                  Đánh dấu là Deadline
                </span>
                <button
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
                  className={cn(
                    'w-9 h-5 rounded-full p-0.5 transition-colors border',
                    task.is_deadline
                      ? 'bg-[var(--rose)] border-[var(--rose)]'
                      : 'bg-[var(--surface-2)] border-[var(--border)]',
                  )}
                >
                  <span
                    className={cn(
                      'block w-3.5 h-3.5 rounded-full bg-white transition-transform',
                      task.is_deadline && 'translate-x-4',
                    )}
                  />
                </button>
              </div>

              {/* Subtasks */}
              <div className="pt-2 border-t border-[var(--border)]">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold">
                    Subtasks ({task.subtasks.filter((s) => s.completed).length}/
                    {task.subtasks.length})
                  </span>
                </div>

                <div className="space-y-1.5 mb-2.5">
                  {task.subtasks.map((sub) => (
                    <div
                      key={sub.id}
                      className="flex items-center gap-2 py-1 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => void toggleSubtask(task.id, sub.id, db)}
                        className={cn(
                          'w-4 h-4 rounded border grid place-items-center shrink-0',
                          sub.completed
                            ? 'bg-[var(--green)] border-[var(--green)] text-white'
                            : 'border-[var(--faint)]',
                        )}
                      >
                        {sub.completed && <Check size={10} />}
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
                        aria-label={`Delete subtask ${sub.title}`}
                        onClick={() => void removeSubtask(task.id, sub.id, db)}
                        className="text-[var(--faint)] hover:text-[var(--rose)] p-1"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newSubtaskTitle}
                    onChange={(e) => setNewSubtaskTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleAddSubtask();
                      }
                    }}
                    placeholder="Thêm subtask..."
                    className="flex-1 h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs outline-none"
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleAddSubtask()}
                    disabled={!newSubtaskTitle.trim()}
                  >
                    <Plus size={13} />
                  </Button>
                </div>

                <p className="mt-2 text-[11px] text-[var(--faint)]">
                  Hoàn thành 100% subtask không tự động hoàn thành task cha.
                </p>
              </div>

              {/* Footer Delete */}
              <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => void handleDeleteTask()}
                  className="inline-flex items-center gap-1.5 text-xs text-[var(--rose)] hover:underline"
                >
                  <Trash2 size={13} />
                  <span>Xóa task</span>
                </button>
                <span className="text-[11px] text-[var(--faint)]">
                  Lưu tự động vào IndexedDB
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase">
                  Lịch sử phiên
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditingSessionId(null);
                    setShowAddSession((s) => !s);
                  }}
                >
                  <Plus size={13} />
                  <span>Thêm phiên</span>
                </Button>
              </div>

              {showAddSession && (
                <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] space-y-2.5">
                  <div className="text-xs font-medium">
                    {editingSessionId ? 'Sửa phiên' : 'Thêm phiên thủ công'}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      value={sessionDate}
                      onChange={(e) => setSessionDate(e.target.value)}
                      className="h-8 px-2 rounded border border-[var(--border)] bg-[var(--canvas)] text-xs"
                    />
                    <select
                      value={sessionMode}
                      onChange={(e) =>
                        setSessionMode(e.target.value as TimerMode)
                      }
                      className="h-8 px-2 rounded border border-[var(--border)] bg-[var(--canvas)] text-xs"
                    >
                      <option value="stopwatch">Stopwatch</option>
                      <option value="pomodoro">Pomodoro</option>
                    </select>
                    <input
                      type="time"
                      value={sessionStart}
                      onChange={(e) => setSessionStart(e.target.value)}
                      className="h-8 px-2 rounded border border-[var(--border)] bg-[var(--canvas)] text-xs tabnums"
                    />
                    <input
                      type="time"
                      value={sessionEnd}
                      onChange={(e) => setSessionEnd(e.target.value)}
                      className="h-8 px-2 rounded border border-[var(--border)] bg-[var(--canvas)] text-xs tabnums"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setShowAddSession(false);
                        setEditingSessionId(null);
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
                <div className="py-8 text-center text-xs text-[var(--faint)]">
                  Chưa có phiên nào được ghi nhận.
                </div>
              ) : (
                <div className="divide-y divide-[var(--border)]">
                  {sessions.map((s) => (
                    <div
                      key={s.id}
                      className="py-2.5 flex items-center gap-2.5 text-xs"
                    >
                      <div className="w-7 h-7 rounded-md bg-[var(--surface-2)] grid place-items-center text-[var(--muted-text)] shrink-0">
                        <Clock3 size={13} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-medium tabnums">
                          {formatTimeRange(s.started_at, s.ended_at)}
                        </div>
                        <div className="text-[11px] text-[var(--faint)] capitalize">
                          {s.mode}
                          {s.is_manual ? ' · Manual' : ''} · {s.logical_date}
                        </div>
                      </div>
                      <strong className="text-xs tabnums text-[var(--muted-text)]">
                        {s.ended_at
                          ? formatDurationShort(s.duration_sec)
                          : 'Live'}
                      </strong>
                      {s.ended_at && (
                        <>
                          <button
                            type="button"
                            aria-label="Edit session"
                            onClick={() => beginEditSession(s)}
                            className="p-1 text-[var(--faint)] hover:text-[var(--text)]"
                          >
                            <Pencil size={12} />
                          </button>
                          <button
                            type="button"
                            aria-label="Delete session"
                            onClick={() => void softDeleteSession(s.id, db)}
                            className="p-1 text-[var(--faint)] hover:text-[var(--rose)]"
                          >
                            <Trash2 size={12} />
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
