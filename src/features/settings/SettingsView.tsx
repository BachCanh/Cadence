import { SETTINGS_NUMBER_LIMITS } from '@/utils/validation';
import { useLiveQuery } from '@/hooks/useForegroundLiveQuery';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Bell,
  CalendarDays,
  Check,
  Download,
  FileSpreadsheet,
  Monitor,
  Moon,
  Pencil,
  Plus,
  Sparkles,
  Sun,
  Tag as TagIcon,
  Timer,
  Trash2,
  Upload,
  UserRound,
  X,
} from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { useEffect, useState, type ChangeEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { CADENCE_EASE, CADENCE_SPRING } from '@/components/ui/MotionPrimitives';
import { useAuthSync } from '@/contexts/AuthSyncContext';
import type { UiStyle } from '@/hooks/useTheme';
import { db } from '@/db/dexie';
import { restoreSoftDeletedRecord } from '@/db/repositories/outbox';
import {
  createRecurringRule,
  listRecurringRules,
  softDeleteRecurringRule,
  updateRecurringRule,
} from '@/db/repositories/recurringRuleRepo';
import { updateUserSettings } from '@/db/repositories/settingsRepo';
import { createTag, softDeleteTag, updateTag } from '@/db/repositories/tagRepo';
import {
  exportBackupJson,
  exportSessionsCsv,
  exportStretchLogsCsv,
  exportTasksCsv,
  importBackupJson,
  validateBackupJson,
  type ImportMode,
} from '@/engines/backupEngine';
import type { ToastAction } from '@/hooks/useRuntimeTicker';
import { cn } from '@/lib/utils';
import type {
  Priority,
  RecurringFrequency,
  RecurringRule,
  StretchChecklistItem,
  Tag,
  ThemeMode,
  UserSettings,
} from '@/types/models';
import {
  getNotificationPermission,
  requestNotificationPermission,
} from '@/utils/notifications';
import { AlarmSoundSettings } from './AlarmSoundSettings';
import { AccountPasswordForm } from './AccountPasswordForm';

export type SettingsSectionKey =
  | 'appearance'
  | 'account'
  | 'workday'
  | 'alerts'
  | 'stretch'
  | 'tags'
  | 'backup';

export interface SettingsViewProps {
  userId: string;
  logicalDate: string;
  settings: UserSettings;
  tags: Tag[];
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  uiStyle: UiStyle;
  onChangeUiStyle: (style: UiStyle) => void;
  initialSection?: SettingsSectionKey;
  onNotify: (message: string, action?: ToastAction) => void;
}

const WEEKDAY_LABELS: ReadonlyArray<{ day: number; label: string }> = [
  { day: 1, label: 'T2' },
  { day: 2, label: 'T3' },
  { day: 3, label: 'T4' },
  { day: 4, label: 'T5' },
  { day: 5, label: 'T6' },
  { day: 6, label: 'T7' },
  { day: 7, label: 'CN' },
];

const NOTIF_PERM_LABELS: Record<string, string> = {
  granted: 'Đã cấp quyền',
  denied: 'Đã chặn',
  default: 'Chưa hỏi',
  unsupported: 'Không hỗ trợ',
};

function triggerDownload(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function ToggleSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-10 grid place-items-center -mr-1.5 lg:mr-0 shrink-0"
    >
      <span
        className={cn(
          'w-10 h-6 rounded-full p-0.5 transition-colors duration-200 border flex items-center',
          checked
            ? 'bg-[var(--primary)] border-[var(--primary)]'
            : 'bg-[var(--surface-2)] border-[var(--border)]',
        )}
      >
        <span
          className={cn(
            'block w-4 h-4 rounded-full bg-white transition-transform duration-200 ease-[var(--ease-snap)] shadow-xs',
            checked && 'translate-x-4',
          )}
        />
      </span>
    </button>
  );
}

function NumericDialInput({
  id,
  label,
  unit,
  value,
  min,
  max,
  onCommit,
  className,
}: {
  id: string;
  label: string;
  unit?: string;
  value: number;
  min: number;
  max: number;
  onCommit: (next: number) => void;
  className?: string;
}) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const parsed = Number(draft.trim());
    if (!draft.trim() || Number.isNaN(parsed)) {
      setDraft(String(value));
      return;
    }
    const clamped = Math.min(max, Math.max(min, Math.trunc(parsed)));
    setDraft(String(clamped));
    if (clamped !== value) {
      onCommit(clamped);
    }
  };

  return (
    <div
      className={cn(
        'rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/55 p-3 focus-within:border-[var(--primary)]/70 transition-colors',
        className,
      )}
    >
      <label
        htmlFor={id}
        className="block text-[11px] font-medium text-[var(--muted-text)] mb-1.5"
      >
        {label}
      </label>
      <div className="flex items-baseline gap-1.5">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.currentTarget.blur();
            }
          }}
          className="w-full min-h-8 bg-transparent border-0 p-0 text-lg font-semibold text-[var(--text)] tabnums outline-none"
        />
        {unit && (
          <span className="text-[11px] text-[var(--faint)] shrink-0">
            {unit}
          </span>
        )}
      </div>
    </div>
  );
}

function SettingsPanelHeader({
  icon,
  title,
  subtitle,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="flex items-center gap-3 pb-4 mb-4 border-b border-[var(--border)]">
      <div className="w-10 h-10 rounded-xl bg-[var(--surface)] border border-[var(--border)] grid place-items-center text-[var(--primary)] shrink-0">
        {icon}
      </div>
      <div className="min-w-0">
        <h2 className="text-base font-bold tracking-tight leading-snug">
          {title}
        </h2>
        <p className="text-xs text-[var(--muted-text)] mt-0.5">{subtitle}</p>
      </div>
    </div>
  );
}

