import { Keyboard, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { CADENCE_EASE } from '@/components/ui/MotionPrimitives';

export interface ShortcutHudModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: ReadonlyArray<{ keys: string[]; label: string }> = [
  { keys: ['N'], label: 'Tạo việc mới nhanh (Quick Add)' },
  { keys: ['Space'], label: 'Bắt đầu / Tạm dừng đồng hồ việc đang chọn' },
  { keys: ['F'], label: 'Mở chế độ Tập trung (Focus Mode)' },
  { keys: ['/'], label: 'Tìm kiếm việc hôm nay' },
  { keys: ['↑', '↓'], label: 'Di chuyển chọn việc trong danh sách' },
  { keys: ['Esc'], label: 'Đóng cửa sổ, ngăn kéo hoặc Focus Mode' },
  { keys: ['?'], label: 'Mở / Đóng bảng phím tắt này' },
];

export function ShortcutHudModal({ open, onClose }: ShortcutHudModalProps) {
  return (
    <AnimatePresence>
      {open && (
        <m.div
          key="shortcut-hud-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Phím tắt bàn phím"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.14 } }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-[70] px-4 bg-black/45 backdrop-blur-[2px] grid place-items-center"
        >
          <m.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6, transition: { duration: 0.14, ease: CADENCE_EASE.exit } }}
            transition={{ duration: 0.22, ease: CADENCE_EASE.outExpo }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[400px] rounded-2xl border border-[var(--border)] bg-[var(--surface)] cadence-glass-panel p-5 shadow-[0_14px_36px_rgba(14,13,11,0.22)] dark:shadow-[0_16px_42px_rgba(0,0,0,0.55)]"
          >
            <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[var(--border)]">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] grid place-items-center text-[var(--primary)]">
                  <Keyboard size={15} />
                </span>
                <h2 className="text-sm font-semibold">Phím tắt Cadence</h2>
              </div>
              <button
                type="button"
                aria-label="Đóng bảng phím tắt"
                onClick={onClose}
                className="min-h-8 min-w-8 rounded-lg grid place-items-center text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2">
              {SHORTCUTS.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between gap-3 py-1 text-xs"
                >
                  <span className="text-[var(--muted-text)]">{item.label}</span>
                  <span className="inline-flex items-center gap-1 shrink-0">
                    {item.keys.map((k) => (
                      <kbd
                        key={k}
                        className="min-w-6 h-6 px-1.5 rounded-md border border-[var(--border)] bg-[var(--surface-2)] text-[11px] font-semibold text-[var(--text)] grid place-items-center tabnums"
                      >
                        {k}
                      </kbd>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
