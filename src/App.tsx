import { useLiveQuery } from '@/hooks/useForegroundLiveQuery';
import { AnimatePresence, m } from 'motion/react';
import {
  Suspense,
  lazy,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ActiveTimersBar } from '@/components/layout/ActiveTimersBar';
import { AppShell, type NavTab } from '@/components/layout/AppShell';
import { ShortcutHudModal } from '@/components/layout/ShortcutHudModal';
import { ToastStack } from '@/components/layout/ToastStack';
import { CADENCE_EASE } from '@/components/ui/MotionPrimitives';
import { db } from '@/db/dexie';
import { listTags } from '@/db/repositories/tagRepo';
import { listTasksByDate } from '@/db/repositories/taskRepo';
import { getActiveSessionForTask } from '@/db/repositories/sessionRepo';
import { pauseTimer, startTimer } from '@/engines/timerEngine';
import { useAuthSync } from '@/contexts/AuthSyncContext';
import { FocusModeOverlay } from '@/features/focus/FocusModeOverlay';
import { AlarmNotice } from '@/features/alerts/AlarmNotice';
import { useAudioRuntime } from '@/hooks/useAudioRuntime';
import { StretchBreakModal } from '@/features/stretch/StretchBreakModal';
import { TaskDetailDrawer } from '@/features/today/TaskDetailDrawer';
import { TodayView } from '@/features/today/TodayView';
import { useAppBootstrap } from '@/hooks/useAppBootstrap';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useRuntimeTicker } from '@/hooks/useRuntimeTicker';
import { useTheme } from '@/hooks/useTheme';
import {
  type PomoRuntimeState,
  type Tag,
  type Task,
  type TimeSession,
} from '@/types/models';

