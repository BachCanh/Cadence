import { format, parseISO } from 'date-fns';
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
  Sun,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { SyncStatus } from '@/contexts/AuthSyncContext';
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
  { id: 'Today', label: 'Today', icon: Activity },
  { id: 'History', label: 'History', icon: History },
  { id: 'Analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'Settings', label: 'Settings', icon: Settings },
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
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const formattedDate = format(parseISO(logicalDate), 'EEE, MMM d');
  const ringCircumference = 2 * Math.PI * 14;
  const ringOffset = ringCircumference * (1 - pct / 100);

  const syncLabel = isGuest
    ? `Guest · Local (${isOnline ? 'Online' : 'Offline'})`
    : syncStatus === 'syncing'
      ? 'Syncing...'
      : syncStatus === 'error'
        ? 'Sync Error'
        : syncStatus === 'offline' || !isOnline
          ? 'Offline · Local'
          : 'Synced';

  const syncTooltip =
    syncStatus === 'error' && syncError
      ? `${syncLabel}: ${syncError}`
      : syncLabel;

  const syncDotClass =
    syncStatus === 'error'
      ? 'bg-[var(--rose)]'
      : syncStatus === 'syncing'
        ? 'bg-[var(--indigo)] animate-pulse'
        : !isOnline || syncStatus === 'offline'
          ? 'bg-[var(--amber)]'
          : 'bg-[var(--green)]';

  return (
    <div className="min-h-dvh bg-[var(--canvas)] text-[var(--text)] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden lg:flex flex-col sticky top-0 h-dvh border-r border-[var(--border)] bg-[var(--canvas)] py-5 px-3 transition-all duration-150 shrink-0',
          collapsed ? 'w-[68px]' : 'w-[240px]',
        )}
      >
        <div className="flex items-center gap-2.5 px-1.5 h-8">
          <div className="w-7 h-7 rounded-lg bg-[var(--indigo)] text-white grid place-items-center shrink-0">
            <Activity size={16} />
          </div>
          {!collapsed && (
            <span className="text-[15px] font-bold tracking-tight">Cadence</span>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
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
          <div className="px-2.5 pb-2 text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase">
            Workspace
          </div>
        )}

        <nav className="grid gap-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isSelected = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                title={collapsed ? label : undefined}
                className={cn(
                  'h-9 w-full flex items-center gap-2.5 px-2.5 rounded-lg text-[13px] transition-colors',
                  collapsed && 'justify-center px-0',
                  isSelected
                    ? 'bg-[var(--surface-2)] text-[var(--text)] font-medium'
                    : 'text-[var(--muted-text)] hover:bg-[var(--surface)] hover:text-[var(--text)]',
                )}
              >
                <Icon
                  size={17}
                  className={isSelected ? 'text-[var(--indigo)] shrink-0' : 'shrink-0'}
                />
                {!collapsed && <span className="truncate">{label}</span>}
                {!collapsed && id === 'Today' && (
                  <span className="ml-auto text-[11px] text-[var(--faint)] tabnums">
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
            <div className="px-2.5 pb-2 text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase">
              Tags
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
                <span className="truncate">Recurring rules</span>
                <ChevronRight size={13} className="ml-auto text-[var(--faint)]" />
              </button>
            )}
          </div>
        )}

        {/* Bottom Theme Switcher & Guest Status */}
        <div className="mt-auto pt-3 border-t border-[var(--border)]">
          <div
            className={cn(
              'flex items-center justify-between px-1.5 py-2',
              collapsed && 'justify-center px-0',
            )}
          >
            {!collapsed && (
              <span className="text-xs text-[var(--muted-text)]">Theme</span>
            )}
            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[var(--surface)] border border-[var(--border)]">
              {(
                [
                  { mode: 'light', label: 'Light theme', icon: Sun },
                  { mode: 'dark', label: 'Dark theme', icon: Moon },
                  { mode: 'system', label: 'System theme', icon: Monitor },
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
              <div className="w-7 h-7 rounded-full bg-[var(--surface-2)] border border-[var(--border)] grid place-items-center text-[11px] font-semibold text-[var(--indigo)]">
                {userEmail ? userEmail[0].toUpperCase() : 'G'}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium truncate">
                  {userEmail ?? 'Guest Mode'}
                </div>
                <div className="text-[11px] text-[var(--faint)] truncate">
                  {isGuest ? 'IndexedDB · Local-First' : 'Supabase · Local-First'}
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile Header (< 1024px) */}
        <header className="mobile-header lg:hidden sticky top-0 z-20 pt-[env(safe-area-inset-top)] border-b border-[var(--border)] bg-[var(--canvas)]/95 backdrop-blur-md">
          <div className="h-14 px-3.5 flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-[var(--indigo)] text-white grid place-items-center shrink-0">
            <Activity size={15} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold truncate">
              Cadence · {formattedDate}
            </div>
            <div className="text-[11px] text-[var(--muted-text)] tabnums">
              {doneCount}/{totalCount} hoàn thành
            </div>
          </div>

          {/* Progress Ring */}
          <div className="relative w-9 h-9 grid place-items-center shrink-0">
            <svg viewBox="0 0 36 36" className="w-9 h-9 -rotate-90">
              <circle
                cx="18"
                cy="18"
                r="14"
                fill="none"
                stroke="var(--border)"
                strokeWidth="3"
              />
              <circle
                cx="18"
                cy="18"
                r="14"
                fill="none"
                stroke="var(--indigo)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
              />
            </svg>
            <span className="absolute text-[9px] font-medium tabnums">
              {doneCount}/{totalCount}
            </span>
          </div>

          {/* Online/Offline Sync Dot */}
          <div
            className="flex items-center gap-1.5 px-2 py-1 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[10px] text-[var(--muted-text)]"
            title={syncTooltip}
          >
            <span className={cn('w-2 h-2 rounded-full', syncDotClass)} />
            <span>
              {isGuest
                ? isOnline
                  ? 'Local'
                  : 'Offline'
                : syncStatus === 'syncing'
                  ? 'Syncing'
                  : syncStatus === 'error'
                    ? 'Error'
                    : isOnline
                      ? 'Synced'
                      : 'Offline'}
            </span>
          </div>

          <button
            type="button"
            aria-label="Toggle theme"
            onClick={() =>
              onChangeTheme(
                theme === 'dark' ? 'light' : theme === 'light' ? 'system' : 'dark',
              )
            }
            className="w-8 h-8 rounded-lg grid place-items-center border border-[var(--border)] bg-[var(--surface)] text-[var(--muted-text)]"
          >
            {theme === 'dark' ? (
              <Moon size={14} />
            ) : theme === 'light' ? (
              <Sun size={14} />
            ) : (
              <Monitor size={14} />
            )}
          </button>
          </div>
        </header>

        <main className="flex-1 min-w-0">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-10 pt-5 lg:pt-10 pb-[calc(11.5rem+env(safe-area-inset-bottom))] lg:pb-28">
            {children}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation (< 1024px) */}
      <nav className="mobile-nav lg:hidden fixed bottom-0 left-0 right-0 z-20 min-h-16 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] border-t border-[var(--border)] bg-[var(--canvas)]/95 backdrop-blur-md grid grid-cols-4 items-center px-2">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isSelected = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              className={cn(
                'flex flex-col items-center justify-center gap-1 py-1.5 text-[11px]',
                isSelected ? 'text-[var(--indigo)] font-medium' : 'text-[var(--faint)]',
              )}
            >
              <Icon size={18} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
