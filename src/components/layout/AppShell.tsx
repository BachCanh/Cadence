import { format, parseISO } from 'date-fns';
import { vi } from 'date-fns/locale';
import {
  Activity,
  BarChart3,
  CalendarDays,
  ChevronRight,
  History,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';
import { m } from 'motion/react';
import { useState, type ReactNode } from 'react';
import { CADENCE_SPRING } from '@/components/ui/MotionPrimitives';
import type { SyncStatus } from '@/contexts/AuthSyncContext';
import type { UiStyle } from '@/hooks/useTheme';
import { cn } from '@/lib/utils';
import type { Tag, Task, ThemeMode } from '@/types/models';

export type NavTab = 'Today' | 'History' | 'Analytics' | 'Settings';

export interface AppShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  logicalDate: string;
  isOnline: boolean;
  userEmail?: string | null;
  isGuest?: boolean;
  syncStatus?: SyncStatus;
  syncError?: string | null;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  uiStyle: UiStyle;
  onChangeUiStyle: (style: UiStyle) => void;
  tags: Tag[];
  todayTasks: Task[];
  selectedTagFilter: string | null;
  onSelectTagFilter: (tagId: string | null) => void;
  onOpenRecurringSettings?: () => void;
  children: ReactNode;
}

const NAV_ITEMS: ReadonlyArray<{
  id: NavTab;
  label: string;
  icon: typeof Activity;
}> = [
  { id: 'Today', label: 'Hôm nay', icon: Activity },
  { id: 'History', label: 'Lịch sử', icon: History },
  { id: 'Analytics', label: 'Thống kê', icon: BarChart3 },
  { id: 'Settings', label: 'Cài đặt', icon: Settings },
];