export function SettingsView({
  userId,
  logicalDate,
  settings,
  tags,
  theme,
  onChangeTheme,
  uiStyle,
  onChangeUiStyle,
  initialSection = 'workday',
  onNotify,
}: SettingsViewProps) {
  const [activeSection, setActiveSection] =
    useState<SettingsSectionKey>(initialSection);
  const [showRuleForm, setShowRuleForm] = useState(false);

  useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection]);

  const [notifPerm, setNotifPerm] = useState(() => getNotificationPermission());
  const {
    user,
    isGuest,
    isSupabaseConfigured,
    syncStatus,
    lastSyncedAt,
    syncError,
    syncNow,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    signOut,
  } = useAuthSync();

  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState<string | null>(null);

  // Stretch Checklist drafts
  const [newStretchStep, setNewStretchStep] = useState('');

  // Tag creator
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState('#c2410c');
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [tagNameDraft, setTagNameDraft] = useState('');
  const [tagColorDraft, setTagColorDraft] = useState('#c2410c');

  // Recurring Rule creator
  const [ruleTitle, setRuleTitle] = useState('');
  const [ruleNotes, setRuleNotes] = useState('');
  const [rulePriority, setRulePriority] = useState<Priority>('none');
  const [ruleTagIds, setRuleTagIds] = useState<string[]>([]);
  const [ruleDurationMin, setRuleDurationMin] = useState('');
  const [ruleTime, setRuleTime] = useState('');
  const [ruleIsDeadline, setRuleIsDeadline] = useState(false);
  const [ruleSubtasksRaw, setRuleSubtasksRaw] = useState('');
  const [ruleFrequency, setRuleFrequency] =
    useState<RecurringFrequency>('daily');
  const [ruleWeekdays, setRuleWeekdays] = useState<number[]>([1, 3, 5]);
  const [ruleMonthDay, setRuleMonthDay] = useState(1);

  // Import Modal state
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importMode, setImportMode] = useState<ImportMode>('merge');
  const [pendingImportData, setPendingImportData] = useState<unknown>(null);
  const [pendingFileName, setPendingFileName] = useState('');

  useEffect(() => {
    if (!importModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setImportModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [importModalOpen]);

  const recurringRules = useLiveQuery(
    () => listRecurringRules(userId, db),
    [userId],
    [] as RecurringRule[],
  );

  const patchSettings = async (
    patch: Parameters<typeof updateUserSettings>[1],
  ) => {
    const normalized = { ...patch };
    let adjusted = false;
    for (const [key, [min, max]] of Object.entries(SETTINGS_NUMBER_LIMITS)) {
      const value = (patch as Record<string, unknown>)[key];
      if (value === undefined) continue;
      const next =
        typeof value === 'number' && Number.isFinite(value)
          ? Math.min(max, Math.max(min, Math.trunc(value)))
          : min;
      (normalized as Record<string, unknown>)[key] = next;
      adjusted ||= next !== value;
    }
    try {
      await updateUserSettings(userId, normalized, db);
      if (adjusted) onNotify('Giá trị đã được điều chỉnh về khoảng hợp lệ');
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Cài đặt không hợp lệ',
      );
    }
  };

  // --- Stretch Checklist helpers ---
  const saveChecklist = async (items: StretchChecklistItem[]) => {
    const reindexed = items.map((item, idx) => ({
      ...item,
      sort_order: (idx + 1) * 1000,
    }));
    await patchSettings({ stretch_checklist: reindexed });
  };

  const handleAddStretchStep = async () => {
    const text = newStretchStep.trim();
    if (!text) return;
    await saveChecklist([
      ...settings.stretch_checklist,
      {
        id: crypto.randomUUID(),
        text,
        sort_order: (settings.stretch_checklist.length + 1) * 1000,
      },
    ]);
    setNewStretchStep('');
  };

  const handleMoveStretchStep = async (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= settings.stretch_checklist.length) return;
    const next = [...settings.stretch_checklist];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    await saveChecklist(next);
  };

  // --- Tags CRUD ---
  const handleCreateTag = async () => {
    const name = newTagName.trim();
    if (!name) return;
    await createTag(userId, { name, color: newTagColor }, db);
    setNewTagName('');
    onNotify(`Đã thêm nhãn #${name}`);
  };

  const handleDeleteTag = async (tag: Tag) => {
    await softDeleteTag(tag.id, db);
    onNotify(`Đã xóa nhãn #${tag.name}`, {
      label: 'Hoàn tác',
      onClick: async () => {
        await restoreSoftDeletedRecord('tags', tag.id, db);
      },
    });
  };

  // --- Recurring Rules CRUD ---
  const handleCreateRule = async () => {
    const title = ruleTitle.trim();
    if (!title) return;

    const subtaskTemplates = ruleSubtasksRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((t) => ({ title: t }));

    const durMin = Number(ruleDurationMin);
    await createRecurringRule(
      userId,
      {
        title,
        notes: ruleNotes.trim() || null,
        priority: rulePriority,
        tag_ids: ruleTagIds,
        target_duration_sec:
          !Number.isNaN(durMin) && durMin > 0 ? Math.round(durMin * 60) : null,
        scheduled_time: ruleTime || null,
        is_deadline: ruleIsDeadline,
        subtask_templates: subtaskTemplates,
        frequency: ruleFrequency,
        days_of_week: ruleFrequency === 'weekly' ? ruleWeekdays : null,
        day_of_month: ruleFrequency === 'monthly' ? ruleMonthDay : null,
      },
      db,
    );

    setRuleTitle('');
    setRuleNotes('');
    setRuleSubtasksRaw('');
    setRuleDurationMin('');
    setRuleTime('');
    setRuleIsDeadline(false);
    setRuleTagIds([]);
    setShowRuleForm(false);
    onNotify(`Đã tạo quy tắc lặp "${title}"`);
  };

  const handleDeleteRule = async (rule: RecurringRule) => {
    await softDeleteRecurringRule(rule.id, db);
    onNotify(`Đã xóa quy tắc "${rule.title}"`, {
      label: 'Hoàn tác',
      onClick: async () => {
        await restoreSoftDeletedRecord('recurring_rules', rule.id, db);
      },
    });
  };

  // --- Backup / Restore ---
  const handleExportCsv = async (kind: 'tasks' | 'sessions' | 'stretch') => {
    if (kind === 'tasks') {
      const csv = await exportTasksCsv(userId, db);
      triggerDownload(
        csv,
        `cadence-tasks-${logicalDate}.csv`,
        'text/csv;charset=utf-8',
      );
    } else if (kind === 'sessions') {
      const csv = await exportSessionsCsv(userId, db);
      triggerDownload(
        csv,
        `cadence-sessions-${logicalDate}.csv`,
        'text/csv;charset=utf-8',
      );
    } else {
      const csv = await exportStretchLogsCsv(userId, db);
      triggerDownload(
        csv,
        `cadence-stretch-${logicalDate}.csv`,
        'text/csv;charset=utf-8',
      );
    }
    onNotify('Đã xuất file CSV');
  };

  const handleExportJson = async () => {
    const payload = await exportBackupJson(userId, db);
    triggerDownload(
      JSON.stringify(payload, null, 2),
      `cadence-backup-${logicalDate}.json`,
      'application/json',
    );
    onNotify('Đã xuất file sao lưu JSON');
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const validation = validateBackupJson(text);
    if (!validation.valid) {
      onNotify(`File không hợp lệ: ${validation.error}`);
      return;
    }
    setPendingImportData(validation.data);
    setPendingFileName(file.name);
    setImportModalOpen(true);
    e.target.value = '';
  };

  const handleConfirmImport = async () => {
    if (!pendingImportData) return;
    try {
      await importBackupJson(userId, pendingImportData, importMode, db);
    } catch (error) {
      onNotify(
        `Khôi phục thất bại: ${error instanceof Error ? error.message : 'Không thể khôi phục dữ liệu'}`,
      );
      return;
    }
    setImportModalOpen(false);
    setPendingImportData(null);
    onNotify(
      importMode === 'merge'
        ? 'Đã gộp dữ liệu sao lưu thành công'
        : 'Đã thay thế toàn bộ dữ liệu từ bản sao lưu',
    );
  };

  const categories: ReadonlyArray<{
    key: SettingsSectionKey;
    label: string;
    shortLabel: string;
    icon: typeof Timer;
    meta: string;
  }> = [
    {
      key: 'appearance',
      label: 'Giao diện & Chất liệu',
      shortLabel: 'Giao diện',
      icon: Sparkles,
      meta: uiStyle === 'liquid-glass' ? 'Glass' : 'Classic',
    },
    {
      key: 'workday',
      label: 'Nhịp & Pomodoro',
      shortLabel: 'Pomodoro',
      icon: Timer,
      meta: `${settings.pomo_work_min}/${settings.pomo_short_break_min}p`,
    },
    {
      key: 'account',
      label: 'Tài khoản & Đồng bộ',
      shortLabel: 'Tài khoản',
      icon: UserRound,
      meta: isGuest ? 'Khách' : syncStatus === 'synced' ? 'Đã đồng bộ' : 'Đám mây',
    },
    {
      key: 'alerts',
      label: 'Thông báo & Chuông',
      shortLabel: 'Thông báo',
      icon: Bell,
      meta: settings.alert_enabled ? `${settings.alert_interval_min}p` : 'Tắt',
    },
    {
      key: 'stretch',
      label: 'Nhắc giãn cơ',
      shortLabel: 'Giãn cơ',
      icon: Activity,
      meta: settings.stretch_enabled ? `${settings.stretch_interval_min}p` : 'Tắt',
    },
    {
      key: 'tags',
      label: 'Nhãn & Lặp lại',
      shortLabel: 'Nhãn & Lặp',
      icon: TagIcon,
      meta: `${tags.length} · ${recurringRules.length}`,
    },
    {
      key: 'backup',
      label: 'Dữ liệu & Sao lưu',
      shortLabel: 'Sao lưu',
      icon: Download,
      meta: 'CSV · JSON',
    },
  ];

  return (
    <div className="settings-view">
      {/* Page Title */}
      <div className="mb-5 lg:mb-7">
        <h1 className="text-[26px] lg:text-3xl font-bold tracking-tight leading-tight">
          Cài đặt
        </h1>
        <p className="text-xs text-[var(--muted-text)] mt-1">
          Tùy chỉnh nhịp làm việc, Pomodoro, nhắc giãn cơ, nhãn và sao lưu dữ liệu.
        </p>
      </div>

      {/* Mobile Horizontal Category Strip (< 1024px) */}
      <div
        role="tablist"
        aria-label="Danh mục cài đặt"
        className="lg:hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2 mb-4"
      >
        {categories.map(({ key, shortLabel, icon: Icon }) => {
          const active = activeSection === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveSection(key)}
              className={cn(
                'min-h-10 px-3.5 rounded-full border inline-flex items-center gap-1.5 text-xs font-medium shrink-0 transition-colors active:scale-[0.97]',
                active
                  ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-ink)] font-semibold'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted-text)] hover:text-[var(--text)]',
              )}
            >
              <Icon size={14} />
              <span>{shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* Master-Detail Workbench Layout */}
      <div className="lg:grid lg:grid-cols-[224px_1fr] lg:gap-8 lg:items-start">
        {/* Desktop Sticky Left Category Rail */}
        <nav
          role="tablist"
          aria-label="Danh mục cài đặt"
          aria-orientation="vertical"
          className="hidden lg:grid gap-1 sticky top-8 rounded-2xl border border-[var(--border)] bg-[var(--surface)] cadence-glass-panel p-1.5"
        >
          {categories.map(({ key, label, icon: Icon, meta }) => {
            const active = activeSection === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveSection(key)}
                className={cn(
                  'relative w-full min-h-10 px-3 py-2 rounded-xl flex items-center gap-2.5 text-left text-xs transition-colors',
                  active
                    ? 'text-[var(--text)] font-semibold'
                    : 'text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]/60',
                )}
              >
                {active && (
                  <m.span
                    layoutId="settings-desktop-tab"
                    aria-hidden="true"
                    transition={CADENCE_SPRING.pill}
                    className="absolute inset-0 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]/70"
                  />
                )}
                <Icon
                  size={15}
                  className={cn(
                    'relative z-10 shrink-0 transition-colors',
                    active ? 'text-[var(--primary)]' : 'text-[var(--faint)]',
                  )}
                />
                <span className="relative z-10 truncate flex-1">{label}</span>
                <span
                  className={cn(
                    'relative z-10 text-[11px] tabnums shrink-0',
                    active ? 'text-[var(--primary)] font-semibold' : 'text-[var(--faint)]',
                  )}
                >
                  {meta}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Right Focused Settings Stage */}
        <div className="min-w-0">
          <m.div
            key={activeSection}
            role="tabpanel"
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: CADENCE_EASE.outExpo }}
          >
            {/* 0. Appearance & Material Template */}
            {activeSection === 'appearance' && (
              <div>
                <SettingsPanelHeader
                  icon={<Sparkles size={18} />}
                  title="Giao diện & Chất liệu"
                  subtitle="Chuyển đổi tức thì giữa phong cách Chronograph tối giản và kính mờ Apple Liquid Glass."
                />

                <div className="space-y-4">
                  {/* Template Cards */}
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] cadence-glass-panel p-4 space-y-3">
                    <div>
                      <h3 className="text-[13px] font-semibold">Phong cách hiển thị (Template)</h3>
                      <p className="text-xs text-[var(--muted-text)] mt-0.5">
                        Lưu cục bộ trên thiết bị này, đổi mượt tức thì không tải lại trang
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* Chronograph Card */}
                      <button
                        type="button"
                        aria-pressed={uiStyle === 'chronograph'}
                        onClick={() => onChangeUiStyle('chronograph')}
                        className={cn(
                          'group text-left rounded-2xl border p-3 transition-all active:scale-[0.985]',
                          uiStyle === 'chronograph'
                            ? 'border-[var(--primary)] bg-[var(--primary)]/[0.06] ring-1 ring-[var(--primary)]/30'
                            : 'border-[var(--border)] bg-[var(--surface-2)]/40 hover:border-[var(--faint)]',
                        )}
                      >
                        {/* Mini UI Preview: Chronograph */}
                        <div className="h-24 rounded-xl bg-[#11100e] border border-[#2e2b25] p-2.5 flex flex-col justify-between mb-3 overflow-hidden">
                          <div className="flex items-center justify-between">
                            <span className="w-12 h-2 rounded-full bg-[#f5f2eb]/80" />
                            <span className="w-5 h-5 rounded-md bg-[#f97316] grid place-items-center">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#0e0d0b]" />
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            <div className="h-6 rounded-lg bg-[#1a1815] border border-[#2e2b25] px-2 flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-full border border-[#f97316]" />
                              <span className="w-16 h-1.5 rounded-full bg-[#f5f2eb]/65" />
                              <span className="ml-auto w-6 h-1.5 rounded-full bg-[#f97316]/85" />
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-[#26231e] overflow-hidden">
                              <div className="h-full w-2/3 bg-[#f97316] rounded-full" />
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="text-[13px] font-semibold">Chronograph</div>
                            <div className="text-[11px] text-[var(--muted-text)] mt-0.5">
                              Phẳng · Ấm · Chính xác như đồng hồ cơ
                            </div>
                          </div>
                          {uiStyle === 'chronograph' && (
                            <span className="w-5 h-5 rounded-full bg-[var(--primary)] text-[var(--primary-ink)] grid place-items-center shrink-0">
                              <Check size={12} strokeWidth={2.5} />
                            </span>
                          )}
                        </div>
                      </button>

                      {/* Apple Liquid Glass Card */}
                      <button
                        type="button"
                        aria-pressed={uiStyle === 'liquid-glass'}
                        onClick={() => onChangeUiStyle('liquid-glass')}
                        className={cn(
                          'group text-left rounded-2xl border p-3 transition-all active:scale-[0.985]',
                          uiStyle === 'liquid-glass'
                            ? 'border-[var(--primary)] bg-[var(--primary)]/[0.06] ring-1 ring-[var(--primary)]/30'
                            : 'border-[var(--border)] bg-[var(--surface-2)]/40 hover:border-[var(--faint)]',
                        )}
                      >
                        {/* Mini UI Preview: Apple Liquid Glass */}
                        <div
                          className="h-24 rounded-xl border border-white/25 p-2.5 flex flex-col justify-between mb-3 overflow-hidden relative"
                          style={{
                            background:
                              'radial-gradient(85% 80% at 15% 15%, rgba(56,189,248,0.45), transparent 65%), radial-gradient(80% 75% at 88% 85%, rgba(10,132,255,0.42), transparent 65%), #09111f',
                          }}
                        >
                          <div className="flex items-center justify-between">
                            <span className="w-12 h-2 rounded-full bg-white/85" />
                            <span className="w-5 h-5 rounded-full bg-[#0a84ff] shadow-[0_2px_10px_rgba(10,132,255,0.6)] grid place-items-center">
                              <span className="w-1.5 h-1.5 rounded-full bg-white" />
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            <div className="h-6 rounded-xl bg-white/14 border border-white/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] backdrop-blur-md px-2 flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-full border border-[#38bdf8]" />
                              <span className="w-16 h-1.5 rounded-full bg-white/80" />
                              <span className="ml-auto w-6 h-1.5 rounded-full bg-[#38bdf8]" />
                            </div>
                            <div className="mx-auto w-24 h-2.5 rounded-full bg-white/18 border border-white/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]" />
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="text-[13px] font-semibold">Liquid Glass</div>
                            <div className="text-[11px] text-[var(--muted-text)] mt-0.5">
                              Kính mờ · Phản quang chiều sâu kiểu Apple
                            </div>
                          </div>
                          {uiStyle === 'liquid-glass' && (
                            <span className="w-5 h-5 rounded-full bg-[var(--primary)] text-[var(--primary-ink)] grid place-items-center shrink-0">
                              <Check size={12} strokeWidth={2.5} />
                            </span>
                          )}
                        </div>
                      </button>
                    </div>
                  </div>

                  {/* Color Mode Card */}
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] cadence-glass-panel p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-[13px] font-semibold">Chế độ Sáng / Tối</h3>
                      <p className="text-xs text-[var(--muted-text)] mt-0.5">
                        Kết hợp tự do với cả 2 phong cách Chronograph và Liquid Glass
                      </p>
                    </div>
                    <div className="inline-flex p-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] shrink-0">
                      {(
                        [
                          { mode: 'light', label: 'Sáng', icon: Sun },
                          { mode: 'dark', label: 'Tối', icon: Moon },
                          { mode: 'system', label: 'Hệ thống', icon: Monitor },
                        ] as const
                      ).map(({ mode, label, icon: Icon }) => {
                        const active = theme === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => onChangeTheme(mode)}
                            className={cn(
                              'relative min-h-9 lg:min-h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 transition-colors',
                              active
                                ? 'text-[var(--text)] font-semibold'
                                : 'text-[var(--muted-text)] hover:text-[var(--text)]',
                            )}
                          >
                            {active && (
                              <m.span
                                layoutId="settings-theme-pill"
                                aria-hidden="true"
                                transition={CADENCE_SPRING.pill}
                                className="absolute inset-0 rounded-lg bg-[var(--surface)] shadow-xs"
                              />
                            )}
                            <Icon size={13} className="relative z-10" />
                            <span className="relative z-10">{label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 1. Workday & Pomodoro */}
            {activeSection === 'workday' && (
              <div>
                <SettingsPanelHeader
                  icon={<Timer size={18} />}
                  title="Ngày làm việc & Pomodoro"
                  subtitle="Thiết lập mốc qua ngày, nhịp tập trung Pomodoro và ngưỡng giữ chuỗi."
                />

                <div className="space-y-4">
                  {/* Card 1: Cutoff & Streak */}
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
                    <div className="p-4 flex items-center justify-between gap-4">
                      <div>
                        <label
                          htmlFor="settings-day-cutoff"
                          className="text-[13px] font-semibold block"
                        >
                          Mốc chuyển ngày mới
                        </label>
                        <p className="text-xs text-[var(--muted-text)] mt-0.5">
                          Hữu ích nếu bạn thường làm việc xuyên qua nửa đêm
                        </p>
                      </div>
                      <select
                        id="settings-day-cutoff"
                        value={settings.day_cutoff_minutes}
                        onChange={(e) =>
                          void patchSettings({
                            day_cutoff_minutes: Number(e.target.value),
                          })
                        }
                        className="min-h-10 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-xs font-semibold tabnums shrink-0 outline-none focus:border-[var(--primary)]"
                      >
                        {[0, 60, 120, 180, 240, 300].map((min) => (
                          <option key={min} value={min}>
                            {String(min / 60).padStart(2, '0')}:00
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <label
                          htmlFor="settings-streak-threshold"
                          className="text-[13px] font-semibold block"
                        >
                          Ngưỡng giữ chuỗi ngày
                        </label>
                        <p className="text-xs text-[var(--muted-text)] mt-0.5">
                          Tỷ lệ hoàn thành tối thiểu trong ngày để duy trì chuỗi
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <input
                          id="settings-streak-threshold"
                          type="range"
                          min={10}
                          max={100}
                          step={5}
                          value={settings.streak_threshold_pct}
                          onChange={(e) =>
                            void patchSettings({
                              streak_threshold_pct: Number(e.target.value),
                            })
                          }
                          className="w-32 sm:w-28 accent-[var(--primary)]"
                        />
                        <span className="px-2.5 py-1 rounded-full bg-[var(--primary)]/12 text-xs font-semibold text-[var(--primary)] tabnums min-w-[52px] text-center">
                          {settings.streak_threshold_pct}%
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card 2: Pomodoro Chronograph Dials */}
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                    <div className="mb-3">
                      <h3 className="text-[13px] font-semibold">Chu kỳ Pomodoro</h3>
                      <p className="text-xs text-[var(--muted-text)] mt-0.5">
                        Thời gian nghỉ được tách riêng, không cộng vào thời gian làm việc thực tế
                      </p>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {(
                        [
                          ['pomo_work_min', 'Làm việc', 'phút'],
                          ['pomo_short_break_min', 'Nghỉ ngắn', 'phút'],
                          ['pomo_long_break_min', 'Nghỉ dài', 'phút'],
                          ['pomo_cycles_before_long', 'Số chu kỳ', 'vòng'],
                        ] as const
                      ).map(([key, label, unit]) => (
                        <NumericDialInput
                          key={key}
                          id={`settings-${key}`}
                          label={label}
                          unit={unit}
                          value={settings[key]}
                          min={SETTINGS_NUMBER_LIMITS[key][0]}
                          max={SETTINGS_NUMBER_LIMITS[key][1]}
                          onCommit={(next) => void patchSettings({ [key]: next })}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 2. Account & Cloud Sync */}
            {activeSection === 'account' && (
              <div>
                <SettingsPanelHeader
                  icon={<UserRound size={18} />}
                  title="Tài khoản & Đồng bộ"
                  subtitle="Đồng bộ hai chiều tức thì giữa điện thoại và máy tính."
                />

                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-4">
                  {!isSupabaseConfigured ? (
                    <div className="flex items-start gap-3">
                      <span className="w-2.5 h-2.5 mt-1 rounded-full bg-[var(--green)] shrink-0" />
                      <div>
                        <div className="text-[13px] font-semibold">
                          Chế độ khách · Lưu trên thiết bị
                        </div>
                        <p className="text-xs text-[var(--muted-text)] mt-1 leading-relaxed">
                          Dữ liệu hiện lưu hoàn toàn trên thiết bị này để dùng ngoại tuyến tức thì.
                        </p>
                      </div>
                    </div>
                  ) : isGuest ? (
                    <>
                      <div className="flex items-start gap-3">
                        <span className="w-2.5 h-2.5 mt-1 rounded-full bg-[var(--primary)] shrink-0" />
                        <div>
                          <div className="text-[13px] font-semibold">
                            Chế độ khách · Lưu trên máy
                          </div>
                          <p className="text-xs text-[var(--muted-text)] mt-1 leading-relaxed">
                            Dữ liệu đang lưu trên máy và sẽ tự động gộp an toàn vào tài khoản khi bạn đăng nhập.
                          </p>
                        </div>
                      </div>

                      <div>
                        <Button
                          size="md"
                          variant="primary"
                          disabled={authBusy}
                          onClick={async () => {
                            setAuthBusy(true);
                            setAuthMessage(null);
                            try {
                              const { error } = await signInWithGoogle();
                              if (error) setAuthMessage(error.message);
                            } catch (err) {
                              setAuthMessage(
                                err instanceof Error
                                  ? err.message
                                  : 'Đăng nhập Google thất bại',
                              );
                            } finally {
                              setAuthBusy(false);
                            }
                          }}
                        >
                          Đăng nhập với Google
                        </Button>
                      </div>

                      <div className="pt-4 border-t border-[var(--border)] space-y-3">
                        <div className="text-xs font-semibold text-[var(--muted-text)]">
                          Hoặc dùng Email &amp; Mật khẩu
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input
                            type="email"
                            aria-label="Email đăng nhập"
                            value={authEmail}
                            onChange={(e) => setAuthEmail(e.target.value)}
                            placeholder="Email..."
                            className="min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/60 text-xs outline-none focus:border-[var(--primary)]"
                          />
                          <input
                            type="password"
                            aria-label="Mật khẩu"
                            value={authPassword}
                            onChange={(e) => setAuthPassword(e.target.value)}
                            placeholder="Mật khẩu..."
                            className="min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/60 text-xs outline-none focus:border-[var(--primary)]"
                          />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={authBusy || !authEmail.trim() || !authPassword}
                            onClick={async () => {
                              setAuthBusy(true);
                              setAuthMessage(null);
                              const { error } = await signInWithEmail(
                                authEmail.trim(),
                                authPassword,
                              );
                              if (error) setAuthMessage(error.message);
                              setAuthBusy(false);
                            }}
                          >
                            Đăng nhập Email
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={authBusy || !authEmail.trim() || !authPassword}
                            onClick={async () => {
                              setAuthBusy(true);
                              setAuthMessage(null);
                              const { error } = await signUpWithEmail(
                                authEmail.trim(),
                                authPassword,
                              );
                              if (error) {
                                setAuthMessage(error.message);
                              } else {
                                setAuthMessage(
                                  'Đã đăng ký! Kiểm tra hộp thư xác nhận (nếu có).',
                                );
                              }
                              setAuthBusy(false);
                            }}
                          >
                            Đăng ký tài khoản
                          </Button>
                        </div>
                        {authMessage && (
                          <p className="text-xs text-[var(--amber)]">{authMessage}</p>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-full bg-[var(--primary)]/12 border border-[var(--primary)]/25 grid place-items-center text-sm font-bold text-[var(--primary)] shrink-0">
                            {(user?.email ?? 'U')[0].toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold truncate">
                              {user?.email ?? user?.id}
                            </div>
                            <div className="text-xs text-[var(--muted-text)] mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span
                                className={cn(
                                  'w-2 h-2 rounded-full shrink-0',
                                  syncStatus === 'error'
                                    ? 'bg-[var(--rose)]'
                                    : syncStatus === 'syncing'
                                      ? 'bg-[var(--primary)] cadence-beat'
                                      : syncStatus === 'offline'
                                        ? 'bg-[var(--amber)]'
                                        : 'bg-[var(--green)]',
                                )}
                              />
                              <strong className="font-medium text-[var(--text)]">
                                {syncStatus === 'syncing'
                                  ? 'Đang đồng bộ'
                                  : syncStatus === 'error'
                                    ? 'Lỗi đồng bộ'
                                    : syncStatus === 'offline'
                                      ? 'Ngoại tuyến'
                                      : 'Đã đồng bộ'}
                              </strong>
                              {lastSyncedAt && (
                                <span className="tabnums">
                                  · {new Date(lastSyncedAt).toLocaleTimeString('vi-VN')}
                                </span>
                              )}
                            </div>
                            {syncError && (
                              <div className="text-xs text-[var(--rose)] mt-1">
                                {syncError}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex gap-2 shrink-0">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={syncStatus === 'syncing'}
                            onClick={() => void syncNow()}
                          >
                            {syncStatus === 'syncing' ? 'Đang đồng bộ...' : 'Đồng bộ ngay'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void signOut()}
                          >
                            Đăng xuất
                          </Button>
                        </div>
                      </div>
                      {user?.email && (
                        <AccountPasswordForm
                          key={user.id}
                          userId={user.id}
                          email={user.email}
                        />
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            {/* 3. Alerts & Sound */}
            {activeSection === 'alerts' && (
              <div>
                <SettingsPanelHeader
                  icon={<Bell size={18} />}
                  title="Thông báo & Âm thanh"
                  subtitle="Cấu hình nhắc việc định kỳ, quyền thông báo trình duyệt và mẫu chuông báo."
                />

                <div className="space-y-4">
                  {/* Card 1: Periodic Alerts */}
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
                    <div className="p-4 flex items-center justify-between gap-4">
                      <div>
                        <div className="text-[13px] font-semibold flex flex-wrap items-center gap-2">
                          <span>Nhắc việc định kỳ</span>
                          <span className="px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[11px] font-medium text-[var(--muted-text)]">
                            {NOTIF_PERM_LABELS[notifPerm] ?? notifPerm}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--muted-text)] mt-0.5">
                          Tự tắt khi bạn hoàn thành 100% việc trong ngày
                        </p>
                      </div>
                      <ToggleSwitch
                        label="Bật tắt nhắc việc định kỳ"
                        checked={settings.alert_enabled}
                        onChange={(v) => void patchSettings({ alert_enabled: v })}
                      />
                    </div>

                    <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                      <NumericDialInput
                        id="settings-alert-interval"
                        label="Chu kỳ nhắc"
                        unit="phút"
                        value={settings.alert_interval_min}
                        min={SETTINGS_NUMBER_LIMITS.alert_interval_min[0]}
                        max={SETTINGS_NUMBER_LIMITS.alert_interval_min[1]}
                        onCommit={(next) =>
                          void patchSettings({ alert_interval_min: next })
                        }
                        className="w-40"
                      />

                      <Button
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          const perm = await requestNotificationPermission();
                          setNotifPerm(perm);
                          onNotify(`Quyền thông báo: ${NOTIF_PERM_LABELS[perm] ?? perm}`);
                        }}
                      >
                        Cấp quyền thông báo
                      </Button>
                    </div>
                  </div>

                  {/* Card 2: Alarm Sound */}
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="text-[13px] font-semibold">Âm thanh chuông</div>
                        <p className="text-xs text-[var(--muted-text)] mt-0.5">
                          Phát chuông khi xong mục tiêu, hết Pomodoro hoặc đến giờ giãn cơ
                        </p>
                      </div>
                      <ToggleSwitch
                        label="Bật tắt âm thanh chuông"
                        checked={settings.sound_enabled}
                        onChange={(v) => void patchSettings({ sound_enabled: v })}
                      />
                    </div>
                    <AlarmSoundSettings userId={userId} onError={onNotify} />
                  </div>
                </div>
              </div>
            )}

            {/* 4. Stretch Break Reminder */}
            {activeSection === 'stretch' && (
              <div>
                <SettingsPanelHeader
                  icon={<Activity size={18} />}
                  title="Nhắc đứng dậy giãn cơ"
                  subtitle="Theo dõi thời gian ngồi liên tục và danh sách động tác cá nhân."
                />

                <div className="space-y-4">
                  {/* Card 1: Toggle & Timings */}
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
                    <div className="p-4 flex items-center justify-between gap-4">
                      <div>
                        <div className="text-[13px] font-semibold">Bật nhắc giãn cơ</div>
                        <p className="text-xs text-[var(--muted-text)] mt-0.5">
                          Chỉ tính thời gian ngồi liên tục khi có ít nhất 1 đồng hồ đang chạy
                        </p>
                      </div>
                      <ToggleSwitch
                        label="Bật tắt nhắc giãn cơ"
                        checked={settings.stretch_enabled}
                        onChange={(v) => void patchSettings({ stretch_enabled: v })}
                      />
                    </div>

                    <div className="p-4">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {(
                          [
                            ['stretch_interval_min', 'Ngồi tối đa', 'phút'],
                            ['stretch_duration_min', 'Nghỉ (1–10)', 'phút'],
                            ['stretch_idle_reset_min', 'Reset khi dừng', 'phút'],
                            ['stretch_snooze_min', 'Hoãn nhắc', 'phút'],
                          ] as const
                        ).map(([key, label, unit]) => (
                          <NumericDialInput
                            key={key}
                            id={`settings-${key}`}
                            label={label}
                            unit={unit}
                            value={settings[key]}
                            min={SETTINGS_NUMBER_LIMITS[key][0]}
                            max={SETTINGS_NUMBER_LIMITS[key][1]}
                            onCommit={(next) => void patchSettings({ [key]: next })}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Card 2: Personal Stretch Checklist */}
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                    <div className="flex items-center justify-between mb-3">
                      <div>
                        <h3 className="text-[13px] font-semibold">
                          Danh sách động tác giãn cơ
                        </h3>
                        <p className="text-xs text-[var(--muted-text)] mt-0.5">
                          Hiển thị trong màn hình nghỉ giãn cơ để bạn tick từng bước
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[11px] font-semibold text-[var(--muted-text)] tabnums">
                        {settings.stretch_checklist.length}
                      </span>
                    </div>

                    <div className="space-y-2 mb-3">
                      {settings.stretch_checklist.map((item, idx) => (
                        <div
                          key={item.id}
                          className="flex items-center gap-1.5 px-3 py-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/45 text-xs"
                        >
                          <span className="text-[11px] font-semibold text-[var(--faint)] tabnums w-5 shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <input
                            type="text"
                            aria-label={`Động tác ${idx + 1}`}
                            value={item.text}
                            onChange={(e) => {
                              const next = settings.stretch_checklist.map((x) =>
                                x.id === item.id ? { ...x, text: e.target.value } : x,
                              );
                              void saveChecklist(next);
                            }}
                            className="flex-1 min-w-0 min-h-10 bg-transparent border-0 outline-none text-xs text-[var(--text)]"
                          />
                          <button
                            type="button"
                            aria-label="Di chuyển lên"
                            onClick={() => void handleMoveStretchStep(idx, -1)}
                            disabled={idx === 0}
                            className="min-h-10 min-w-10 lg:min-h-8 lg:min-w-8 rounded-lg grid place-items-center text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface)] disabled:opacity-30"
                          >
                            <ArrowUp size={14} />
                          </button>
                          <button
                            type="button"
                            aria-label="Di chuyển xuống"
                            onClick={() => void handleMoveStretchStep(idx, 1)}
                            disabled={idx === settings.stretch_checklist.length - 1}
                            className="min-h-10 min-w-10 lg:min-h-8 lg:min-w-8 rounded-lg grid place-items-center text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface)] disabled:opacity-30"
                          >
                            <ArrowDown size={14} />
                          </button>
                          <button
                            type="button"
                            aria-label="Xóa động tác"
                            onClick={() =>
                              void saveChecklist(
                                settings.stretch_checklist.filter(
                                  (x) => x.id !== item.id,
                                ),
                              )
                            }
                            className="min-h-10 min-w-10 lg:min-h-8 lg:min-w-8 -mr-1 rounded-lg grid place-items-center text-[var(--muted-text)] hover:text-[var(--rose)] hover:bg-[var(--surface)]"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        aria-label="Thêm động tác giãn cơ mới"
                        value={newStretchStep}
                        onChange={(e) => setNewStretchStep(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleAddStretchStep();
                          }
                        }}
                        placeholder="Thêm động tác giãn cơ mới..."
                        className="flex-1 min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/60 text-xs outline-none focus:border-[var(--primary)]"
                      />
                      <Button
                        size="md"
                        variant="secondary"
                        aria-label="Thêm động tác"
                        onClick={() => void handleAddStretchStep()}
                        disabled={!newStretchStep.trim()}
                      >
                        <Plus size={15} />
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 5. Tags & Recurring Rules Manager */}
            {activeSection === 'tags' && (
              <div id="settings-recurring">
                <SettingsPanelHeader
                  icon={<TagIcon size={18} />}
                  title="Nhãn & Quy tắc lặp lại"
                  subtitle="Quản lý bộ nhãn phân loại và các đầu việc tự động sinh mỗi ngày."
                />

                <div className="space-y-4">
                  {/* Card 1: Tags */}
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-[13px] font-semibold">Danh sách nhãn</h3>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[11px] font-semibold text-[var(--muted-text)] tabnums">
                        {tags.length}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {tags.map((tag) =>
                        editingTagId === tag.id ? (
                          <div
                            key={tag.id}
                            className="w-full flex flex-wrap items-center gap-2 p-2.5 rounded-xl border border-[var(--primary)] bg-[var(--surface-2)]/50 text-xs"
                          >
                            <input
                              aria-label="Màu nhãn"
                              type="color"
                              value={tagColorDraft}
                              onChange={(e) => setTagColorDraft(e.target.value)}
                              className="w-10 h-10 rounded-lg border border-[var(--border)] bg-transparent cursor-pointer shrink-0"
                            />
                            <input
                              aria-label="Tên nhãn"
                              value={tagNameDraft}
                              onChange={(e) => setTagNameDraft(e.target.value)}
                              className="flex-1 min-w-[120px] min-h-10 px-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] outline-none"
                            />
                            <div className="flex items-center gap-1.5 ml-auto">
                              <Button
                                size="sm"
                                variant="primary"
                                disabled={!tagNameDraft.trim()}
                                onClick={() => {
                                  void updateTag(
                                    tag.id,
                                    { name: tagNameDraft.trim(), color: tagColorDraft },
                                    db,
                                  ).then(() => {
                                    setEditingTagId(null);
                                    onNotify('Đã cập nhật nhãn');
                                  });
                                }}
                              >
                                Lưu
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setEditingTagId(null)}
                              >
                                Hủy
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div
                            key={tag.id}
                            className="inline-flex items-center gap-1.5 pl-3 pr-1 py-1 rounded-full border border-[var(--border)] bg-[var(--surface-2)]/55 text-xs"
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: tag.color }}
                            />
                            <span className="font-medium">{tag.name}</span>
                            <button
                              type="button"
                              aria-label={`Sửa nhãn ${tag.name}`}
                              onClick={() => {
                                setEditingTagId(tag.id);
                                setTagNameDraft(tag.name);
                                setTagColorDraft(tag.color);
                              }}
                              className="min-h-8 min-w-8 rounded-full grid place-items-center text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface)]"
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Xóa nhãn ${tag.name}`}
                              onClick={() => void handleDeleteTag(tag)}
                              className="min-h-8 min-w-8 rounded-full grid place-items-center text-[var(--muted-text)] hover:text-[var(--rose)] hover:bg-[var(--surface)]"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        ),
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-[var(--border)]">
                      <input
                        type="color"
                        aria-label="Chọn màu nhãn mới"
                        value={newTagColor}
                        onChange={(e) => setNewTagColor(e.target.value)}
                        className="w-11 h-11 lg:w-9 lg:h-9 rounded-xl border border-[var(--border)] bg-transparent cursor-pointer shrink-0 p-1"
                      />
                      <input
                        type="text"
                        aria-label="Tên nhãn mới"
                        value={newTagName}
                        onChange={(e) => setNewTagName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && newTagName.trim()) {
                            e.preventDefault();
                            void handleCreateTag();
                          }
                        }}
                        placeholder="Tên nhãn mới..."
                        className="flex-1 min-w-0 min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/60 text-xs outline-none focus:border-[var(--primary)]"
                      />
                      <Button
                        size="md"
                        variant="secondary"
                        disabled={!newTagName.trim()}
                        onClick={() => void handleCreateTag()}
                      >
                        Thêm nhãn
                      </Button>
                    </div>
                  </div>

                  {/* Card 2: Recurring Rules */}
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-[13px] font-semibold">
                        <CalendarDays size={15} className="text-[var(--primary)]" />
                        <span>Quy tắc lặp lại ({recurringRules.length})</span>
                      </div>
                      <Button
                        size="sm"
                        variant={showRuleForm ? 'ghost' : 'outline'}
                        onClick={() => setShowRuleForm((v) => !v)}
                      >
                        {showRuleForm ? <X size={14} /> : <Plus size={14} />}
                        <span>{showRuleForm ? 'Đóng' : 'Tạo quy tắc lặp'}</span>
                      </Button>
                    </div>

                    {recurringRules.length > 0 ? (
                      <div className="space-y-2">
                        {recurringRules.map((rule) => (
                          <div
                            key={rule.id}
                            className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/45 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold truncate">{rule.title}</div>
                              <div className="text-[11px] text-[var(--muted-text)] mt-0.5">
                                {rule.frequency === 'daily'
                                  ? 'Hằng ngày'
                                  : rule.frequency === 'weekly'
                                    ? `${(rule.days_of_week ?? [])
                                        .map((d) => (d === 7 ? 'CN' : `T${d + 1}`))
                                        .join(', ')}`
                                    : `Ngày ${rule.day_of_month} hằng tháng`}
                                {rule.scheduled_time ? ` · ${rule.scheduled_time}` : ''}
                              </div>
                            </div>
                            <ToggleSwitch
                              label={`Bật tắt quy tắc ${rule.title}`}
                              checked={rule.is_active}
                              onChange={(active) =>
                                void updateRecurringRule(
                                  rule.id,
                                  { is_active: active },
                                  db,
                                )
                              }
                            />
                            <button
                              type="button"
                              aria-label={`Xóa quy tắc ${rule.title}`}
                              onClick={() => void handleDeleteRule(rule)}
                              className="min-h-10 min-w-10 lg:min-h-8 lg:min-w-8 -mr-1 rounded-lg grid place-items-center text-[var(--muted-text)] hover:text-[var(--rose)] hover:bg-[var(--surface)]"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      !showRuleForm && (
                        <p className="text-xs text-[var(--muted-text)] py-2">
                          Chưa có quy tắc lặp nào. Bấm <strong>Tạo quy tắc lặp</strong> để tự động sinh việc mỗi ngày.
                        </p>
                      )
                    )}

                    {/* Collapsible New Recurring Rule Form */}
                    <AnimatePresence initial={false}>
                      {showRuleForm && (
                        <m.div
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.18, ease: CADENCE_EASE.outExpo }}
                          className="rounded-xl border border-[var(--border)] bg-[var(--canvas)] p-3.5 space-y-3"
                        >
                          <div className="text-xs font-semibold">Tạo quy tắc lặp mới</div>
                          <input
                            type="text"
                            aria-label="Tên việc lặp lại"
                            value={ruleTitle}
                            onChange={(e) => setRuleTitle(e.target.value)}
                            placeholder="Tên việc lặp (vd: Leetcode, Đọc sách)..."
                            className="w-full min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs outline-none focus:border-[var(--primary)]"
                          />
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            <select
                              aria-label="Tần suất lặp"
                              value={ruleFrequency}
                              onChange={(e) =>
                                setRuleFrequency(e.target.value as RecurringFrequency)
                              }
                              className="col-span-2 sm:col-span-1 min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs"
                            >
                              <option value="daily">Hằng ngày</option>
                              <option value="weekly">Theo thứ</option>
                              <option value="monthly">Theo ngày tháng</option>
                            </select>
                            <select
                              aria-label="Độ ưu tiên"
                              value={rulePriority}
                              onChange={(e) => setRulePriority(e.target.value as Priority)}
                              className="min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs"
                            >
                              <option value="none">Ưu tiên: Không</option>
                              <option value="low">Thấp</option>
                              <option value="medium">Trung bình</option>
                              <option value="high">Cao</option>
                            </select>
                            <input
                              type="number"
                              inputMode="numeric"
                              aria-label="Mục tiêu (phút)"
                              min={0}
                              value={ruleDurationMin}
                              onChange={(e) => setRuleDurationMin(e.target.value)}
                              placeholder="Mục tiêu (phút)"
                              className="min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs tabnums"
                            />
                          </div>

                          {ruleFrequency === 'weekly' && (
                            <div className="flex flex-wrap gap-1.5">
                              {WEEKDAY_LABELS.map(({ day, label }) => {
                                const picked = ruleWeekdays.includes(day);
                                return (
                                  <button
                                    key={day}
                                    type="button"
                                    onClick={() =>
                                      setRuleWeekdays((prev) =>
                                        picked
                                          ? prev.filter((d) => d !== day)
                                          : [...prev, day].sort((a, b) => a - b),
                                      )
                                    }
                                    className={cn(
                                      'min-h-10 min-w-10 px-2.5 rounded-xl text-xs font-medium border transition-colors',
                                      picked
                                        ? 'bg-[var(--primary)] border-[var(--primary)] text-[var(--primary-ink)]'
                                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted-text)]',
                                    )}
                                  >
                                    {label}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {ruleFrequency === 'monthly' && (
                            <NumericDialInput
                              id="rule-month-day"
                              label="Ngày trong tháng (1–31)"
                              value={ruleMonthDay}
                              min={1}
                              max={31}
                              onCommit={setRuleMonthDay}
                              className="w-44"
                            />
                          )}

                          <div className="grid grid-cols-2 gap-2 items-center">
                            <input
                              type="time"
                              aria-label="Giờ dự kiến"
                              value={ruleTime}
                              onChange={(e) => setRuleTime(e.target.value)}
                              className="min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs tabnums"
                            />
                            <label className="min-h-11 flex items-center gap-2.5 px-2 text-xs text-[var(--text)] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={ruleIsDeadline}
                                onChange={(e) => setRuleIsDeadline(e.target.checked)}
                                className="w-4 h-4 accent-[var(--primary)]"
                              />
                              <span>Là hạn chót</span>
                            </label>
                          </div>

                          {tags.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {tags.map((tag) => {
                                const picked = ruleTagIds.includes(tag.id);
                                return (
                                  <button
                                    key={tag.id}
                                    type="button"
                                    onClick={() =>
                                      setRuleTagIds((prev) =>
                                        picked
                                          ? prev.filter((id) => id !== tag.id)
                                          : [...prev, tag.id],
                                      )
                                    }
                                    className={cn(
                                      'min-h-9 px-3 rounded-full border text-xs transition-colors',
                                      picked
                                        ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)] font-semibold'
                                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted-text)]',
                                    )}
                                  >
                                    #{tag.name}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          <input
                            type="text"
                            aria-label="Việc nhỏ mẫu"
                            value={ruleSubtasksRaw}
                            onChange={(e) => setRuleSubtasksRaw(e.target.value)}
                            placeholder="Việc nhỏ mẫu (cách nhau bởi dấu phẩy)"
                            className="w-full min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs outline-none"
                          />

                          <div className="flex justify-end gap-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setShowRuleForm(false)}
                            >
                              Hủy
                            </Button>
                            <Button
                              size="md"
                              variant="primary"
                              disabled={!ruleTitle.trim()}
                              onClick={() => void handleCreateRule()}
                            >
                              <Plus size={15} />
                              <span>Lưu quy tắc lặp</span>
                            </Button>
                          </div>
                        </m.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>
            )}

            {/* 6. Data & Backup */}
            {activeSection === 'backup' && (
              <div>
                <SettingsPanelHeader
                  icon={<Download size={18} />}
                  title="Dữ liệu & Sao lưu"
                  subtitle="Xuất bảng tính CSV tương thích Excel và sao lưu / khôi phục toàn bộ bằng JSON."
                />

                <div className="space-y-4">
                  {/* Card 1: CSV Exports */}
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
                    <div>
                      <h3 className="text-[13px] font-semibold">Xuất bảng tính CSV</h3>
                      <p className="text-xs text-[var(--muted-text)] mt-0.5">
                        Định dạng chuẩn UTF-8 BOM — mở trực tiếp trên Excel không lỗi dấu tiếng Việt
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <Button
                        size="md"
                        variant="outline"
                        onClick={() => void handleExportCsv('tasks')}
                      >
                        <FileSpreadsheet size={15} />
                        <span>Việc làm (CSV)</span>
                      </Button>
                      <Button
                        size="md"
                        variant="outline"
                        onClick={() => void handleExportCsv('sessions')}
                      >
                        <FileSpreadsheet size={15} />
                        <span>Phiên tập trung (CSV)</span>
                      </Button>
                      <Button
                        size="md"
                        variant="outline"
                        onClick={() => void handleExportCsv('stretch')}
                      >
                        <FileSpreadsheet size={15} />
                        <span>Nhật ký giãn cơ (CSV)</span>
                      </Button>
                    </div>
                  </div>

                  {/* Card 2: Full JSON Backup & Restore */}
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
                    <div>
                      <h3 className="text-[13px] font-semibold">
                        Sao lưu &amp; Khôi phục toàn bộ (JSON)
                      </h3>
                      <p className="text-xs text-[var(--muted-text)] mt-0.5">
                        Bao gồm toàn bộ việc làm, phiên, nhãn, quy tắc lặp và lịch sử giãn cơ
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="md"
                        variant="secondary"
                        onClick={() => void handleExportJson()}
                      >
                        <Download size={15} />
                        <span>Xuất sao lưu JSON</span>
                      </Button>
                      <label className="inline-flex items-center justify-center gap-2 min-h-11 lg:min-h-9 px-4 lg:px-3.5 text-sm lg:text-xs font-medium rounded-xl lg:rounded-lg border border-[var(--border)] bg-[var(--surface-2)]/50 text-[var(--text)] hover:bg-[var(--surface-2)] cursor-pointer transition-colors">
                        <Upload size={15} />
                        <span>Nhập từ file JSON</span>
                        <input
                          type="file"
                          accept="application/json,.json"
                          onChange={(e) => void handleFileChange(e)}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </m.div>
        </div>
      </div>

      {/* Import Confirmation Modal */}
      <AnimatePresence>
        {importModalOpen && (
          <m.div
            key="import-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-modal-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.15 } }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-[65] bg-black/55 backdrop-blur-xs grid place-items-center p-4"
          >
            <m.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 6, transition: { duration: 0.15, ease: CADENCE_EASE.exit } }}
              transition={{ duration: 0.24, ease: CADENCE_EASE.outExpo }}
              className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-2xl space-y-3"
            >
              <div className="flex items-center justify-between">
                <h2 id="import-modal-title" className="text-base font-bold">
                  Khôi phục từ file sao lưu
                </h2>
                <button
                  type="button"
                  aria-label="Đóng hộp thoại khôi phục"
                  onClick={() => setImportModalOpen(false)}
                  className="min-h-11 min-w-11 -mr-2 rounded-xl grid place-items-center text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]"
                >
                  <X size={18} />
                </button>
              </div>
              <p className="text-xs text-[var(--muted-text)]">
                Tệp: <strong className="text-[var(--text)]">{pendingFileName}</strong>. Chọn chế độ nhập dữ liệu:
              </p>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-[var(--border)] cursor-pointer hover:bg-[var(--surface-2)]/40">
                <input
                  type="radio"
                  name="importMode"
                  checked={importMode === 'merge'}
                  onChange={() => setImportMode('merge')}
                  className="mt-0.5 w-4 h-4 accent-[var(--primary)]"
                />
                <div className="text-xs">
                  <div className="font-semibold">Gộp dữ liệu (An toàn)</div>
                  <div className="text-[11px] text-[var(--muted-text)] mt-0.5">
                    Giữ lại toàn bộ lịch sử hiện có và cập nhật bản mới hơn.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-[var(--border)] cursor-pointer hover:bg-[var(--surface-2)]/40">
                <input
                  type="radio"
                  name="importMode"
                  checked={importMode === 'replace'}
                  onChange={() => setImportMode('replace')}
                  className="mt-0.5 w-4 h-4 accent-[var(--rose)]"
                />
                <div className="text-xs">
                  <div className="font-semibold text-[var(--rose)]">
                    Thay thế toàn bộ (Xóa dữ liệu cũ)
                  </div>
                  <div className="text-[11px] text-[var(--muted-text)] mt-0.5">
                    Xóa sạch dữ liệu trên máy hiện tại và thay bằng nội dung từ file.
                  </div>
                </div>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setImportModalOpen(false)}
                >
                  Hủy
                </Button>
                <Button
                  size="md"
                  variant={importMode === 'replace' ? 'danger' : 'primary'}
                  onClick={() => void handleConfirmImport()}
                >
                  {importMode === 'replace'
                    ? 'Xác nhận thay thế'
                    : 'Xác nhận gộp'}
                </Button>
              </div>
            </m.div>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
