import {
  AlarmClock,
  ArrowRight,
  Clock3,
  Flag,
  Mic,
  Plus,
  Tag as TagIcon,
  X,
} from 'lucide-react';
import { AnimatePresence, m, type PanInfo } from 'motion/react';
import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { CADENCE_EASE, VoiceWaveform } from '@/components/ui/MotionPrimitives';
import { db } from '@/db/dexie';
import { updateUserSettings } from '@/db/repositories/settingsRepo';
import { createTask } from '@/db/repositories/taskRepo';
import { parseTaskInput, removePreviewToken } from '@/engines/smartParser';
import { useVoiceInput } from '@/hooks/useVoiceInput';
import { cn, formatDurationShort } from '@/lib/utils';
import type { Tag, VoiceLang } from '@/types/models';

export interface SmartQuickAddProps {
  userId: string;
  logicalDate: string;
  tags: Tag[];
  voiceLang: VoiceLang;
  isOnline: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  variant?: 'inline' | 'sheet';
  onClose?: () => void;
  onTaskCreated?: () => void;
}

const DURATION_PRESETS = [
  { label: '15p', text: '15m' },
  { label: '30p', text: '30m' },
  { label: '45p', text: '45m' },
  { label: '1h', text: '1h' },
  { label: '2h', text: '2h' },
] as const;

const SYNTAX_HINTS = [
  { label: '30p', snippet: '30m' },
  { label: '20:00', snippet: '20:00' },
  { label: 'trước 18:00', snippet: 'trước 18:00' },
  { label: '!high', snippet: '!high' },
  { label: '#tag', snippet: '#' },
] as const;

