import { useLiveQuery } from '@/hooks/useForegroundLiveQuery';
import { ArrowDown, ArrowRight, Check, X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { db } from '@/db/dexie';
import {
  carryOverTasks,
  getCarryOverCandidates,
} from '@/engines/dayLifecycleEngine';
import { formatPreviousLogged } from '@/utils/format';

export interface CarryOverBannerProps {
  userId: string;
  logicalDate: string;
  onMoved?: (count: number) => void;
}

export function CarryOverBanner({
  userId,
  logicalDate,
  onMoved,
}: CarryOverBannerProps) {
  const [dismissedDate, setDismissedDate] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [deselectedIds, setDeselectedIds] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);

  const candidates = useLiveQuery(
    () => getCarryOverCandidates(userId, logicalDate, db),
    [userId, logicalDate],
  );

  if (
    !candidates ||
    candidates.tasks.length === 0 ||
    dismissedDate === logicalDate
  ) {
    return null;
  }

  const selectedIds = candidates.tasks
    .map((t) => t.id)
    .filter((id) => !deselectedIds.has(id));

  const toggleSelect = (taskId: string) => {
    setDeselectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) {
        next.delete(taskId);
      } else {
        next.add(taskId);
      }
      return next;
    });
  };

  const handleConfirmMove = async () => {
    if (selectedIds.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      const moved = await carryOverTasks(
        userId,
        selectedIds,
        logicalDate,
        new Date(),
        db,
      );
      setReviewOpen(false);
      setDeselectedIds(new Set());
      onMoved?.(moved.length);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mb-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 sm:gap-3">
        <div className="w-9 h-9 rounded-xl bg-[var(--surface-2)] text-[var(--primary)] grid place-items-center shrink-0">
          <ArrowDown size={16} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-[var(--text)]">
            {candidates.tasks.length} việc chưa xong từ {candidates.sourceDate}
          </div>
          <div className="text-[11px] text-[var(--muted-text)]">
            Chuyển sang hôm nay và giữ nguyên lịch sử ngày cũ
          </div>
        </div>
        <div className="flex items-center gap-1.5 w-full sm:w-auto justify-end shrink-0">
          <button
            type="button"
            onClick={() => setReviewOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 min-h-10 lg:min-h-8 px-3 rounded-xl bg-[var(--surface-2)] text-xs font-semibold text-[var(--primary)] hover:brightness-105 shrink-0"
          >
            <span>{reviewOpen ? 'Thu gọn' : 'Xem & chuyển'}</span>
            <ArrowRight size={14} />
          </button>
          <button
            type="button"
            aria-label="Ẩn thông báo việc chuyển tiếp"
            onClick={() => setDismissedDate(logicalDate)}
            className="min-h-10 min-w-10 lg:min-h-8 lg:min-w-8 rounded-xl grid place-items-center text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {reviewOpen && (
        <div className="mt-3 pt-3 border-t border-[var(--border)] space-y-2">
          {candidates.tasks.map((task) => {
            const checked = !deselectedIds.has(task.id);
            const prevLabel = formatPreviousLogged(task.previous_logged_sec);
            return (
              <button
                key={task.id}
                type="button"
                onClick={() => toggleSelect(task.id)}
                className="w-full min-h-11 flex items-center gap-3 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 hover:bg-[var(--surface-2)] text-left"
              >
                <span
                  className={`w-5 h-5 rounded-md border grid place-items-center shrink-0 ${
                    checked
                      ? 'bg-[var(--primary)] border-[var(--primary)] text-[var(--primary-ink)]'
                      : 'border-[var(--faint)]'
                  }`}
                >
                  {checked && <Check size={12} />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium truncate text-[var(--text)]">
                    {task.title}
                  </div>
                  {prevLabel && (
                    <div className="text-[11px] text-[var(--muted-text)]">
                      {prevLabel}
                    </div>
                  )}
                </div>
              </button>
            );
          })}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setReviewOpen(false)}
            >
              Hủy
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={selectedIds.length === 0 || submitting}
              onClick={() => void handleConfirmMove()}
            >
              Chuyển {selectedIds.length} việc sang hôm nay
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
