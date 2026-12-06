import { CheckCircle2, Info, X } from 'lucide-react';
import type { AppToast } from '@/hooks/useRuntimeTicker';
import { cn } from '@/lib/utils';

export interface ToastStackProps {
  toasts: AppToast[];
  onDismiss: (id: string) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed z-[80] top-[calc(3.75rem+env(safe-area-inset-top))] lg:top-auto lg:bottom-6 left-1/2 -translate-x-1/2 flex flex-col gap-2 w-[min(94vw,420px)] pointer-events-none"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto flex items-center gap-2.5 pl-3.5 pr-1.5 py-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[0_8px_24px_rgba(14,13,11,0.18)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.5)] text-xs"
        >
          {toast.tone === 'success' ? (
            <CheckCircle2 size={16} className="text-[var(--green)] shrink-0" />
          ) : (
            <Info
              size={16}
              className={cn(
                'shrink-0',
                toast.tone === 'warning'
                  ? 'text-[var(--amber)]'
                  : 'text-[var(--primary)]',
              )}
            />
          )}
          <span className="flex-1 text-[var(--text)] leading-snug">
            {toast.message}
          </span>
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                void toast.action?.onClick();
                onDismiss(toast.id);
              }}
              className="min-h-9 px-3 rounded-xl bg-[var(--primary)] text-[var(--primary-ink)] font-semibold text-xs hover:brightness-110 shrink-0"
            >
              {toast.action.label}
            </button>
          )}
          <button
            type="button"
            aria-label="Đóng thông báo"
            onClick={() => onDismiss(toast.id)}
            className="min-h-10 min-w-10 grid place-items-center rounded-xl text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] shrink-0"
          >
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}
