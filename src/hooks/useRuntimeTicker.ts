import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { db } from '@/db/dexie';
import {
  evaluatePeriodicAlert,
  evaluateScheduledTimeAlerts,
} from '@/engines/alertEngine';
import {
  evaluateStretchTick,
  handlePomodoroBreakCompleted,
} from '@/engines/stretchEngine';
import {
  completePomodoroBreak,
  evaluateTimerTick,
  skipPomodoroBreak,
  startTimer,
} from '@/engines/timerEngine';
import type { UserSettings } from '@/types/models';
import { sendLocalNotification } from '@/utils/notifications';
import { audioPlayer, playTaskCompleteChime } from '@/utils/sound';
import { isPageForeground, isPageFrozen } from '@/runtime/pageLifecycle';
import { usePageLifecycle } from './usePageLifecycle';
import { useLiveQuery } from './useForegroundLiveQuery';

export interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}

export interface AppToast {
  id: string;
  message: string;
  tone?: 'info' | 'success' | 'warning';
  action?: ToastAction;
}

export function useRuntimeTicker(
  userId: string,
  ready: boolean,
  logicalDate: string,
  settings: UserSettings | undefined,
) {
  const pageRevision = usePageLifecycle();
  const audioStatus = useSyncExternalStore(audioPlayer.subscribe, audioPlayer.getSnapshot);
  const backgroundAudio = audioStatus.focusPlaying || audioStatus.alarmPlaying;
  // Keep deadlines/alarms alive in runnable background pages. Only an idle
  // page with no timer, break or unfinished alertable task can stop ticking.
  const backgroundWork = useLiveQuery(async () => {
    if (!ready) return false;
    const [sessions, pomos, stretch, tasks] = await Promise.all([
      db.time_sessions.where('user_id').equals(userId).toArray(),
      db.pomo_runtime_state.where('user_id').equals(userId).toArray(),
      db.stretch_runtime_state.get(userId),
      db.tasks.where('[user_id+logical_date]').equals([userId, logicalDate]).toArray(),
    ]);
    return sessions.some(s => s.deleted_at === null && s.ended_at === null) || pomos.length > 0 ||
      stretch?.status === 'resting' || tasks.some(t => t.deleted_at === null &&
        t.status !== 'completed' && t.status !== 'carried_over' &&
        ((settings?.alert_enabled ?? true) || t.scheduled_time !== null));
  }, [ready, userId, logicalDate, settings?.alert_enabled], false, true);
  const backgroundRuntime = backgroundAudio || backgroundWork;
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [toasts, setToasts] = useState<AppToast[]>([]);
  const tickingRef = useRef(false);
  const generationRef = useRef(0);
  const actionContextRef = useRef({ userId, logicalDate });
  actionContextRef.current = { userId, logicalDate };
  const toastTimeouts = useRef(new Set<number>());
  useEffect(() => () => { toastTimeouts.current.forEach(id => window.clearTimeout(id)); toastTimeouts.current.clear(); }, []);
  const lastPeriodicAlertAtRef = useRef<Date>(new Date());
  const lastAlertCheckMsRef = useRef<number>(0);


  const soundEnabled = settings?.sound_enabled ?? true;

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<AppToast, 'id'>, autoDismissMs = 6000) => {
      const id = crypto.randomUUID();
      setToasts((prev) => [...prev, { ...toast, id }]);
      if (autoDismissMs > 0) {
        const timeout = window.setTimeout(() => {
          toastTimeouts.current.delete(timeout);
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, autoDismissMs);
        toastTimeouts.current.add(timeout);
      }
    },
    [],
  );

  const finishPomodoroBreak = useCallback(async (taskId: string) => {
    if ((await db.tasks.get(taskId))?.user_id !== userId) return;
    const res = await completePomodoroBreak(taskId, db);
    if (res.shouldResetStretch) {
      await handlePomodoroBreakCompleted(userId, new Date(), db);
    }
  }, [userId]);

  const skipPomoBreak = useCallback(async (taskId: string) => {
    if ((await db.tasks.get(taskId))?.user_id !== userId) return;
    await skipPomodoroBreak(taskId, db);
  }, [userId]);

  const runTick = useCallback(async () => {
    const now = Date.now();

    if (!ready || tickingRef.current || isPageFrozen() || (!isPageForeground() && !backgroundRuntime)) return;
    tickingRef.current = true;
    const generation = generationRef.current;
    const stale = () => generation !== generationRef.current;

    try {
      const nowDate = new Date(now);


      const [activeSessions, pomoStates, stretchState] = await Promise.all([
        db.time_sessions.where('user_id').equals(userId).filter(s => s.deleted_at === null && s.ended_at === null).toArray(),
        db.pomo_runtime_state.where('user_id').equals(userId).toArray(),
        db.stretch_runtime_state.get(userId),
      ]);

      if (stale()) return;
      const needsSeconds = activeSessions.length > 0 || pomoStates.length > 0 || stretchState?.status === 'resting';
      setNowMs(previous => needsSeconds || Math.floor(previous / 60000) !== Math.floor(now / 60000) ? now : previous);
      const taskIds = new Set<string>();
      for (const s of activeSessions) {
        if (s.deleted_at === null && s.ended_at === null) {
          taskIds.add(s.task_id);
        }
      }
      for (const p of pomoStates) {
        taskIds.add(p.task_id);
      }

      // 1 & 2. Target Duration & Pomodoro Work/Break events
      for (const taskId of taskIds) {
        const result = await evaluateTimerTick(taskId, nowDate, db, userId);

        if (stale()) return;
        if (result.event === 'target_reached' && result.task) {
          void sendLocalNotification(
            'Hoàn thành mục tiêu',
            `Đã đạt mục tiêu cho "${result.task.title}"`,
          );
          pushToast(
            {
              message: `Hoàn thành mục tiêu "${result.task.title}"`,
              tone: 'success',
              action: {
                label: 'Làm thêm (Overtime)',
                onClick: async () => {
                  if (actionContextRef.current.userId !== userId || actionContextRef.current.logicalDate !== logicalDate) return;
                  await startTimer({
                    taskId,
                    mode: 'stopwatch',
                    now: new Date(),
                    database: db,
                  });
                },
              },
            },
            10000,
          );
        } else if (result.event === 'pomo_work_completed' && result.task) {
          const breakLabel =
            result.pomoState?.phase === 'long_break' ? 'nghỉ dài' : 'nghỉ ngắn';
          void sendLocalNotification(
            'Hết phiên Pomodoro',
            `"${result.task.title}" chuyển sang ${breakLabel}`,
          );
          pushToast({
            message: `Xong phiên Pomodoro "${result.task.title}" — chuyển sang ${breakLabel}`,
            tone: 'info',
          });
        } else if (result.event === 'pomo_break_completed' && result.task) {
          void sendLocalNotification(
            'Hết giờ nghỉ Pomodoro',
            `Sẵn sàng quay lại "${result.task.title}"`,
          );
          pushToast(
            {
              message: `Hết giờ nghỉ Pomodoro cho "${result.task.title}"`,
              tone: 'warning',
              action: {
                label: 'Hoàn tất nghỉ',
                onClick: async () => {
                  await finishPomodoroBreak(taskId);
                },
              },
            },
            10000,
          );
        }
      }

      // 3 & 4. Scheduled / Deadline & Periodic alerts (throttle to every 15s when idle)
      const isIdle =
        activeSessions.length === 0 &&
        pomoStates.length === 0 &&
        stretchState?.status !== 'resting' &&
        stretchState?.status !== 'prompting';
      const shouldRunSlowChecks = !isIdle || now - lastAlertCheckMsRef.current >= 15000;

      if (shouldRunSlowChecks) {
        lastAlertCheckMsRef.current = now;

        const scheduledDue = await evaluateScheduledTimeAlerts({
          userId,
          logicalDate,
          notifiedTaskIds: new Set(),
          now: nowDate,
          database: db,
        });

        if (stale()) return;
        for (const item of scheduledDue) {
          if (soundEnabled) playTaskCompleteChime();
          const title = item.is_deadline
            ? `Sắp/đến hạn (${item.scheduled_time})`
            : `Đến giờ dự kiến (${item.scheduled_time})`;
          void sendLocalNotification(title, item.task.title);
          pushToast(
            {
              message: `${title}: "${item.task.title}"`,
              tone: item.is_deadline ? 'warning' : 'info',
            },
            8000,
          );
        }

        // 4. Periodic incomplete-task alert (no Quiet Hours, auto-stops at 100%)
        const periodic = await evaluatePeriodicAlert({
          userId,
          logicalDate,
          lastAlertAt: lastPeriodicAlertAtRef.current,
          now: nowDate,
          database: db,
        });

        if (stale()) return;
        if (periodic.shouldAlert) {
          lastPeriodicAlertAtRef.current = nowDate;
          if (soundEnabled) playTaskCompleteChime();
          const topTitle = periodic.topTasks[0]?.title;
          const body = topTitle
            ? `Còn ${periodic.remainingCount}/${periodic.totalCount} việc chưa xong (ưu tiên: ${topTitle})`
            : `Còn ${periodic.remainingCount}/${periodic.totalCount} việc chưa xong`;
          void sendLocalNotification('Nhắc việc định kỳ Cadence', body);
          pushToast({ message: body, tone: 'info' }, 7000);
        }
      }

      // 5. Stretch Break 60m & completion events
      if (stale()) return;
      const stretchTick = await evaluateStretchTick(userId, nowDate, db);
      if (stale()) return;
      if (stretchTick.event === 'stretch_prompt') {
        void sendLocalNotification(
          'Đến lúc đứng dậy giãn cơ!',
          'Bạn đã ngồi làm việc liên tục đủ thời gian cấu hình.',
        );
      } else if (stretchTick.event === 'stretch_break_completed') {
        void sendLocalNotification(
          'Hết giờ nghỉ giãn cơ',
          'Bạn có thể quay lại làm việc ngay.',
        );
      }
    } finally {
      tickingRef.current = false;
    }
  }, [
    ready,
    userId,
    logicalDate,
    soundEnabled,
    pushToast,
    finishPomodoroBreak,
    backgroundRuntime,
  ]);

  useEffect(() => {
    generationRef.current++;
    if (isPageFrozen() || (!isPageForeground() && !backgroundRuntime)) return;
    const tick = () => { void runTick().catch(error => {
      if (!isPageFrozen()) console.error('[Cadence Runtime]', error);
    }); };
    tick();
    const intervalId = window.setInterval(() => {
      tick();
    }, 1000);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      generationRef.current++;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [runTick, pageRevision, backgroundRuntime]);

  return {
    nowMs,
    toasts,
    pushToast,
    dismissToast,
    finishPomodoroBreak,
    skipPomoBreak,
    backgroundAudio,
    backgroundRuntime,
  };
}