const HistoryView = lazy(() =>
  import('@/features/history/HistoryView').then((m) => ({
    default: m.HistoryView,
  })),
);
const AnalyticsView = lazy(() =>
  import('@/features/analytics/AnalyticsView').then((m) => ({
    default: m.AnalyticsView,
  })),
);
const SettingsView = lazy(() =>
  import('@/features/settings/SettingsView').then((m) => ({
    default: m.SettingsView,
  })),
);

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('Today');
  const [selectedTagFilter, setSelectedTagFilter] = useState<string | null>(
    null,
  );
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);
  const [keyboardTaskId, setKeyboardTaskId] = useState<string | null>(null);
  const [forceStretchOpen, setForceStretchOpen] = useState(false);
  const [shortcutHudOpen, setShortcutHudOpen] = useState(false);
  const [settingsInitialSection, setSettingsInitialSection] = useState<'appearance' | 'account' | 'workday' | 'alerts' | 'stretch' | 'tags' | 'backup'>('appearance');

  const quickAddInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const {
    user,
    activeUserId,
    isGuest,
    isAccountReady,
    isOnline,
    syncStatus,
    syncError,
  } = useAuthSync();

  const { ready, userId, settings, logicalDate } = useAppBootstrap(
    activeUserId,
    Date.now(),
    isAccountReady,
  );

  const {
    nowMs,
    toasts,
    pushToast,
    dismissToast,
    finishPomodoroBreak,
    skipPomoBreak,
    backgroundAudio,
    backgroundRuntime,
  } = useRuntimeTicker(userId, ready, logicalDate, settings);

  const { theme, setTheme, uiStyle, setUiStyle } = useTheme(userId, settings?.theme ?? 'system');

  const tags = useLiveQuery(
    () => (ready ? listTags(userId, db) : []),
    [ready, userId],
    [] as Tag[],
  );

  const todayTasks = useLiveQuery(
    () => (ready ? listTasksByDate(userId, logicalDate, db) : []),
    [ready, userId, logicalDate],
    [] as Task[],
  );

  const allUserSessions = useLiveQuery(
    async () => {
      if (!ready) return [];
      const rows = await db.time_sessions
        .where('user_id')
        .equals(userId)
        .toArray();
      return rows.filter((s) => s.deleted_at === null);
    },
    [ready, userId],
    [] as TimeSession[],
    backgroundAudio,
  );

  const allUserTasks = useLiveQuery(
    async () => {
      if (!ready) return [];
      const rows = await db.tasks.where('user_id').equals(userId).toArray();
      return rows.filter((t) => t.deleted_at === null);
    },
    [ready, userId],
    [] as Task[],
  );

  const pomoStates = useLiveQuery(
    () => (ready ? db.pomo_runtime_state.where('user_id').equals(userId).toArray() : []),
    [ready, userId],
    [] as PomoRuntimeState[],
    backgroundAudio,
  );

  const stretchState = useLiveQuery(
    () => (ready ? db.stretch_runtime_state.get(userId) : undefined),
    [ready, userId],
    undefined,
    backgroundAudio,
  );

  const activeSessions = useMemo(
    () => allUserSessions.filter((s) => s.ended_at === null),
    [allUserSessions],
  );

  const focusWorking = focusTaskId !== null && activeSessions.some(session => session.task_id === focusTaskId) &&
    !pomoStates.some(state => state.task_id === focusTaskId && state.phase !== 'work') &&
    stretchState?.status !== 'resting';
  const audio = useAudioRuntime(userId, ready, settings?.sound_enabled ?? true, focusTaskId, focusWorking, backgroundRuntime);

  const closedElapsedByTaskId = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of allUserSessions) {
      if (s.ended_at !== null) {
        map.set(s.task_id, (map.get(s.task_id) ?? 0) + s.duration_sec);
      }
    }
    return map;
  }, [allUserSessions]);

  const tasksById = useMemo(
    () => new Map(allUserTasks.map((t) => [t.id, t])),
    [allUserTasks],
  );

  const pomoBreakStates = useMemo(
    () =>
      pomoStates.filter(
        (p) => p.phase === 'short_break' || p.phase === 'long_break',
      ),
    [pomoStates],
  );

  const todaySelectableTasks = useMemo(
    () => todayTasks.filter((t) => t.status !== 'carried_over'),
    [todayTasks],
  );

  const handleFocusQuickAdd = useCallback(() => {
    setActiveTab('Today');
    window.setTimeout(() => quickAddInputRef.current?.focus(), 0);
  }, []);

  const handleFocusSearch = useCallback(() => {
    setActiveTab('Today');
    window.setTimeout(() => searchInputRef.current?.focus(), 0);
  }, []);

  const handleMoveSelection = useCallback(
    (direction: 'up' | 'down') => {
      if (activeTab !== 'Today' || todaySelectableTasks.length === 0) return;
      const idx = todaySelectableTasks.findIndex((t) => t.id === keyboardTaskId);
      if (idx === -1) {
        setKeyboardTaskId(
          direction === 'down'
            ? todaySelectableTasks[0].id
            : todaySelectableTasks[todaySelectableTasks.length - 1].id,
        );
        return;
      }
      const nextIdx =
        direction === 'down'
          ? (idx + 1) % todaySelectableTasks.length
          : (idx - 1 + todaySelectableTasks.length) %
            todaySelectableTasks.length;
      setKeyboardTaskId(todaySelectableTasks[nextIdx].id);
    },
    [activeTab, todaySelectableTasks, keyboardTaskId],
  );

  const handleToggleSelectedTimer = useCallback(() => {
    const targetId = keyboardTaskId ?? todaySelectableTasks[0]?.id;
    if (!targetId) return;
    void getActiveSessionForTask(targetId, db)
      .then(async active => {
        if (active) await pauseTimer({ taskId: targetId, now: new Date(), database: db });
        else await startTimer({ taskId: targetId, mode: 'stopwatch', now: new Date(), database: db });
      })
      .catch(() => pushToast({ message: 'Chưa thay đổi được đồng hồ. Vui lòng thử lại.', tone: 'warning' }));
  }, [keyboardTaskId, todaySelectableTasks, pushToast]);

  const handleOpenSelectedFocus = useCallback(() => {
    const targetId = keyboardTaskId ?? todaySelectableTasks[0]?.id;
    if (!targetId) return;
    setFocusTaskId(targetId);
  }, [keyboardTaskId, todaySelectableTasks]);

  const handleEscape = useCallback(() => {
    if (shortcutHudOpen) {
      setShortcutHudOpen(false);
    } else if (forceStretchOpen) {
      setForceStretchOpen(false);
    } else if (focusTaskId) {
      setFocusTaskId(null);
    }
  }, [shortcutHudOpen, forceStretchOpen, focusTaskId]);

  const handleToggleShortcutsHelp = useCallback(() => {
    setShortcutHudOpen((open) => !open);
  }, []);

  useKeyboardShortcuts({
    onFocusQuickAdd: handleFocusQuickAdd,
    onFocusSearch: handleFocusSearch,
    onMoveSelection: handleMoveSelection,
    onToggleSelectedTimer: handleToggleSelectedTimer,
    onOpenSelectedFocus: handleOpenSelectedFocus,
    onToggleShortcutsHelp: handleToggleShortcutsHelp,
    onEscape: handleEscape,
  });

  const handleOpenRecurringSettings = useCallback(() => {
    setSettingsInitialSection('tags');
    setActiveTab('Settings');
    window.setTimeout(() => {
      document
        .getElementById('settings-recurring')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
  }, []);

  const openDetail = useCallback((id: string) => { setKeyboardTaskId(id); setSelectedTaskId(id); }, []);
  const openFocus = useCallback((id: string) => { setKeyboardTaskId(id); setFocusTaskId(id); }, []);

  if (!ready || !settings) {
    return (
      <div className="boot" role="status" aria-live="polite">
        <div className="boot-mark">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 12h-4l-3 9L9 3l-3 9H2" /></svg>
        </div>
        <div className="boot-name">Cadence</div>
        <div className="boot-bar"><i /></div>
        <p className="boot-text">Đang khởi tạo…</p>
        <p className="boot-text boot-slow">Mạng chậm, ứng dụng vẫn đang tải…</p>
      </div>
    );
  }

  return (
    <>
      <AppShell
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        logicalDate={logicalDate}
        isOnline={isOnline}
        userEmail={user?.email ?? null}
        isGuest={isGuest}
        syncStatus={syncStatus}
        syncError={syncError}
        theme={theme}
        onChangeTheme={(t) => void setTheme(t)}
        uiStyle={uiStyle}
        onChangeUiStyle={setUiStyle}
        tags={tags}
        todayTasks={todayTasks}
        selectedTagFilter={selectedTagFilter}
        onSelectTagFilter={setSelectedTagFilter}
        onOpenRecurringSettings={handleOpenRecurringSettings}
      >
        <m.div
          key={activeTab}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: CADENCE_EASE.outExpo }}
        >
        {activeTab === 'Today' ? (
          <TodayView
            userId={userId}
            logicalDate={logicalDate}
            nowMs={nowMs}
            tasks={todayTasks}
            tags={tags}
            activeSessions={activeSessions}
            closedElapsedByTaskId={closedElapsedByTaskId}
            selectedTagFilter={selectedTagFilter}
            onSelectTagFilter={setSelectedTagFilter}
            voiceLang={settings.voice_lang}
            isOnline={isOnline}
            quickAddInputRef={quickAddInputRef}
            searchInputRef={searchInputRef}
            focusedTaskId={keyboardTaskId}
            onOpenDetail={openDetail}
            onOpenFocus={openFocus}
            onNotify={(msg, action) => pushToast({ message: msg, tone: 'success', action })}
          />
        ) : (
          <Suspense
            fallback={
              <div className="py-12 text-center text-xs text-[var(--muted-text)]">
                Đang tải...
              </div>
            }
          >
            {activeTab === 'History' && (
              <HistoryView
                logicalDate={logicalDate}
                tasks={allUserTasks}
                sessions={allUserSessions}
                tags={tags}
                settings={settings}
                onOpenDetail={(id) => setSelectedTaskId(id)}
              />
            )}
            {activeTab === 'Analytics' && (
              <AnalyticsView
                userId={userId}
                logicalDate={logicalDate}
                nowMs={Math.floor(nowMs / 15000) * 15000}
              />
            )}
            {activeTab === 'Settings' && (
              <SettingsView
                userId={userId}
                logicalDate={logicalDate}
                settings={settings}
                tags={tags}
                theme={theme}
                onChangeTheme={(t) => void setTheme(t)}
                uiStyle={uiStyle}
                onChangeUiStyle={setUiStyle}
                initialSection={settingsInitialSection}
                onNotify={(msg, action) => pushToast({ message: msg, tone: 'success', action })}
              />
            )}
          </Suspense>
        )}
        </m.div>
      </AppShell>

      <ActiveTimersBar
        nowMs={nowMs}
        activeSessions={activeSessions}
        pomoBreakStates={pomoBreakStates}
        tasksById={tasksById}
        closedElapsedByTaskId={closedElapsedByTaskId}
        stretchState={stretchState}
        settings={settings}
        onPauseTask={(taskId) =>
          void pauseTimer({ taskId, now: new Date(), database: db })
        }
        onOpenFocus={(taskId) => setFocusTaskId(taskId)}
        onSkipPomodoroBreak={(taskId) => void skipPomoBreak(taskId)}
        onCompletePomodoroBreak={(taskId) => void finishPomodoroBreak(taskId)}
        onOpenStretchEarly={() => setForceStretchOpen(true)}
      />

      <AnimatePresence>
        {selectedTaskId && !focusTaskId && (
          <TaskDetailDrawer
            key={`${userId}:${selectedTaskId}`}
            taskId={selectedTaskId}
            userId={userId}
            tags={tags}
            onClose={() => setSelectedTaskId(null)}
            onNotify={(msg, action) => pushToast({ message: msg, tone: 'info', action })}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {focusTaskId && (
          <FocusModeOverlay
            key={`focus:${focusTaskId}`}
            audio={audio}
            focusWorking={focusWorking}
            taskId={focusTaskId}
            userId={userId}
            nowMs={nowMs}
            tags={tags}
            onClose={() => setFocusTaskId(null)}
            onCompletePomodoroBreak={finishPomodoroBreak}
            onSkipPomodoroBreak={skipPomoBreak}
          />
        )}
      </AnimatePresence>

      <StretchBreakModal
        userId={userId}
        nowMs={nowMs}
        stretchState={stretchState}
        settings={settings}
        forceOpen={forceStretchOpen}
        onCloseForceOpen={() => setForceStretchOpen(false)}
      />

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
      <ShortcutHudModal
        open={shortcutHudOpen}
        onClose={() => setShortcutHudOpen(false)}
      />
      <AlarmNotice audio={audio} userId={userId} onCompletePomodoroBreak={finishPomodoroBreak} />
    </>
  );
}

export default App;
