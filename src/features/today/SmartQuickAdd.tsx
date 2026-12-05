import {
  AlarmClock,
  ArrowRight,
  Clock3,
  ChevronDown,
  Flag,
  Mic,
  Plus,
  Tag as TagIcon,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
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
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [voiceAttempted, setVoiceAttempted] = useState(false);
  const [voiceEnded, setVoiceEnded] = useState(false);
  const wasListeningRef = useRef(false);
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

  useEffect(() => {
    if (wasListeningRef.current && !isListening) setVoiceEnded(true);
    wasListeningRef.current = isListening;
  }, [isListening]);

  const parsed = useMemo(() => parseTaskInput(input, tags), [input, tags]);

  const effectiveDuration = parsed.target_duration_sec;
  const effectiveTime = parsed.scheduled_time;
  const effectiveIsDeadline = parsed.is_deadline;
  const effectivePriority = parsed.priority;
  const effectiveTagIds = parsed.tag_ids;
  const hasVisibleChips = parsed.tokens.length > 0;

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
    onTaskCreated?.();
  };

  const handleToggleVoiceLang = () => {
    const nextLang: VoiceLang = voiceLang === 'vi-VN' ? 'en-US' : 'vi-VN';
    void updateUserSettings(userId, { voice_lang: nextLang }, db);
  };

  const appendPreset = (presetText: string) => {
    setInput((prev) => `${removePreviewToken(prev, 'duration')} ${presetText}`.trim());
    inputRef.current?.focus();
  };

  return (
    <section className={cn("quick-add mb-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 transition-colors focus-within:border-[var(--indigo)]/60", presetsOpen && "presets-open")}>
      <div className="min-h-[50px] flex items-center gap-2">
        <Plus size={18} className="text-[var(--indigo)] shrink-0" />
        <input
          ref={inputRef}
          type="text"
          aria-label="Add a task"
          onFocus={() => setPresetsOpen(true)}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);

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

        <button type="button" className="lg:hidden text-[var(--muted-text)]" aria-label="Tùy chọn thời lượng" aria-expanded={presetsOpen} onClick={() => setPresetsOpen(value => !value)}>
          <ChevronDown size={16} />
        </button>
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
          onClick={() => {
            setVoiceAttempted(true);
            setVoiceEnded(false);
            toggleListening();
          }}
          aria-label="Voice input"
          aria-pressed={isListening}
          aria-describedby="voice-status"
          title={
            disabledReason ??
            (isListening ? 'Dừng thu âm' : `Nhập giọng nói (${voiceLang})`)
          }
          className={cn(
            'voice-button w-7 h-7 rounded-md grid place-items-center shrink-0 transition-colors',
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

      <div id="voice-status" role="status" aria-live="polite" className={cn('voice-status', !isListening && !voiceAttempted && !disabledReason && 'voice-status-idle')}>
        {disabledReason ?? (isListening
          ? 'Đang bật micro, hãy nói. Chạm lần nữa để dừng.'
          : voiceEnded
            ? 'Đã dừng nghe. Nếu chưa nhận được lời nói, hãy kiểm tra quyền micro và thử lại.'
            : voiceAttempted
              ? 'Chưa bật được micro. Kiểm tra quyền micro rồi thử lại.'
              : 'Chạm micro để nhập bằng giọng nói.')}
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
                  setInput(prev => removePreviewToken(prev, 'duration'))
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
                  setInput(prev => removePreviewToken(prev, 'time'))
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
                  setInput(prev => removePreviewToken(prev, 'priority'))
                }
                className="hover:opacity-75"
              >
                <X size={11} />
              </button>
            </span>
          )}

          {parsed.matched_tag_names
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
                    setInput(prev => removePreviewToken(prev, 'tag', name))
                  }
                  className="hover:text-[var(--text)]"
                >
                  <X size={11} />
                </button>
              </span>
            ))}
        </div>
      )}

      <div className="quick-presets border-t border-[var(--border)] py-1.5 flex items-center gap-1.5 overflow-x-auto">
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