export function AppShell({
  activeTab,
  onSelectTab,
  logicalDate,
  isOnline,
  userEmail = null,
  isGuest = true,
  syncStatus = 'guest',
  syncError = null,
  theme,
  onChangeTheme,
  uiStyle,
  onChangeUiStyle,
  tags,
  todayTasks,
  selectedTagFilter,
  onSelectTagFilter,
  onOpenRecurringSettings,
  children,
}: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false);

  const activeDayTasks = todayTasks.filter((t) => t.status !== 'carried_over');
  const doneCount = activeDayTasks.filter((t) => t.status === 'completed').length;
  const totalCount = activeDayTasks.length;
  const completionRatio = totalCount > 0 ? doneCount / totalCount : 0;
  const allDoneToday = totalCount > 0 && doneCount === totalCount;
  const miniRingCirc = 2 * Math.PI * 8;

  const formattedDate = format(parseISO(logicalDate), 'EEE, d MMM', {
    locale: vi,
  });

  const syncLabel = isGuest
    ? `Khách · ${isOnline ? 'Lưu trên máy' : 'Ngoại tuyến'}`
    : syncStatus === 'syncing'
      ? 'Đang đồng bộ...'
      : syncStatus === 'error'
        ? 'Lỗi đồng bộ'
        : syncStatus === 'offline' || !isOnline
          ? 'Ngoại tuyến'
          : 'Đã đồng bộ';

  const mobileSyncLabel = isGuest
    ? isOnline
      ? 'Trên máy'
      : 'Ngoại tuyến'
    : syncStatus === 'syncing'
      ? 'Đang đồng bộ'
      : syncStatus === 'error'
        ? 'Lỗi'
        : !isOnline || syncStatus === 'offline'
          ? 'Ngoại tuyến'
          : 'Đã đồng bộ';

  const syncTooltip =
    syncStatus === 'error' && syncError
      ? `${syncLabel}: ${syncError}`
      : syncLabel;

  const syncDotClass =
    syncStatus === 'error'
      ? 'bg-[var(--rose)]'
      : syncStatus === 'syncing'
        ? 'bg-[var(--primary)] animate-pulse'
        : !isOnline || syncStatus === 'offline'
          ? 'bg-[var(--amber)]'
          : 'bg-[var(--green)]';

  const themeLabel =
    theme === 'dark'
      ? 'Giao diện tối — chạm để đổi'
      : theme === 'light'
        ? 'Giao diện sáng — chạm để đổi'
        : 'Theo hệ thống — chạm để đổi';

  return (
    <div className="relative min-h-dvh bg-[var(--canvas)] text-[var(--text)] flex flex-col lg:flex-row">
      <div className="cadence-glass-ambient" aria-hidden="true" />
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden lg:flex relative z-10 flex-col sticky top-0 h-dvh border-r border-[var(--border)] bg-[var(--canvas)] cadence-glass-chrome py-5 px-3 transition-[width] duration-150 shrink-0',
          collapsed ? 'w-[68px]' : 'w-[240px]',
        )}
      >
        <div className="flex items-center gap-2.5 px-1.5 h-8">
          <div className="w-7 h-7 rounded-lg bg-[var(--primary)] text-[var(--primary-ink)] grid place-items-center shrink-0">
            <Activity size={16} />
          </div>
          {!collapsed && (
            <span className="text-[15px] font-bold tracking-tight">Cadence</span>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
            className="ml-auto w-7 h-7 rounded-md grid place-items-center text-[var(--muted-text)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]"
          >
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        </div>

        {/* Local-first status chip */}
        <div
          className={cn(
            'mt-4 mb-6 flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-[11px] text-[var(--muted-text)]',
            collapsed && 'justify-center px-0',
          )}
          title={syncTooltip}
        >
          <span className={cn('w-2 h-2 rounded-full shrink-0', syncDotClass)} />
          {!collapsed && <span className="truncate">{syncLabel}</span>}
        </div>

        {!collapsed && (
          <div className="px-2.5 pb-2 text-[11px] font-semibold tracking-wide text-[var(--faint)] uppercase">
            Không gian
          </div>
        )}

        <nav aria-label="Điều hướng chính" className="grid gap-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isSelected = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={isSelected ? 'page' : undefined}
                onClick={() => onSelectTab(id)}
                title={collapsed ? label : undefined}
                className={cn(
                  'relative h-9 w-full flex items-center gap-2.5 px-2.5 rounded-lg text-[13px] transition-colors',
                  collapsed && 'justify-center px-0',
                  isSelected
                    ? 'text-[var(--text)] font-semibold'
                    : 'text-[var(--muted-text)] hover:bg-[var(--surface)] hover:text-[var(--text)]',
                )}
              >
                {isSelected && (
                  <m.span
                    layoutId="desktop-nav-pill"
                    aria-hidden="true"
                    transition={CADENCE_SPRING.pill}
                    className="absolute inset-0 rounded-lg bg-[var(--surface-2)] border border-[var(--border)]/60"
                  />
                )}
                <Icon
                  size={17}
                  className={cn(
                    'relative z-10 shrink-0 transition-colors',
                    isSelected ? 'text-[var(--primary)]' : '',
                  )}
                />
                {!collapsed && <span className="relative z-10 truncate">{label}</span>}
                {!collapsed && id === 'Today' && (
                  <span className="relative z-10 ml-auto text-[11px] text-[var(--faint)] tabnums">
                    {activeDayTasks.filter((t) => t.status !== 'completed').length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Real Tags filter */}
        {!collapsed && (
          <div className="mt-7 flex-1 min-h-0 overflow-y-auto">
            <div className="px-2.5 pb-2 text-[11px] font-semibold tracking-wide text-[var(--faint)] uppercase">
              Nhãn
            </div>
            <div className="grid gap-0.5">
              {tags.map((tag) => {
                const count = activeDayTasks.filter((t) =>
                  t.tag_ids.includes(tag.id),
                ).length;
                const active = selectedTagFilter === tag.id;
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => {
                      onSelectTab('Today');
                      onSelectTagFilter(active ? null : tag.id);
                    }}
                    className={cn(
                      'h-8 w-full flex items-center gap-2.5 px-2.5 rounded-md text-xs transition-colors',
                      active
                        ? 'bg-[var(--surface-2)] text-[var(--text)] font-medium'
                        : 'text-[var(--muted-text)] hover:bg-[var(--surface)] hover:text-[var(--text)]',
                    )}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: tag.color }}
                    />
                    <span className="truncate">{tag.name}</span>
                    <span className="ml-auto text-[11px] text-[var(--faint)] tabnums">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {onOpenRecurringSettings && (
              <button
                type="button"
                onClick={onOpenRecurringSettings}
                className="mt-5 h-8 w-full flex items-center gap-2.5 px-2.5 rounded-md text-xs text-[var(--muted-text)] hover:bg-[var(--surface)] hover:text-[var(--text)] transition-colors"
              >
                <CalendarDays size={15} className="shrink-0" />
                <span className="truncate">Quy tắc lặp lại</span>
                <ChevronRight size={13} className="ml-auto text-[var(--faint)]" />
              </button>
            )}
          </div>
        )}

        {/* Bottom Style & Theme Switcher & Guest Status */}
        <div className="mt-auto pt-3 border-t border-[var(--border)]">
          {/* Quick Template Switcher */}
          <div
            className={cn(
              'flex items-center justify-between px-1.5 py-1.5',
              collapsed && 'justify-center px-0',
            )}
          >
            {!collapsed && (
              <span className="text-xs text-[var(--muted-text)]">Chất liệu</span>
            )}
            <button
              type="button"
              aria-label={
                uiStyle === 'liquid-glass'
                  ? 'Đang dùng Liquid Glass — bấm để chuyển Chronograph'
                  : 'Đang dùng Chronograph — bấm để chuyển Liquid Glass'
              }
              title={
                uiStyle === 'liquid-glass'
                  ? 'Liquid Glass (bấm để đổi Chronograph)'
                  : 'Chronograph (bấm để đổi Liquid Glass)'
              }
              onClick={() =>
                onChangeUiStyle(
                  uiStyle === 'liquid-glass' ? 'chronograph' : 'liquid-glass',
                )
              }
              className={cn(
                'h-7 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors',
                uiStyle === 'liquid-glass'
                  ? 'border-[var(--primary)]/45 bg-[var(--primary)]/12 text-[var(--primary)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted-text)] hover:text-[var(--text)]',
              )}
            >
              <Sparkles size={12} />
              {!collapsed && (
                <span>{uiStyle === 'liquid-glass' ? 'Glass' : 'Classic'}</span>
              )}
            </button>
          </div>

          <div
            className={cn(
              'flex items-center justify-between px-1.5 py-2',
              collapsed && 'justify-center px-0',
            )}
          >
            {!collapsed && (
              <span className="text-xs text-[var(--muted-text)]">Giao diện</span>
            )}
            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[var(--surface)] border border-[var(--border)]">
              {(
                [
                  { mode: 'light', label: 'Giao diện sáng', icon: Sun },
                  { mode: 'dark', label: 'Giao diện tối', icon: Moon },
                  { mode: 'system', label: 'Theo hệ thống', icon: Monitor },
                ] as const
              )
                .filter((item) => !collapsed || theme === item.mode)
                .map(({ mode, label, icon: Icon }) => (
                  <button
                    key={mode}
                    type="button"
                    aria-label={label}
                    onClick={() =>
                      onChangeTheme(
                        collapsed
                          ? theme === 'dark'
                            ? 'light'
                            : theme === 'light'
                              ? 'system'
                              : 'dark'
                          : mode,
                      )
                    }
                    className={cn(
                      'w-6 h-6 rounded grid place-items-center transition-colors',
                      theme === mode
                        ? 'bg-[var(--surface-2)] text-[var(--text)]'
                        : 'text-[var(--faint)] hover:text-[var(--text)]',
                    )}
                  >
                    <Icon size={13} />
                  </button>
                ))}
            </div>
          </div>

          {!collapsed && (
            <div className="mt-2 px-1.5 flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-full bg-[var(--surface-2)] border border-[var(--border)] grid place-items-center text-[11px] font-semibold text-[var(--primary)]">
                {userEmail ? userEmail[0].toUpperCase() : 'K'}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium truncate">
                  {userEmail ?? 'Chế độ khách'}
                </div>
                <div className="text-[11px] text-[var(--faint)] truncate">
                  {isGuest ? 'Lưu cục bộ trên máy' : 'Đồng bộ đám mây'}
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        {/* Mobile Header (< 1024px) */}
        <header className="lg:hidden sticky top-0 z-20 pt-[env(safe-area-inset-top)] border-b border-[var(--border)] bg-[var(--canvas)]/92 backdrop-blur-md cadence-glass-chrome">
          <div className="min-h-[52px] px-4 flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-[var(--primary)] text-[var(--primary-ink)] grid place-items-center shrink-0">
              <Activity size={15} />
            </div>
            <div className="min-w-0 flex-1 flex items-center gap-2">
              <span className="text-[14px] font-bold tracking-tight truncate">
                Cadence
              </span>
              {activeTab !== 'Today' && (
                <span className="text-[11px] text-[var(--faint)] capitalize truncate">
                  · {formattedDate}
                </span>
              )}
              {totalCount > 0 && (
                <span
                  aria-label={`Hoàn thành ${doneCount} trên ${totalCount} việc`}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-semibold tabnums shrink-0 transition-colors',
                    allDoneToday
                      ? 'border-[var(--green)]/35 bg-[var(--green)]/10 text-[var(--green)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted-text)]',
                  )}
                >
                  <svg width="14" height="14" viewBox="0 0 20 20" className="-rotate-90 shrink-0" aria-hidden="true">
                    <circle cx="10" cy="10" r="8" fill="none" stroke="var(--border)" strokeWidth="2.5" />
                    <circle
                      cx="10"
                      cy="10"
                      r="8"
                      fill="none"
                      stroke={allDoneToday ? 'var(--green)' : 'var(--primary)'}
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeDasharray={miniRingCirc}
                      strokeDashoffset={miniRingCirc * (1 - completionRatio)}
                      className="transition-[stroke-dashoffset,stroke] duration-300"
                    />
                  </svg>
                  <span>
                    {doneCount}/{totalCount}
                  </span>
                </span>
              )}
            </div>

            {/* Online/Offline Sync Chip */}
            <div
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[var(--border)] bg-[var(--surface)] text-[11px] font-medium text-[var(--muted-text)] shrink-0"
              title={syncTooltip}
            >
              <span className={cn('w-2 h-2 rounded-full shrink-0', syncDotClass)} />
              <span>{mobileSyncLabel}</span>
            </div>

            <button
              type="button"
              aria-label={themeLabel}
              onClick={() =>
                onChangeTheme(
                  theme === 'dark' ? 'light' : theme === 'light' ? 'system' : 'dark',
                )
              }
              className="min-h-11 min-w-11 -mr-1.5 rounded-xl grid place-items-center text-[var(--muted-text)] hover:text-[var(--text)] active:scale-[0.95] transition-transform"
            >
              <span className="w-9 h-9 rounded-lg grid place-items-center border border-[var(--border)] bg-[var(--surface)]">
                {theme === 'dark' ? (
                  <Moon size={15} />
                ) : theme === 'light' ? (
                  <Sun size={15} />
                ) : (
                  <Monitor size={15} />
                )}
              </span>
            </button>
          </div>
        </header>

        <main className="flex-1 min-w-0">
          <div
            className={cn(
              'max-w-4xl mx-auto px-4 sm:px-6 lg:px-10 pt-4 lg:pt-10 lg:pb-28',
              'pb-[calc(var(--mobile-fab-bottom,calc(4.65rem+env(safe-area-inset-bottom)))+5rem)]',
            )}
          >
            {children}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation (< 1024px) */}
      <nav
        aria-label="Điều hướng chính"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-20 pt-1 pb-[max(0.45rem,env(safe-area-inset-bottom))] border-t border-[var(--border)] bg-[var(--surface)]/92 backdrop-blur-md cadence-glass-pill-nav grid grid-cols-4 items-center px-2"
      >
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isSelected = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={isSelected ? 'page' : undefined}
              onClick={() => onSelectTab(id)}
              className={cn(
                'relative min-h-12 flex flex-col items-center justify-center gap-1 py-1 text-[11px] rounded-xl transition-colors active:scale-[0.95]',
                isSelected
                  ? 'text-[var(--primary)] font-semibold'
                  : 'text-[var(--faint)] font-medium',
              )}
            >
              {isSelected && (
                <m.span
                  layoutId="mobile-nav-indicator"
                  aria-hidden="true"
                  transition={CADENCE_SPRING.pill}
                  className="absolute top-0 w-8 h-[2.5px] rounded-full bg-[var(--primary)]"
                />
              )}
              <Icon size={19} strokeWidth={isSelected ? 2.2 : 1.8} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
