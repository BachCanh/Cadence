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
import { useMemo, useRef, useState, type RefObject } from 'react';
import { db } from '@/db/dexie';
import { updateUserSettings } from '@/db/repositories/settingsRepo';
import { createTask } from '@/db/repositories/taskRepo';
import { parseTaskInput, type ParsedTokenType } from '@/engines/smartParser';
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
  onTaskCreated?: () => void;
}

const DURATION_PRESETS = [
  { label: '15m', text: '15m' },
  { label: '30m', text: '30m' },
  { label: '45m', text: '45m' },
  { label: '1h', text: '1h' },
  { label: '2h', text: '2h' },
] as const;

export function SmartQuickAdd({
  userId,
  logicalDate,
  tags,
  voiceLang,
  isOnline,
  inputRef: externalRef,
  onTaskCreated,
}: SmartQuickAddProps) {
  const [input, setInput] = useState('');
  const [dismissedTypes, setDismissedTypes] = useState<Set<ParsedTokenType>>(
    new Set(),
  );
  const [dismissedTags, setDismissedTags] = useState<Set<string>>(new Set());
  const internalRef = useRef<HTMLInputElement>(null);
  const inputRef = externalRef ?? internalRef;

  const { isListening, disabledReason, toggleListening, stopListening } =
    useVoiceInput({
      lang: voiceLang,
      isOnline,
      onTranscript: (text) => {
        setInput(text);
      },
    });

  const parsed = useMemo(() => parseTaskInput(input, tags), [input, tags]);

  const effectiveDuration = dismissedTypes.has('duration')
    ? null
    : parsed.target_duration_sec;
  const effectiveTime =
    dismissedTypes.has('time') && dismissedTypes.has('deadline')
      ? null
      : parsed.is_deadline && dismissedTypes.has('deadline')
        ? null
        : !parsed.is_deadline && dismissedTypes.has('time')
          ? null
          : parsed.scheduled_time;
  const effectiveIsDeadline = effectiveTime !== null ? parsed.is_deadline : false;
  const effectivePriority = dismissedTypes.has('priority')
    ? 'none'
    : parsed.priority;
  const effectiveTagIds = parsed.tag_ids.filter(
    (_, idx) => !dismissedTags.has(parsed.matched_tag_names[idx] ?? ''),
  );

  const hasVisibleChips =
    effectiveDuration !== null ||
    effectiveTime !== null ||
    effectivePriority !== 'none' ||
    parsed.matched_tag_names.some((name) => !dismissedTags.has(name));

  const handleSubmit = async () => {
    if (isListening) {
      stopListening();
    }
    const fallbackTitle = input.trim();
    const finalTitle = parsed.title.trim() || fallbackTitle;
    if (!finalTitle) return;

    await createTask(
      userId,
      {
        logical_date: logicalDate,
        title: finalTitle,
        target_duration_sec: effectiveDuration,
        scheduled_time: effectiveTime,
        is_deadline: effectiveIsDeadline,
        priority: effectivePriority,
        tag_ids: effectiveTagIds,
      },
      db,
    );

    setInput('');
    setDismissedTypes(new Set());
    setDismissedTags(new Set());
    onTaskCreated?.();
  };

  const handleToggleVoiceLang = () => {
    const nextLang: VoiceLang = voiceLang === 'vi-VN' ? 'en-US' : 'vi-VN';
    void updateUserSettings(userId, { voice_lang: nextLang }, db);
  };

  const appendPreset = (presetText: string) => {
    setDismissedTypes((prev) => {
      const next = new Set(prev);
      next.delete('duration');
      return next;
    });
    setInput((prev) => (prev.trim() ? `${prev.trim()} ${presetText}` : presetText));
    inputRef.current?.focus();
  };

  return (
    <section className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 transition-colors focus-within:border-[var(--indigo)]/60">
      <div className="min-h-[50px] flex items-center gap-2">
        <Plus size={18} className="text-[var(--indigo)] shrink-0" />
        <input
          ref={inputRef}
          type="text"
          aria-label="Add a task"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            if (!e.target.value.trim()) {
              setDismissedTypes(new Set());
              setDismissedTags(new Set());
            }
          }}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.nativeEvent.isComposing &&
              e.keyCode !== 229
            ) {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          placeholder='Thêm task nhanh... vd "30 phút leetcode lúc 20:00 #Study"'
          className="flex-1 min-w-0 bg-transparent border-0 outline-none text-sm text-[var(--text)] placeholder:text-[var(--faint)]"
        />

        <button
          type="button"
          onClick={handleToggleVoiceLang}
          className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--surface-2)] text-[10px] font-medium text-[var(--muted-text)] hover:text-[var(--text)] shrink-0"
          title={`Ngôn ngữ Voice: ${voiceLang}`}
        >
          {voiceLang === 'vi-VN' ? 'VI' : 'EN'}
        </button>

        <button
          type="button"
          disabled={disabledReason !== null}
          onClick={toggleListening}
          aria-label="Voice input"
          title={
            disabledReason ??
            (isListening ? 'Dừng thu âm' : `Nhập giọng nói (${voiceLang})`)
          }
          className={cn(
            'w-7 h-7 rounded-md grid place-items-center shrink-0 transition-colors',
            disabledReason !== null
              ? 'text-[var(--faint)] opacity-45 cursor-not-allowed'
              : isListening
                ? 'bg-[var(--rose)]/15 text-[var(--rose)] animate-pulse'
                : 'text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]',
          )}
        >
          <Mic size={15} />
        </button>

        <button
          type="button"
          aria-label="Add task"
          onClick={() => void handleSubmit()}
          disabled={!input.trim()}
          className="w-7 h-7 rounded-md bg-[var(--indigo)] text-white grid place-items-center disabled:opacity-40 hover:brightness-110 shrink-0"
        >
          <ArrowRight size={15} />
        </button>
      </div>

      {hasVisibleChips && (
        <div className="border-t border-[var(--border)] py-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[9px] font-bold tracking-wider text-[var(--faint)] mr-1 uppercase">
            Smart Parse
          </span>

          {effectiveDuration !== null && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--indigo)]/15 text-[var(--indigo)] text-[11px]">
              <Clock3 size={11} />
              <span>{formatDurationShort(effectiveDuration)}</span>
              <button
                type="button"
                aria-label="Remove duration"
                onClick={() =>
                  setDismissedTypes((prev) => new Set(prev).add('duration'))
                }
                className="hover:opacity-75"
              >
                <X size={11} />
              </button>
            </span>
          )}

          {effectiveTime !== null && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] ${
                effectiveIsDeadline
                  ? 'bg-[var(--amber)]/15 text-[var(--amber)]'
                  : 'bg-[var(--indigo)]/15 text-[var(--indigo)]'
              }`}
            >
              <AlarmClock size={11} />
              <span>
                {effectiveIsDeadline ? 'Deadline ' : ''}
                {effectiveTime}
              </span>
              <button
                type="button"
                aria-label="Remove scheduled time"
                onClick={() =>
                  setDismissedTypes((prev) => {
                    const next = new Set(prev);
                    next.add(effectiveIsDeadline ? 'deadline' : 'time');
                    return next;
                  })
                }
                className="hover:opacity-75"
              >
                <X size={11} />
              </button>
            </span>
          )}

          {effectivePriority !== 'none' && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--rose)]/15 text-[var(--rose)] text-[11px]">
              <Flag size={11} />
              <span className="capitalize">{effectivePriority}</span>
              <button
                type="button"
                aria-label="Remove priority"
                onClick={() =>
                  setDismissedTypes((prev) => new Set(prev).add('priority'))
                }
                className="hover:opacity-75"
              >
                <X size={11} />
              </button>
            </span>
          )}

          {parsed.matched_tag_names
            .filter((name) => !dismissedTags.has(name))
            .map((name) => (
              <span
                key={name}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--border)] text-[var(--muted-text)] text-[11px]"
              >
                <TagIcon size={11} />
                <span>#{name}</span>
                <button
                  type="button"
                  aria-label={`Remove tag ${name}`}
                  onClick={() =>
                    setDismissedTags((prev) => new Set(prev).add(name))
                  }
                  className="hover:text-[var(--text)]"
                >
                  <X size={11} />
                </button>
              </span>
            ))}
        </div>
      )}

      <div className="border-t border-[var(--border)] py-1.5 flex items-center gap-1.5 overflow-x-auto">
        <span className="text-[9px] font-bold tracking-wider text-[var(--faint)] mr-1 uppercase shrink-0">
          Quick Set
        </span>
        {DURATION_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => appendPreset(preset.text)}
            className="px-2 py-0.5 rounded border border-[var(--border)] text-[11px] text-[var(--muted-text)] hover:border-[var(--indigo)] hover:text-[var(--text)] shrink-0"
          >
            {preset.label}
          </button>
        ))}
      </div>
    </section>
  );
}
