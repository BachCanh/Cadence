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
    <div className="toast-stack fixed z-50 bottom-[calc(9.5rem+env(safe-area-inset-bottom))] lg:bottom-20 left-1/2 -translate-x-1/2 flex flex-col gap-2 w-[min(92vw,420px)] pointer-events-none">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xl text-xs"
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
                  : 'text-[var(--indigo)]',
              )}
            />
          )}
          <span className="flex-1 text-[var(--text)]">{toast.message}</span>
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                void toast.action?.onClick();
                onDismiss(toast.id);
              }}
              className="px-2.5 py-1 rounded-md bg-[var(--amber)] text-white font-medium text-[11px] hover:brightness-110 shrink-0"
            >
              {toast.action.label}
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => onDismiss(toast.id)}
            className="text-[var(--faint)] hover:text-[var(--text)] p-0.5"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
