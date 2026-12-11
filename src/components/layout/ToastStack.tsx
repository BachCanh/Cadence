import { CheckCircle2, Info, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { LiquidGlassSurface } from '@/components/ui/LiquidGlassSurface';
import { CADENCE_EASE } from '@/components/ui/MotionPrimitives';
import type { AppToast } from '@/hooks/useRuntimeTicker';
import { cn } from '@/lib/utils';

export interface ToastStackProps {
  toasts: AppToast[];
  onDismiss: (id: string) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  const visibleToasts = toasts.slice(-3);

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed z-[80] top-[calc(4.15rem+env(safe-area-inset-top))] lg:top-auto lg:bottom-24 left-1/2 -translate-x-1/2 flex flex-col gap-2 w-[min(94vw,420px)] pointer-events-none"
    >
      <AnimatePresence initial={false}>
        {visibleToasts.map((toast) => (
          <m.div
            key={toast.id}
            layout
            initial={{ opacity: 0, y: -10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96, transition: { duration: 0.15, ease: CADENCE_EASE.exit } }}
            transition={{ duration: 0.22, ease: CADENCE_EASE.outExpo }}
            className="pointer-events-auto"
          >
            <LiquidGlassSurface
              variant="pill"
              refractionScale={11}
              className="group overflow-hidden"
            >
              <div className="w-full flex items-center gap-2.5 pl-4 pr-1.5 py-2 text-xs">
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
                    className="min-h-9 px-3 rounded-full bg-[var(--primary)] text-[var(--primary-ink)] font-semibold text-xs hover:brightness-110 active:scale-[0.97] transition-transform shrink-0"
                  >
                    {toast.action.label}
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Đóng thông báo"
                  onClick={() => onDismiss(toast.id)}
                  className="min-h-10 min-w-10 grid place-items-center rounded-full text-[var(--faint)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] active:scale-[0.95] transition-colors shrink-0"
                >
                  <X size={15} />
                </button>
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute bottom-0 left-4 right-4 h-[2px] cadence-toast-drain opacity-65 rounded-full',
                    toast.tone === 'success'
                      ? 'bg-[var(--green)]'
                      : toast.tone === 'warning'
                        ? 'bg-[var(--amber)]'
                        : 'bg-[var(--primary)]',
                  )}
                />
              </div>
            </LiquidGlassSurface>
          </m.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
