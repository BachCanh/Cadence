import { SETTINGS_NUMBER_LIMITS } from '@/utils/validation';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  AudioLines,
  Bell,
  CalendarDays,
  Download,
  Plus,
  Pencil,
  Tag as TagIcon,
  Timer,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { useAuthSync } from '@/contexts/AuthSyncContext';
import { db } from '@/db/dexie';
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
import { playTaskCompleteChime } from '@/utils/sound';

export interface SettingsViewProps {
  userId: string;
  logicalDate: string;
  settings: UserSettings;
  tags: Tag[];
  onNotify: (message: string) => void;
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
      className={cn(
        'w-9 h-5 rounded-full p-0.5 transition-colors border shrink-0',
        checked
          ? 'bg-[var(--indigo)] border-[var(--indigo)]'
          : 'bg-[var(--surface-2)] border-[var(--border)]',
      )}
    >
      <span
        className={cn(
          'block w-3.5 h-3.5 rounded-full bg-white transition-transform',
          checked && 'translate-x-4',
        )}
      />
    </button>
  );
}

export function SettingsView({
  userId,
  logicalDate,
  settings,
  tags,
  onNotify,
}: SettingsViewProps) {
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
  const [newTagColor, setNewTagColor] = useState('#6366F1');
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [tagNameDraft, setTagNameDraft] = useState('');
  const [tagColorDraft, setTagColorDraft] = useState('#6366F1');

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
      const next = typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.trunc(value))) : min;
      (normalized as Record<string, unknown>)[key] = next;
      adjusted ||= next !== value;
    }
    try {
      await updateUserSettings(userId, normalized, db);
      if (adjusted) onNotify('Giá trị đã được điều chỉnh về khoảng hợp lệ');
    } catch (error) { onNotify(error instanceof Error ? error.message : 'Cài đặt không hợp lệ'); }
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
    onNotify(`Đã thêm tag #${name}`);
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
    onNotify(`Đã tạo quy tắc lặp "${title}"`);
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
    onNotify('Đã xuất file CSV (UTF-8 BOM)');
  };

  const handleExportJson = async () => {
    const payload = await exportBackupJson(userId, db);
    triggerDownload(
      JSON.stringify(payload, null, 2),
      `cadence-backup-${logicalDate}.json`,
      'application/json',
    );
    onNotify('Đã xuất file JSON backup');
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
      onNotify(`Import thất bại: ${error instanceof Error ? error.message : 'Không thể khôi phục dữ liệu'}`);
      return;
    }
    setImportModalOpen(false);
    setPendingImportData(null);
    onNotify(
      importMode === 'merge'
        ? 'Đã gộp dữ liệu backup thành công'
        : 'Đã ghi đè toàn bộ dữ liệu từ backup',
    );
  };

  return (
    <div className="settings-view space-y-2">
      <div className="mb-6">
        <div className="text-[10px] font-bold tracking-widest text-[var(--faint)] uppercase">
          Preferences
        </div>
        <h1 className="text-3xl font-bold tracking-tight mt-1.5 mb-2">
          Settings<span className="text-[var(--indigo)]">.</span>
        </h1>
        <p className="text-xs text-[var(--muted-text)]">
          Tùy chỉnh nhịp làm việc, Pomodoro, nhắc giãn cơ và sao lưu dữ liệu.
        </p>
      </div>

      {/* 1. Account & Cloud Sync */}
      <section className="grid grid-cols-1 md:grid-cols-[210px_1fr] gap-4 py-5 border-t border-[var(--border)]">
        <div className="flex items-start gap-2.5">
          <div className="w-7 h-7 rounded-md border border-[var(--border)] grid place-items-center text-[var(--muted-text)] shrink-0">
            <UserRound size={15} />
          </div>
          <div>
            <h3 className="text-xs font-semibold">Account &amp; Cloud Sync</h3>
            <p className="text-[11px] text-[var(--faint)] mt-0.5">
              Đồng bộ đa thiết bị qua Supabase Cloud
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-3">
          {!isSupabaseConfigured ? (
            <>
              <div>
                <div className="text-xs font-semibold">Guest · Local</div>
                <div className="text-[11px] text-[var(--muted-text)] mt-0.5">
                  Chưa cấu hình biến môi trường Supabase (
                  <code>VITE_SUPABASE_URL</code>,{' '}
                  <code>VITE_SUPABASE_ANON_KEY</code>). Ứng dụng đang chạy
                  offline-first hoàn toàn trên IndexedDB.
                </div>
              </div>
            </>
          ) : isGuest ? (
            <>
              <div>
                <div className="text-xs font-semibold">Guest · Local</div>
                <div className="text-[11px] text-[var(--muted-text)] mt-0.5">
                  Dữ liệu hiện lưu cục bộ trên IndexedDB và sẽ tự động gộp vào
                  tài khoản của bạn khi đăng nhập.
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
                  Sign in with Google
                </Button>
              </div>

              <div className="pt-2 border-t border-[var(--border)] space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="email"
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    placeholder="Email..."
                    className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--canvas)] text-xs outline-none"
                  />
                  <input
                    type="password"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    placeholder="Mật khẩu..."
                    className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--canvas)] text-xs outline-none"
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
                          'Đã đăng ký! Kiểm tra email xác nhận (nếu bật).',
                        );
                      }
                      setAuthBusy(false);
                    }}
                  >
                    Đăng ký tài khoản
                  </Button>
                </div>
                {authMessage && (
                  <p className="text-[11px] text-[var(--amber)]">{authMessage}</p>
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
                  <div className="text-[11px] text-[var(--muted-text)] mt-0.5">
                    Trạng thái:{' '}
                    <strong className="capitalize">{syncStatus}</strong>
                    {lastSyncedAt &&
                      ` · Lần cuối: ${new Date(lastSyncedAt).toLocaleTimeString()}`}
                  </div>
                  {syncError && (
                    <div className="text-[11px] text-[var(--rose)] mt-0.5">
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
                    {syncStatus === 'syncing' ? 'Đang đồng bộ...' : 'Sync Now'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void signOut()}
                  >
                    Sign Out
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      </section>

      {/* 2. Workday & Pomodoro */}
      <section className="grid grid-cols-1 md:grid-cols-[210px_1fr] gap-4 py-5 border-t border-[var(--border)]">
        <div className="flex items-start gap-2.5">
          <div className="w-7 h-7 rounded-md border border-[var(--border)] grid place-items-center text-[var(--muted-text)] shrink-0">
            <Timer size={15} />
          </div>
          <div>
            <h3 className="text-xs font-semibold">Workday &amp; Pomodoro</h3>
            <p className="text-[11px] text-[var(--faint)] mt-0.5">
              Mốc qua ngày, chu kỳ Pomodoro và ngưỡng Streak
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 py-1">
            <div>
              <div className="text-xs font-medium">Logical day cutoff</div>
              <div className="text-[11px] text-[var(--faint)]">
                Giờ chuyển sang ngày làm việc mới
              </div>
            </div>
            <select
              value={settings.day_cutoff_minutes}
              onChange={(e) =>
                void patchSettings({
                  day_cutoff_minutes: Number(e.target.value),
                })
              }
              className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs tabnums"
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
                ['pomo_work_min', 'Work (min)'],
                ['pomo_short_break_min', 'Short break'],
                ['pomo_long_break_min', 'Long break'],
                ['pomo_cycles_before_long', 'Cycles'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="block text-[11px] text-[var(--muted-text)]">
                <span>{label}</span>
                <input
                  type="number"
                  min={1}
                  max={SETTINGS_NUMBER_LIMITS[key][1]}
                  step={1}
                  value={settings[key]}
                  onChange={(e) =>
                    void patchSettings({
                      [key]: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className="mt-1 w-full h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabnums"
                />
              </label>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <div>
              <div className="text-xs font-medium">Ngưỡng giữ Streak</div>
              <div className="text-[11px] text-[var(--faint)]">
                % hoàn thành tối thiểu trong ngày
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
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
                className="w-24 accent-[var(--indigo)]"
              />
              <span className="text-xs font-semibold text-[var(--indigo)] tabnums w-9 text-right">
                {settings.streak_threshold_pct}%
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Alerts & Sound */}
      <section className="grid grid-cols-1 md:grid-cols-[210px_1fr] gap-4 py-5 border-t border-[var(--border)]">
        <div className="flex items-start gap-2.5">
          <div className="w-7 h-7 rounded-md border border-[var(--border)] grid place-items-center text-[var(--muted-text)] shrink-0">
            <Bell size={15} />
          </div>
          <div>
            <h3 className="text-xs font-semibold">Alerts &amp; Sound</h3>
            <p className="text-[11px] text-[var(--faint)] mt-0.5">
              Thông báo trình duyệt và chuông Web Audio
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium flex items-center gap-2">
                <span>Nhắc việc định kỳ</span>
                <span className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[10px] text-[var(--faint)]">
                  Permission: {notifPerm}
                </span>
              </div>
              <div className="text-[11px] text-[var(--faint)]">
                Không có giờ im lặng · tự tắt khi hoàn thành 100% task ngày
              </div>
            </div>
            <ToggleSwitch
              label="Toggle periodic alerts"
              checked={settings.alert_enabled}
              onChange={(v) => void patchSettings({ alert_enabled: v })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-[var(--muted-text)]">
              <span>Chu kỳ nhắc (phút):</span>
              <input
                type="number"
                min={5}
                value={settings.alert_interval_min}
                onChange={(e) =>
                  void patchSettings({
                    alert_interval_min: Math.max(5, Number(e.target.value) || 60),
                  })
                }
                className="w-16 h-8 px-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabnums"
              />
            </label>

            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                const perm = await requestNotificationPermission();
                setNotifPerm(perm);
                onNotify(`Quyền thông báo: ${perm}`);
              }}
            >
              Cấp quyền Notification
            </Button>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <div>
              <div className="text-xs font-medium">Âm thanh chuông</div>
              <div className="text-[11px] text-[var(--faint)]">
                Phát âm thanh Web Audio khi hoàn thành mục tiêu hoặc giãn cơ
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => playTaskCompleteChime()}
              >
                <AudioLines size={13} />
                <span>Test Chime</span>
              </Button>
              <ToggleSwitch
                label="Toggle sound"
                checked={settings.sound_enabled}
                onChange={(v) => void patchSettings({ sound_enabled: v })}
              />
            </div>
          </div>
        </div>
      </section>

      {/* 4. Stretch Break Reminder */}
      <section className="grid grid-cols-1 md:grid-cols-[210px_1fr] gap-4 py-5 border-t border-[var(--border)]">
        <div className="flex items-start gap-2.5">
          <div className="w-7 h-7 rounded-md border border-[var(--border)] grid place-items-center text-[var(--muted-text)] shrink-0">
            <Activity size={15} />
          </div>
          <div>
            <h3 className="text-xs font-semibold">Stretch Break Reminder</h3>
            <p className="text-[11px] text-[var(--faint)] mt-0.5">
              Nhắc đứng dậy vận động &amp; checklist cá nhân
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium">Bật nhắc giãn cơ</div>
              <div className="text-[11px] text-[var(--faint)]">
                Tính theo Union Time 1x khi có timer đang chạy
              </div>
            </div>
            <ToggleSwitch
              label="Toggle stretch reminder"
              checked={settings.stretch_enabled}
              onChange={(v) => void patchSettings({ stretch_enabled: v })}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {(
              [
                ['stretch_interval_min', 'Ngồi (phút)', 1, 240],
                ['stretch_duration_min', 'Nghỉ (1–10p)', 1, 10],
                ['stretch_idle_reset_min', 'Idle reset (p)', 1, 60],
                ['stretch_snooze_min', 'Snooze (p)', 1, 30],
              ] as const
            ).map(([key, label, min, max]) => (
              <label key={key} className="block text-[11px] text-[var(--muted-text)]">
                <span>{label}</span>
                <input
                  type="number"
                  min={min}
                  max={max}
                  value={settings[key]}
                  onChange={(e) => {
                    const val = Math.min(
                      max,
                      Math.max(min, Number(e.target.value) || min),
                    );
                    void patchSettings({ [key]: val });
                  }}
                  className="mt-1 w-full h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text)] tabnums"
                />
              </label>
            ))}
          </div>

          {/* Personal Stretch Checklist */}
          <div className="pt-2">
            <div className="text-xs font-medium mb-2">
              Personal Stretch Checklist
            </div>
            <div className="space-y-1.5 mb-2">
              {settings.stretch_checklist.map((item, idx) => (
                <div
                  key={item.id}
                  className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs"
                >
                  <input
                    type="text"
                    value={item.text}
                    onChange={(e) => {
                      const next = settings.stretch_checklist.map((x) =>
                        x.id === item.id ? { ...x, text: e.target.value } : x,
                      );
                      void saveChecklist(next);
                    }}
                    className="flex-1 bg-transparent border-0 outline-none text-xs"
                  />
                  <button
                    type="button"
                    aria-label="Move up"
                    onClick={() => void handleMoveStretchStep(idx, -1)}
                    disabled={idx === 0}
                    className="p-1 text-[var(--faint)] hover:text-[var(--text)] disabled:opacity-30"
                  >
                    <ArrowUp size={12} />
                  </button>
                  <button
                    type="button"
                    aria-label="Move down"
                    onClick={() => void handleMoveStretchStep(idx, 1)}
                    disabled={idx === settings.stretch_checklist.length - 1}
                    className="p-1 text-[var(--faint)] hover:text-[var(--text)] disabled:opacity-30"
                  >
                    <ArrowDown size={12} />
                  </button>
                  <button
                    type="button"
                    aria-label="Delete step"
                    onClick={() =>
                      void saveChecklist(
                        settings.stretch_checklist.filter((x) => x.id !== item.id),
                      )
                    }
                    className="p-1 text-[var(--faint)] hover:text-[var(--rose)]"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex gap-1.5">
              <input
                type="text"
                value={newStretchStep}
                onChange={(e) => setNewStretchStep(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleAddStretchStep();
                  }
                }}
                placeholder="Thêm động tác giãn cơ..."
                className="flex-1 h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs outline-none"
              />
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void handleAddStretchStep()}
                disabled={!newStretchStep.trim()}
              >
                <Plus size={13} />
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Tags & Recurring Rules Manager */}
      <section
        id="settings-recurring"
        className="grid grid-cols-1 md:grid-cols-[210px_1fr] gap-4 py-5 border-t border-[var(--border)]"
      >
        <div className="flex items-start gap-2.5">
          <div className="w-7 h-7 rounded-md border border-[var(--border)] grid place-items-center text-[var(--muted-text)] shrink-0">
            <TagIcon size={15} />
          </div>
          <div>
            <h3 className="text-xs font-semibold">Tags &amp; Recurring Rules</h3>
            <p className="text-[11px] text-[var(--faint)] mt-0.5">
              Quản lý nhãn màu và quy tắc lặp lại
            </p>
          </div>
        </div>

        <div className="space-y-5">
          {/* Tags Manager */}
          <div className="space-y-2">
            <div className="text-xs font-semibold">Tags</div>
            <div className="settings-tags flex flex-wrap gap-1.5">
              {tags.map((tag) => (
                <div
                  key={tag.id}
                  className="settings-tag inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--border)] bg-[var(--surface)] text-xs"
                >
                  {editingTagId === tag.id ? <>
                    <input aria-label="Tag color" type="color" value={tagColorDraft} onChange={e => setTagColorDraft(e.target.value)} className="w-6 h-6" />
                    <input aria-label="Tag name" value={tagNameDraft} onChange={e => setTagNameDraft(e.target.value)} className="w-28 bg-transparent outline-none" />
                    <button aria-label="Save tag" disabled={!tagNameDraft.trim()} onClick={() => {
                      void updateTag(tag.id, { name: tagNameDraft, color: tagColorDraft }, db).then(() => { setEditingTagId(null); onNotify('Đã cập nhật tag'); });
                    }}>Lưu</button>
                    <button aria-label="Cancel tag edit" onClick={() => setEditingTagId(null)}>Hủy</button>
                  </> : <>
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: tag.color }} />
                    <span>{tag.name}</span>
                    <button aria-label={`Edit tag ${tag.name}`} onClick={() => { setEditingTagId(tag.id); setTagNameDraft(tag.name); setTagColorDraft(tag.color); }}><Pencil size={11} /></button>
                  </>}
                  <button
                    type="button"
                    aria-label={`Delete tag ${tag.name}`}
                    onClick={() => void softDeleteTag(tag.id, db)}
                    className="text-[var(--faint)] hover:text-[var(--rose)]"
                  >
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
            <div className="settings-tag-add flex items-center gap-2 pt-1">
              <input
                type="color"
                value={newTagColor}
                onChange={(e) => setNewTagColor(e.target.value)}
                className="w-8 h-8 rounded border border-[var(--border)] bg-transparent cursor-pointer"
              />
              <input
                type="text"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                placeholder="Tên tag mới..."
                className="flex-1 h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs outline-none"
              />
              <Button
                size="sm"
                variant="secondary"
                disabled={!newTagName.trim()}
                onClick={() => void handleCreateTag()}
              >
                Thêm Tag
              </Button>
            </div>
          </div>

          {/* Recurring Rules Manager */}
          <div className="space-y-2.5 pt-3 border-t border-[var(--border)]">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <CalendarDays size={14} />
              <span>Recurring Rules</span>
            </div>

            {recurringRules.length > 0 && (
              <div className="space-y-1.5">
                {recurringRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">{rule.title}</div>
                      <div className="text-[11px] text-[var(--faint)]">
                        {rule.frequency === 'daily'
                          ? 'Hằng ngày'
                          : rule.frequency === 'weekly'
                            ? `Thứ ${(rule.days_of_week ?? [])
                                .map((d) => (d === 7 ? 'CN' : `T${d + 1}`))
                                .join(', ')}`
                            : `Ngày ${rule.day_of_month} hằng tháng`}
                        {rule.scheduled_time ? ` · ${rule.scheduled_time}` : ''}
                      </div>
                    </div>
                    <ToggleSwitch
                      label={`Toggle rule ${rule.title}`}
                      checked={rule.is_active}
                      onChange={(active) =>
                        void updateRecurringRule(rule.id, { is_active: active }, db)
                      }
                    />
                    <button
                      type="button"
                      aria-label={`Delete rule ${rule.title}`}
                      onClick={() => void softDeleteRecurringRule(rule.id, db)}
                      className="p-1 text-[var(--faint)] hover:text-[var(--rose)]"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* New Recurring Rule Form */}
            <div className="recurring-form rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2.5">
              <div className="text-[11px] font-semibold text-[var(--muted-text)]">
                Tạo quy tắc lặp mới
              </div>
              <input
                type="text"
                value={ruleTitle}
                onChange={(e) => setRuleTitle(e.target.value)}
                placeholder="Tên task lặp (vd: Leetcode, Đọc sách)..."
                className="w-full h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--canvas)] text-xs outline-none"
              />
              <div className="rule-fields grid grid-cols-2 sm:grid-cols-3 gap-2">
                <select
                  value={ruleFrequency}
                  onChange={(e) =>
                    setRuleFrequency(e.target.value as RecurringFrequency)
                  }
                  className="h-8 px-2 rounded-lg border border-[var(--border)] bg-[var(--canvas)] text-xs"
                >
                  <option value="daily">Daily (Hằng ngày)</option>
                  <option value="weekly">Weekly (Theo thứ)</option>
                  <option value="monthly">Monthly (Theo ngày)</option>
                </select>
                <select
                  value={rulePriority}
                  onChange={(e) => setRulePriority(e.target.value as Priority)}
                  className="h-8 px-2 rounded-lg border border-[var(--border)] bg-[var(--canvas)] text-xs"
                >
                  <option value="none">Priority: None</option>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
                <input
                  type="number"
                  min={0}
                  value={ruleDurationMin}
                  onChange={(e) => setRuleDurationMin(e.target.value)}
                  placeholder="Mục tiêu (phút)"
                  className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--canvas)] text-xs tabnums"
                />
              </div>

              {ruleFrequency === 'weekly' && (
                <div className="flex flex-wrap gap-1">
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
                          'px-2 py-1 rounded text-[11px] border',
                          picked
                            ? 'bg-[var(--indigo)] border-[var(--indigo)] text-white'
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
                <label className="flex items-center gap-2 text-xs text-[var(--muted-text)]">
                  <span>Ngày trong tháng (1–31):</span>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={ruleMonthDay}
                    onChange={(e) =>
                      setRuleMonthDay(
                        Math.min(31, Math.max(1, Number(e.target.value) || 1)),
                      )
                    }
                    className="w-16 h-8 px-2 rounded border border-[var(--border)] bg-[var(--canvas)] text-xs tabnums"
                  />
                </label>
              )}

              <div className="rule-time grid grid-cols-2 gap-2">
                <input
                  type="time"
                  value={ruleTime}
                  onChange={(e) => setRuleTime(e.target.value)}
                  className="h-8 px-2 rounded-lg border border-[var(--border)] bg-[var(--canvas)] text-xs tabnums"
                />
                <label className="flex items-center gap-2 text-xs text-[var(--muted-text)]">
                  <input
                    type="checkbox"
                    checked={ruleIsDeadline}
                    onChange={(e) => setRuleIsDeadline(e.target.checked)}
                    className="accent-[var(--indigo)]"
                  />
                  <span>Là Deadline</span>
                </label>
              </div>

              <div className="rule-tags flex flex-wrap gap-1">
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
                        'px-2 py-0.5 rounded border text-[11px]',
                        picked
                          ? 'border-[var(--indigo)] bg-[var(--surface-2)] text-[var(--text)]'
                          : 'border-[var(--border)] text-[var(--muted-text)]',
                      )}
                    >
                      #{tag.name}
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                value={ruleSubtasksRaw}
                onChange={(e) => setRuleSubtasksRaw(e.target.value)}
                placeholder="Subtasks mẫu (cách nhau dấu phẩy)"
                className="w-full h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--canvas)] text-xs outline-none"
              />

              <div className="rule-save flex justify-end">
                <Button
                  size="sm"
                  variant="primary"
                  disabled={!ruleTitle.trim()}
                  onClick={() => void handleCreateRule()}
                >
                  <Plus size={13} />
                  <span>Lưu quy tắc lặp</span>
                </Button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Data & Backup */}
      <section className="grid grid-cols-1 md:grid-cols-[210px_1fr] gap-4 py-5 border-t border-[var(--border)]">
        <div className="flex items-start gap-2.5">
          <div className="w-7 h-7 rounded-md border border-[var(--border)] grid place-items-center text-[var(--muted-text)] shrink-0">
            <Download size={15} />
          </div>
          <div>
            <h3 className="text-xs font-semibold">Data &amp; Backup</h3>
            <p className="text-[11px] text-[var(--faint)] mt-0.5">
              Xuất CSV (UTF-8 BOM) &amp; Sao lưu / Khôi phục JSON
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 py-1">
            <div>
              <div className="text-xs font-medium">Export CSV</div>
              <div className="text-[11px] text-[var(--faint)]">
                Mở trực tiếp trên Excel chuẩn tiếng Việt (UTF-8 BOM)
              </div>
            </div>
            <div className="backup-csv flex flex-wrap gap-1.5">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleExportCsv('tasks')}
              >
                Tasks CSV
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleExportCsv('sessions')}
              >
                Sessions CSV
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleExportCsv('stretch')}
              >
                Stretch CSV
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 py-1">
            <div>
              <div className="text-xs font-medium">Backup &amp; Restore JSON</div>
              <div className="text-[11px] text-[var(--faint)]">
                Toàn bộ dữ liệu (kể cả stretch_logs)
              </div>
            </div>
            <div className="backup-json flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleExportJson()}
              >
                Export JSON
              </Button>
              <label className="inline-flex items-center justify-center h-7 px-2.5 text-xs rounded-md border border-[var(--border)] text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] cursor-pointer">
                Import JSON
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
      </section>

      {/* Import Confirmation Modal */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs grid place-items-center p-4">
          <div className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">Import Backup JSON</h2>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="p-1 text-[var(--faint)] hover:text-[var(--text)]"
              >
                <X size={16} />
              </button>
            </div>
            <p className="text-xs text-[var(--muted-text)]">
              File: <strong>{pendingFileName}</strong>. Chọn chế độ nhập dữ liệu:
            </p>

            <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-[var(--border)] cursor-pointer">
              <input
                type="radio"
                name="importMode"
                checked={importMode === 'merge'}
                onChange={() => setImportMode('merge')}
                className="mt-0.5 accent-[var(--indigo)]"
              />
              <div className="text-xs">
                <div className="font-semibold">Gộp (Merge)</div>
                <div className="text-[11px] text-[var(--faint)]">
                  Hợp nhất LWW theo updated_at và giữ nguyên lịch sử hiện có.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-[var(--border)] cursor-pointer">
              <input
                type="radio"
                name="importMode"
                checked={importMode === 'replace'}
                onChange={() => setImportMode('replace')}
                className="mt-0.5 accent-[var(--indigo)]"
              />
              <div className="text-xs">
                <div className="font-semibold text-[var(--rose)]">
                  Ghi đè toàn bộ (Replace)
                </div>
                <div className="text-[11px] text-[var(--faint)]">
                  Xóa dữ liệu cục bộ hiện tại và thay bằng dữ liệu từ file.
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
                size="sm"
                variant="primary"
                onClick={() => void handleConfirmImport()}
              >
                Xác nhận Import
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