export function SmartQuickAdd({
  userId,
  logicalDate,
  tags,
  voiceLang,
  isOnline,
  inputRef: externalRef,
  variant = 'inline',
  onClose,
  onTaskCreated,
}: SmartQuickAddProps) {
  const [input, setInput] = useState('');
  const voiceStatusId = useId();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const internalRef = useRef<HTMLInputElement>(null);
  const inputRef = externalRef ?? internalRef;

  const {
    isListening,
    isStarting,
    status,
    errorCode,
    errorMessage,
    disabledReason,
    toggleListening,
    stopListening,
  } = useVoiceInput({
    lang: voiceLang,
    isOnline,
    onTranscript: (text) => {
      setInput(text);
    },
  });

  useEffect(() => {
    if (variant !== 'sheet') return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 60);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [variant, onClose, inputRef]);

  const parsed = useMemo(() => parseTaskInput(input, tags), [input, tags]);

  const effectiveDuration = parsed.target_duration_sec;
  const effectiveTime = parsed.scheduled_time;
  const effectiveIsDeadline = parsed.is_deadline;
  const effectivePriority = parsed.priority;
  const effectiveTagIds = parsed.tag_ids;
  const hasVisibleChips = parsed.tokens.length > 0;

  const handleSubmit = async () => {
    if (submittingRef.current) return;
    if (isListening || isStarting) {
      stopListening(true);
    }
    const draft = input;
    const finalTitle = parsed.title.trim() || draft.trim();
    if (!finalTitle) return;

    const taskPayload = {
      logical_date: logicalDate,
      title: finalTitle,
      target_duration_sec: effectiveDuration,
      scheduled_time: effectiveTime,
      is_deadline: effectiveIsDeadline,
      priority: effectivePriority,
      tag_ids: effectiveTagIds,
    };

    submittingRef.current = true;
    setIsSubmitting(true);
    setInput('');

    try {
      await createTask(userId, taskPayload, db);
      onTaskCreated?.();
      if (variant === 'sheet') {
        onClose?.();
      }
    } catch (error) {
      console.error('Failed to create task:', error);
      setInput((prev) => prev || draft);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleToggleVoiceLang = () => {
    const nextLang: VoiceLang = voiceLang === 'vi-VN' ? 'en-US' : 'vi-VN';
    void updateUserSettings(userId, { voice_lang: nextLang }, db);
  };

  const appendPreset = (presetText: string) => {
    setInput((prev) => `${removePreviewToken(prev, 'duration')} ${presetText}`.trim());
    inputRef.current?.focus();
  };

  const appendSyntaxHint = (snippet: string) => {
    setInput((prev) => {
      const trimmed = prev.trimEnd();
      if (!trimmed) return snippet === '#' ? '#' : `${snippet} `;
      return `${trimmed} ${snippet === '#' ? '#' : snippet}`;
    });
    inputRef.current?.focus();
  };

  const showVoiceStatus =
    disabledReason !== null ||
    errorMessage !== null ||
    status === 'starting' ||
    status === 'listening' ||
    status === 'stopped';

  const card = (
    <section
      className={cn(
        'rounded-2xl border border-[var(--border)] bg-[var(--surface)] cadence-glass-panel transition-colors focus-within:border-[var(--primary)]/70',
        variant === 'inline'
          ? 'mb-6 px-3.5'
          : 'w-full rounded-b-none rounded-t-[22px] border-x-0 border-b-0 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-12px_32px_rgba(14,13,11,0.2)] dark:shadow-[0_-14px_36px_rgba(0,0,0,0.55)]',
      )}
    >
      {variant === 'sheet' && (
        <>
          <div className="flex justify-center pt-0.5 pb-2 cursor-grab active:cursor-grabbing" aria-hidden="true">
            <span className="w-9 h-1 rounded-full bg-[var(--border)]" />
          </div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-[var(--muted-text)]">
              Thêm việc mới
            </span>
            <button
              type="button"
              aria-label="Đóng khung thêm việc"
              onClick={onClose}
              className="min-h-11 min-w-11 -mr-2 rounded-xl grid place-items-center text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]"
            >
              <X size={18} />
            </button>
          </div>
        </>
      )}

      <div className="min-h-[52px] flex items-center gap-2">
        <Plus size={18} className="hidden lg:block text-[var(--primary)] shrink-0" />
        <input
          ref={inputRef}
          type="text"
          aria-label="Nhập tên việc cần làm"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.nativeEvent.isComposing &&
              e.keyCode !== 229
            ) {
              e.preventDefault();
              if (submittingRef.current) return;
              void handleSubmit();
            }
          }}
          placeholder='Thêm việc... vd "30p leetcode 20:00"'
          className="flex-1 min-w-0 min-h-11 bg-transparent border-0 outline-none text-sm text-[var(--text)] placeholder:text-[var(--faint)]"
        />

        <button
          type="button"
          onClick={handleToggleVoiceLang}
          aria-label={`Đổi ngôn ngữ giọng nói (hiện tại ${voiceLang === 'vi-VN' ? 'Tiếng Việt' : 'Tiếng Anh'})`}
          className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 px-2.5 rounded-xl lg:rounded-md border border-[var(--border)] bg-[var(--surface-2)] text-xs font-semibold text-[var(--text)] shrink-0"
        >
          {voiceLang === 'vi-VN' ? 'VI' : 'EN'}
        </button>

        <button
          type="button"
          disabled={disabledReason !== null}
          onClick={toggleListening}
          aria-label={isListening ? 'Dừng thu âm' : 'Nhập bằng giọng nói'}
          aria-pressed={isListening || isStarting}
          aria-busy={isStarting}
          aria-describedby={voiceStatusId}
          title={
            disabledReason ??
            (isListening ? 'Dừng thu âm' : `Nhập giọng nói (${voiceLang})`)
          }
          className={cn(
            'min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 rounded-xl lg:rounded-md grid place-items-center shrink-0 transition-colors border',
            disabledReason !== null
              ? 'border-[var(--border)] text-[var(--faint)] opacity-50 cursor-not-allowed'
              : isListening
                ? 'border-[var(--rose)] bg-[var(--rose)] text-[var(--rose-ink)] animate-pulse'
                : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--primary)]',
          )}
        >
          <Mic size={17} />
        </button>

        <button
          type="button"
          aria-label="Thêm việc"
          aria-busy={isSubmitting}
          onClick={() => void handleSubmit()}
          disabled={isSubmitting || !input.trim()}
          className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 rounded-xl lg:rounded-md bg-[var(--primary)] text-[var(--primary-ink)] grid place-items-center disabled:opacity-40 hover:brightness-110 shrink-0 active:scale-[0.97]"
        >
          <ArrowRight size={17} />
        </button>
      </div>

      {showVoiceStatus && (
        <div
          id={voiceStatusId}
          data-testid="voice-status"
          role="status"
          aria-live="polite"
          className={cn(
            'py-1.5 text-xs leading-relaxed space-y-1.5',
            errorMessage ? 'text-[var(--rose)]' : 'text-[var(--muted-text)]',
          )}
        >
          <p className="flex items-center gap-2">
            {isListening && <VoiceWaveform />}
            <span>
              {disabledReason ??
                errorMessage ??
                (isStarting
                  ? 'Đang kết nối micro… Chờ trình duyệt bật nhận giọng nói.'
                  : isListening
                    ? 'Đang nghe. Hãy nói; chạm micro để dừng.'
                    : 'Đã dừng nghe. Bạn có thể sửa nội dung rồi thêm việc.')}
            </span>
          </p>
          {(errorCode === 'service-aborted' || errorCode === 'aborted' || errorCode === 'start-failed') && (
            <button
              type="button"
              onClick={() => inputRef.current?.focus()}
              className="inline-flex items-center min-h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] font-medium hover:border-[var(--primary)]"
            >
              Mở bàn phím để dùng micro bàn phím
            </button>
          )}
        </div>
      )}

      <AnimatePresence initial={false}>
        {hasVisibleChips && (
          <m.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: CADENCE_EASE.outExpo }}
            className="border-t border-[var(--border)] py-2 flex flex-wrap items-center gap-1.5"
          >
            <span className="text-[11px] font-semibold text-[var(--muted-text)] mr-1">
              Đã nhận diện:
            </span>

            {effectiveDuration !== null && (
              <m.span
                initial={{ opacity: 0, scale: 0.88 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.16, ease: CADENCE_EASE.outExpo }}
                className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-0.5 rounded-full bg-[var(--primary)]/12 text-[var(--primary)] text-xs font-medium"
              >
                <Clock3 size={12} />
                <span className="tabnums">{formatDurationShort(effectiveDuration)}</span>
                <button
                  type="button"
                  aria-label="Bỏ thời lượng"
                  onClick={() =>
                    setInput((prev) => removePreviewToken(prev, 'duration'))
                  }
                  className="min-h-7 min-w-7 rounded-full grid place-items-center hover:bg-[var(--primary)]/15"
                >
                  <X size={12} />
                </button>
              </m.span>
            )}

            {effectiveTime !== null && (
              <m.span
                initial={{ opacity: 0, scale: 0.88 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.16, ease: CADENCE_EASE.outExpo }}
                className={cn(
                  'inline-flex items-center gap-1.5 pl-2.5 pr-1 py-0.5 rounded-full text-xs font-medium',
                  effectiveIsDeadline
                    ? 'bg-[var(--amber)]/15 text-[var(--amber)]'
                    : 'bg-[var(--primary)]/12 text-[var(--primary)]',
                )}
              >
                <AlarmClock size={12} />
                <span className="tabnums">
                  {effectiveIsDeadline ? 'Hạn ' : ''}
                  {effectiveTime}
                </span>
                <button
                  type="button"
                  aria-label="Bỏ giờ hẹn"
                  onClick={() =>
                    setInput((prev) => removePreviewToken(prev, 'time'))
                  }
                  className="min-h-7 min-w-7 rounded-full grid place-items-center hover:opacity-75"
                >
                  <X size={12} />
                </button>
              </m.span>
            )}

            {effectivePriority !== 'none' && (
              <m.span
                initial={{ opacity: 0, scale: 0.88 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.16, ease: CADENCE_EASE.outExpo }}
                className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-0.5 rounded-full bg-[var(--rose)]/12 text-[var(--rose)] text-xs font-medium"
              >
                <Flag size={12} />
                <span>
                  {effectivePriority === 'high'
                    ? 'Cao'
                    : effectivePriority === 'medium'
                      ? 'Trung bình'
                      : 'Thấp'}
                </span>
                <button
                  type="button"
                  aria-label="Bỏ độ ưu tiên"
                  onClick={() =>
                    setInput((prev) => removePreviewToken(prev, 'priority'))
                  }
                  className="min-h-7 min-w-7 rounded-full grid place-items-center hover:opacity-75"
                >
                  <X size={12} />
                </button>
              </m.span>
            )}

            {parsed.matched_tag_names.map((name) => (
              <m.span
                key={name}
                initial={{ opacity: 0, scale: 0.88 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.16, ease: CADENCE_EASE.outExpo }}
                className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text)] text-xs"
              >
                <TagIcon size={12} />
                <span>#{name}</span>
                <button
                  type="button"
                  aria-label={`Bỏ nhãn ${name}`}
                  onClick={() =>
                    setInput((prev) => removePreviewToken(prev, 'tag', name))
                  }
                  className="min-h-7 min-w-7 rounded-full grid place-items-center hover:text-[var(--rose)]"
                >
                  <X size={12} />
                </button>
              </m.span>
            ))}
          </m.div>
        )}
      </AnimatePresence>

      {/* Duration presets + Syntax hints when empty */}
      <div className="border-t border-[var(--border)] py-2 flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-medium text-[var(--muted-text)] mr-1 shrink-0">
          Thời lượng:
        </span>
        {DURATION_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => appendPreset(preset.text)}
            className="min-h-9 lg:min-h-7 px-3 lg:px-2.5 rounded-full border border-[var(--border)] bg-[var(--surface-2)] text-xs font-medium text-[var(--text)] hover:border-[var(--primary)] shrink-0"
          >
            {preset.label}
          </button>
        ))}

        {!input.trim() && (
          <div className="w-full flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-[var(--faint)]">
            <span>Gợi ý cú pháp:</span>
            {SYNTAX_HINTS.map((hint) => (
              <button
                key={hint.label}
                type="button"
                onClick={() => appendSyntaxHint(hint.snippet)}
                className="min-h-7 px-2 rounded-md border border-dashed border-[var(--border)] text-[11px] text-[var(--muted-text)] hover:border-[var(--primary)] hover:text-[var(--text)]"
              >
                {hint.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );

  if (variant === 'sheet') {
    const handleSheetDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
      if (info.offset.y > 85 || info.velocity.y > 480) {
        onClose?.();
      }
    };
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Thêm việc mới"
        className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end"
      >
        <m.button
          type="button"
          aria-label="Đóng"
          onClick={onClose}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="flex-1 bg-black/45 backdrop-blur-[2px] border-0"
        />
        <m.div
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%', transition: { duration: 0.19, ease: CADENCE_EASE.exit } }}
          transition={{ duration: 0.28, ease: CADENCE_EASE.outExpo }}
          drag="y"
          dragConstraints={{ top: 0 }}
          dragElastic={{ top: 0.04, bottom: 0.35 }}
          onDragEnd={handleSheetDragEnd}
          className="w-full touch-pan-x"
        >
          {card}
        </m.div>
      </div>
    );
  }

  return card;
}
