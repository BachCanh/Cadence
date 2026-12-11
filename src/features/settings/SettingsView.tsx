import { SETTINGS_NUMBER_LIMITS } from '@/utils/validation';
import { useLiveQuery } from '@/hooks/useForegroundLiveQuery';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Bell,
  CalendarDays,
  ChevronDown,
  Download,
  Pencil,
  Plus,
  Tag as TagIcon,
  Timer,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { useEffect, useState, type ChangeEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { useAuthSync } from '@/contexts/AuthSyncContext';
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
  UserSettings,
} from '@/types/models';
import {
  getNotificationPermission,
  requestNotificationPermission,
} from '@/utils/notifications';
import { AlarmSoundSettings } from './AlarmSoundSettings';
import { AccountPasswordForm } from './AccountPasswordForm';

export interface SettingsViewProps {
  userId: string;
  logicalDate: string;
  settings: UserSettings;
  tags: Tag[];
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
          'w-10 h-6 rounded-full p-0.5 transition-colors border flex items-center',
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

function NumericSettingInput({
  id,
  label,
  value,
  min,
  max,
  onCommit,
  className,
}: {
  id: string;
  label: string;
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
    <div className={className}>
      <label
        htmlFor={id}
        className="block text-xs font-medium text-[var(--muted-text)] mb-1"
      >
        {label}
      </label>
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
        className="w-full min-h-11 lg:min-h-8 px-3 lg:px-2.5 rounded-xl lg:rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabnums"
      />
    </div>
  );
}

function SettingsSection({
  id,
  icon,
  title,
  subtitle,
  isOpen,
  onToggle,
  children,
}: {
  id?: string;
  icon: ReactNode;
  title: string;
  subtitle: string;
  isOpen: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="rounded-2xl lg:rounded-none border lg:border-0 lg:border-t border-[var(--border)] bg-[var(--surface)] lg:bg-transparent lg:grid lg:grid-cols-[220px_1fr] lg:gap-4 lg:py-5 overflow-hidden lg:overflow-visible"
    >
      {/* Mobile Accordion Header */}
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={onToggle}
        className="lg:hidden w-full min-h-14 px-4 py-3 flex items-center gap-3 text-left hover:bg-[var(--surface-2)]/50 transition-colors"
      >
        <div className="w-9 h-9 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] grid place-items-center text-[var(--primary)] shrink-0">
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="text-xs text-[var(--muted-text)] truncate">{subtitle}</p>
        </div>
        <ChevronDown
          size={18}
          className={cn(
            'text-[var(--muted-text)] transition-transform duration-150 shrink-0',
            isOpen && 'rotate-180',
          )}
        />
      </button>

      {/* Desktop Column Header */}
      <div className="hidden lg:flex items-start gap-2.5">
        <div className="w-7 h-7 rounded-md border border-[var(--border)] grid place-items-center text-[var(--muted-text)] shrink-0">
          {icon}
        </div>
        <div>
          <h2 className="text-xs font-semibold">{title}</h2>
          <p className="text-[11px] text-[var(--muted-text)] mt-0.5">{subtitle}</p>
        </div>
      </div>

      {/* Content (smooth CSS grid accordion on mobile, always visible on lg) */}
      <div
        data-open={isOpen ? 'true' : 'false'}
        className="cadence-accordion-grid lg:block"
      >
        <div className="cadence-accordion-inner">
          <div className="px-4 pb-4 pt-2 border-t border-[var(--border)] lg:border-0 lg:p-0">
            {children}
          </div>
        </div>
      </div>
    </section>
  );
}

type SectionKey =
  | 'account'
  | 'workday'
  | 'alerts'
  | 'stretch'
  | 'tags'
  | 'backup';

export function SettingsView({
  userId,
  logicalDate,
  settings,
  tags,
  onNotify,
}: SettingsViewProps) {
  const [openSections, setOpenSections] = useState<Set<SectionKey>>(
    () => new Set(['workday']),
  );
  const [showRuleForm, setShowRuleForm] = useState(false);

  const toggleSection = (key: SectionKey) => {
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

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

  return (
    <div className="space-y-3 lg:space-y-1">
      <div className="mb-5">
        <h1 className="text-[26px] lg:text-3xl font-bold tracking-tight leading-tight">
          Cài đặt
        </h1>
        <p className="text-xs text-[var(--muted-text)] mt-1">
          Tùy chỉnh nhịp làm việc, Pomodoro, nhắc giãn cơ và sao lưu dữ liệu.
        </p>
      </div>

      {/* 1. Account & Cloud Sync */}
      <SettingsSection
        icon={<UserRound size={16} />}
        title="Tài khoản & Đồng bộ"
        subtitle="Sao lưu đám mây giữa điện thoại và máy tính"
        isOpen={openSections.has('account')}
        onToggle={() => toggleSection('account')}
      >
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-3">
          {!isSupabaseConfigured ? (
            <div>
              <div className="text-xs font-semibold">Chế độ khách · Trên máy</div>
              <div className="text-xs text-[var(--muted-text)] mt-0.5">
                Dữ liệu hiện lưu hoàn toàn trên thiết bị này để dùng ngoại tuyến tức thì.
              </div>
            </div>
          ) : isGuest ? (
            <>
              <div>
                <div className="text-xs font-semibold">Chế độ khách · Trên máy</div>
                <div className="text-xs text-[var(--muted-text)] mt-0.5">
                  Dữ liệu đang lưu trên máy và sẽ tự động gộp vào tài khoản khi bạn đăng nhập.
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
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

              <div className="pt-2 border-t border-[var(--border)] space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="email"
                    aria-label="Email đăng nhập"
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    placeholder="Email..."
                    className="min-h-11 lg:min-h-8 px-3 lg:px-2.5 rounded-xl lg:rounded-lg border border-[var(--border)] bg-[var(--canvas)] text-xs outline-none"
                  />
                  <input
                    type="password"
                    aria-label="Mật khẩu"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    placeholder="Mật khẩu..."
                    className="min-h-11 lg:min-h-8 px-3 lg:px-2.5 rounded-xl lg:rounded-lg border border-[var(--border)] bg-[var(--canvas)] text-xs outline-none"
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold">
                  {user?.email ?? user?.id}
                </div>
                <div className="text-xs text-[var(--muted-text)] mt-0.5">
                  Trạng thái:{' '}
                  <strong>
                    {syncStatus === 'syncing'
                      ? 'Đang đồng bộ'
                      : syncStatus === 'error'
                        ? 'Lỗi đồng bộ'
                        : syncStatus === 'offline'
                          ? 'Ngoại tuyến'
                          : 'Đã đồng bộ'}
                  </strong>
                  {lastSyncedAt &&
                    ` · Lần cuối: ${new Date(lastSyncedAt).toLocaleTimeString('vi-VN')}`}
                </div>
                {syncError && (
                  <div className="text-xs text-[var(--rose)] mt-0.5">
                    {syncError}
                  </div>
                )}
              </div>

              <div className="flex gap-2">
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
            {user?.email && <AccountPasswordForm key={user.id} userId={user.id} email={user.email} />}
            </>
          )}
        </div>
      </SettingsSection>

      {/* 2. Workday & Pomodoro */}
      <SettingsSection
        icon={<Timer size={16} />}
        title="Ngày làm việc & Pomodoro"
        subtitle="Mốc qua ngày, chu kỳ tập trung và ngưỡng chuỗi"
        isOpen={openSections.has('workday')}
        onToggle={() => toggleSection('workday')}
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 py-1">
            <div>
              <label
                htmlFor="settings-day-cutoff"
                className="text-xs font-medium block"
              >
                Mốc chuyển ngày mới
              </label>
              <div className="text-xs text-[var(--muted-text)]">
                Hữu ích nếu bạn thường làm việc quá nửa đêm
              </div>
            </div>
            <select
              id="settings-day-cutoff"
              value={settings.day_cutoff_minutes}
              onChange={(e) =>
                void patchSettings({
                  day_cutoff_minutes: Number(e.target.value),
                })
              }
              className="min-h-11 lg:min-h-8 px-3 rounded-xl lg:rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs tabnums"
            >
              {[0, 60, 120, 180, 240, 300].map((m) => (
                <option key={m} value={m}>
                  {String(m / 60).padStart(2, '0')}:00
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {(
              [
                ['pomo_work_min', 'Làm việc (phút)'],
                ['pomo_short_break_min', 'Nghỉ ngắn (phút)'],
                ['pomo_long_break_min', 'Nghỉ dài (phút)'],
                ['pomo_cycles_before_long', 'Số chu kỳ'],
              ] as const
            ).map(([key, label]) => (
              <NumericSettingInput
                key={key}
                id={`settings-${key}`}
                label={label}
                value={settings[key]}
                min={SETTINGS_NUMBER_LIMITS[key][0]}
                max={SETTINGS_NUMBER_LIMITS[key][1]}
                onCommit={(next) => void patchSettings({ [key]: next })}
              />
            ))}
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <div>
              <label
                htmlFor="settings-streak-threshold"
                className="text-xs font-medium block"
              >
                Ngưỡng giữ chuỗi ngày
              </label>
              <div className="text-xs text-[var(--muted-text)]">
                % hoàn thành tối thiểu trong ngày
              </div>
            </div>
            <div className="flex items-center gap-2">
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
                className="w-24 accent-[var(--primary)]"
              />
              <span className="text-xs font-semibold text-[var(--primary)] tabnums w-10 text-right">
                {settings.streak_threshold_pct}%
              </span>
            </div>
          </div>
        </div>
      </SettingsSection>

      {/* 3. Alerts & Sound */}
      <SettingsSection
        icon={<Bell size={16} />}
        title="Thông báo & Âm thanh"
        subtitle="Nhắc việc định kỳ và chuông báo"
        isOpen={openSections.has('alerts')}
        onToggle={() => toggleSection('alerts')}
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium flex flex-wrap items-center gap-2">
                <span>Nhắc việc định kỳ</span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[11px] text-[var(--muted-text)]">
                  {NOTIF_PERM_LABELS[notifPerm] ?? notifPerm}
                </span>
              </div>
              <div className="text-xs text-[var(--muted-text)]">
                Tự tắt khi bạn hoàn thành 100% việc trong ngày
              </div>
            </div>
            <ToggleSwitch
              label="Bật tắt nhắc việc định kỳ"
              checked={settings.alert_enabled}
              onChange={(v) => void patchSettings({ alert_enabled: v })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <NumericSettingInput
              id="settings-alert-interval"
              label="Chu kỳ nhắc (phút)"
              value={settings.alert_interval_min}
              min={SETTINGS_NUMBER_LIMITS.alert_interval_min[0]}
              max={SETTINGS_NUMBER_LIMITS.alert_interval_min[1]}
              onCommit={(next) =>
                void patchSettings({ alert_interval_min: next })
              }
              className="w-36"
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

          <div className="flex items-center justify-between gap-3 pt-1">
            <div>
              <div className="text-xs font-medium">Âm thanh chuông</div>
              <div className="text-xs text-[var(--muted-text)]">
                Phát chuông khi xong mục tiêu hoặc đến giờ giãn cơ
              </div>
            </div>
            <div className="flex items-center gap-2">
              <ToggleSwitch
                label="Bật tắt âm thanh chuông"
                checked={settings.sound_enabled}
                onChange={(v) => void patchSettings({ sound_enabled: v })}
              />
            </div>
          </div>
          <AlarmSoundSettings userId={userId} onError={onNotify} />
        </div>
      </SettingsSection>

      {/* 4. Stretch Break Reminder */}
      <SettingsSection
        icon={<Activity size={16} />}
        title="Nhắc đứng dậy giãn cơ"
        subtitle="Chu kỳ vận động & danh sách động tác cá nhân"
        isOpen={openSections.has('stretch')}
        onToggle={() => toggleSection('stretch')}
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium">Bật nhắc giãn cơ</div>
              <div className="text-xs text-[var(--muted-text)]">
                Chỉ tính thời gian ngồi liên tục khi có đồng hồ chạy
              </div>
            </div>
            <ToggleSwitch
              label="Bật tắt nhắc giãn cơ"
              checked={settings.stretch_enabled}
              onChange={(v) => void patchSettings({ stretch_enabled: v })}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {(
              [
                ['stretch_interval_min', 'Ngồi (phút)'],
                ['stretch_duration_min', 'Nghỉ (1–10p)'],
                ['stretch_idle_reset_min', 'Đặt lại khi dừng (p)'],
                ['stretch_snooze_min', 'Hoãn (phút)'],
              ] as const
            ).map(([key, label]) => (
              <NumericSettingInput
                key={key}
                id={`settings-${key}`}
                label={label}
                value={settings[key]}
                min={SETTINGS_NUMBER_LIMITS[key][0]}
                max={SETTINGS_NUMBER_LIMITS[key][1]}
                onCommit={(next) => void patchSettings({ [key]: next })}
              />
            ))}
          </div>

          {/* Personal Stretch Checklist */}
          <div className="pt-2">
            <div className="text-xs font-semibold mb-2">
              Danh sách động tác giãn cơ
            </div>
            <div className="space-y-1.5 mb-2.5">
              {settings.stretch_checklist.map((item, idx) => (
                <div
                  key={item.id}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs"
                >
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
                    className="flex-1 min-w-0 min-h-10 bg-transparent border-0 outline-none text-xs"
                  />
                  <button
                    type="button"
                    aria-label="Di chuyển lên"
                    onClick={() => void handleMoveStretchStep(idx, -1)}
                    disabled={idx === 0}
                    className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 rounded-xl grid place-items-center text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] disabled:opacity-30"
                  >
                    <ArrowUp size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label="Di chuyển xuống"
                    onClick={() => void handleMoveStretchStep(idx, 1)}
                    disabled={idx === settings.stretch_checklist.length - 1}
                    className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 rounded-xl grid place-items-center text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] disabled:opacity-30"
                  >
                    <ArrowDown size={15} />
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
                    className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 -mr-1 rounded-xl grid place-items-center text-[var(--muted-text)] hover:text-[var(--rose)] hover:bg-[var(--surface-2)]"
                  >
                    <Trash2 size={15} />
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
                placeholder="Thêm động tác giãn cơ..."
                className="flex-1 min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs outline-none"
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
      </SettingsSection>

      {/* 5. Tags & Recurring Rules Manager */}
      <SettingsSection
        id="settings-recurring"
        icon={<TagIcon size={16} />}
        title="Nhãn & Quy tắc lặp lại"
        subtitle="Quản lý nhãn màu và việc tự động lặp theo lịch"
        isOpen={openSections.has('tags')}
        onToggle={() => toggleSection('tags')}
      >
        <div className="space-y-5">
          {/* Tags Manager */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold">Danh sách nhãn</div>
            <div className="flex flex-wrap gap-2">
              {tags.map((tag) =>
                editingTagId === tag.id ? (
                  <div
                    key={tag.id}
                    className="w-full flex flex-wrap items-center gap-2 p-2.5 rounded-xl border border-[var(--primary)] bg-[var(--surface)] text-xs"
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
                      className="flex-1 min-w-[120px] min-h-10 px-3 rounded-lg border border-[var(--border)] bg-[var(--canvas)] outline-none"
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
                    className="inline-flex items-center gap-1.5 pl-3 pr-1 py-1 rounded-full border border-[var(--border)] bg-[var(--surface)] text-xs"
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
                      className="min-h-9 min-w-9 rounded-full grid place-items-center text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]"
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Xóa nhãn ${tag.name}`}
                      onClick={() => void handleDeleteTag(tag)}
                      className="min-h-9 min-w-9 rounded-full grid place-items-center text-[var(--muted-text)] hover:text-[var(--rose)] hover:bg-[var(--surface-2)]"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ),
              )}
            </div>

            <div className="flex items-center gap-2 pt-1">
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
                placeholder="Tên nhãn mới..."
                className="flex-1 min-w-0 min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs outline-none"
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

          {/* Recurring Rules Manager */}
          <div className="space-y-3 pt-3 border-t border-[var(--border)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <CalendarDays size={15} />
                <span>Quy tắc lặp lại ({recurringRules.length})</span>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowRuleForm((v) => !v)}
              >
                <Plus size={14} />
                <span>{showRuleForm ? 'Đóng' : 'Tạo quy tắc lặp'}</span>
              </Button>
            </div>

            {recurringRules.length > 0 && (
              <div className="space-y-2">
                {recurringRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">{rule.title}</div>
                      <div className="text-[11px] text-[var(--muted-text)]">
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
                      className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 -mr-1.5 rounded-xl grid place-items-center text-[var(--muted-text)] hover:text-[var(--rose)] hover:bg-[var(--surface-2)]"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Collapsible New Recurring Rule Form */}
            {showRuleForm && (
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-3">
                <div className="text-xs font-semibold">Tạo quy tắc lặp mới</div>
                <input
                  type="text"
                  aria-label="Tên việc lặp lại"
                  value={ruleTitle}
                  onChange={(e) => setRuleTitle(e.target.value)}
                  placeholder="Tên việc lặp (vd: Leetcode, Đọc sách)..."
                  className="w-full min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--canvas)] text-xs outline-none"
                />
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <select
                    aria-label="Tần suất lặp"
                    value={ruleFrequency}
                    onChange={(e) =>
                      setRuleFrequency(e.target.value as RecurringFrequency)
                    }
                    className="col-span-2 sm:col-span-1 min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--canvas)] text-xs"
                  >
                    <option value="daily">Hằng ngày</option>
                    <option value="weekly">Theo thứ</option>
                    <option value="monthly">Theo ngày tháng</option>
                  </select>
                  <select
                    aria-label="Độ ưu tiên"
                    value={rulePriority}
                    onChange={(e) => setRulePriority(e.target.value as Priority)}
                    className="min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--canvas)] text-xs"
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
                    className="min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--canvas)] text-xs tabnums"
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
                            'min-h-10 min-w-10 px-2.5 rounded-xl text-xs font-medium border',
                            picked
                              ? 'bg-[var(--primary)] border-[var(--primary)] text-[var(--primary-ink)]'
                              : 'border-[var(--border)] text-[var(--muted-text)]',
                          )}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                )}

                {ruleFrequency === 'monthly' && (
                  <NumericSettingInput
                    id="rule-month-day"
                    label="Ngày trong tháng (1–31)"
                    value={ruleMonthDay}
                    min={1}
                    max={31}
                    onCommit={setRuleMonthDay}
                    className="w-40"
                  />
                )}

                <div className="grid grid-cols-2 gap-2 items-center">
                  <input
                    type="time"
                    aria-label="Giờ dự kiến"
                    value={ruleTime}
                    onChange={(e) => setRuleTime(e.target.value)}
                    className="min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--canvas)] text-xs tabnums"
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
                            'min-h-9 px-3 rounded-full border text-xs',
                            picked
                              ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)] font-semibold'
                              : 'border-[var(--border)] text-[var(--muted-text)]',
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
                  className="w-full min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--canvas)] text-xs outline-none"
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
              </div>
            )}
          </div>
        </div>
      </SettingsSection>

      {/* 6. Data & Backup */}
      <SettingsSection
        icon={<Download size={16} />}
        title="Dữ liệu & Sao lưu"
        subtitle="Xuất bảng tính CSV & sao lưu / khôi phục JSON"
        isOpen={openSections.has('backup')}
        onToggle={() => toggleSection('backup')}
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <div>
              <div className="text-xs font-medium">Xuất bảng tính CSV</div>
              <div className="text-xs text-[var(--muted-text)]">
                Mở trực tiếp trên Excel hỗ trợ đầy đủ tiếng Việt
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleExportCsv('tasks')}
              >
                Việc làm (CSV)
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleExportCsv('sessions')}
              >
                Phiên tập trung (CSV)
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleExportCsv('stretch')}
              >
                Nhật ký giãn cơ (CSV)
              </Button>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-[var(--border)]">
            <div>
              <div className="text-xs font-medium">Sao lưu &amp; Khôi phục toàn bộ</div>
              <div className="text-xs text-[var(--muted-text)]">
                Bao gồm toàn bộ việc làm, phiên, nhãn, quy tắc lặp và lịch sử giãn cơ
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleExportJson()}
              >
                Xuất sao lưu JSON
              </Button>
              <label className="inline-flex items-center justify-center min-h-9 lg:min-h-7 px-3 text-xs font-medium rounded-xl lg:rounded-md border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-2)] cursor-pointer">
                Nhập từ file JSON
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
      </SettingsSection>

      {/* Import Confirmation Modal */}
      {importModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-modal-title"
          className="fixed inset-0 z-[65] bg-black/55 backdrop-blur-xs grid place-items-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-2xl space-y-3">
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
          </div>
        </div>
      )}
    </div>
  );
}
