import { useLiveQuery } from '@/hooks/useForegroundLiveQuery';
import { useEffect, useState } from 'react';
import { db } from '@/db/dexie';
import { ensureUserSeed } from '@/db/seed';
import { generateRecurringTasksForDate } from '@/engines/dayLifecycleEngine';
import type { UserSettings } from '@/types/models';
import { getLogicalDate } from '@/utils/logicalDate';
import { isPageForeground } from '@/runtime/pageLifecycle';
import { usePageLifecycle } from './usePageLifecycle';

export interface AppBootstrapState {
  ready: boolean;
  userId: string;
  settings: UserSettings | undefined;
  logicalDate: string;
}

export function useAppBootstrap(
  userId: string,
  nowMs: number,
  enabled = true,
): AppBootstrapState {
  const pageRevision = usePageLifecycle();
  const [readyUserId, setReadyUserId] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setReadyUserId(null);
      return;
    }
    if (!isPageForeground()) return;
    let active = true;
    void ensureUserSeed(userId, db).then(() => {
      if (active) setReadyUserId(userId);
    }).catch(error => {
      if (active && isPageForeground()) console.error('[Cadence Seed]', error);
    });
    return () => {
      active = false;
    };
  }, [userId, enabled, pageRevision]);

  const seedReady = enabled && readyUserId === userId;

  const settings = useLiveQuery(
    () => (seedReady ? db.user_settings.get(userId) : undefined),
    [userId, seedReady],
  );

  const cutoffMinutes = settings?.day_cutoff_minutes ?? 0;
  const logicalDate = getLogicalDate(new Date(nowMs), cutoffMinutes);

  useEffect(() => {
    if (!seedReady || !settings || !isPageForeground()) return;
    void generateRecurringTasksForDate(userId, logicalDate, new Date(nowMs), db).catch(error => {
      if (isPageForeground()) console.error('[Cadence Recurring]', error);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedReady, userId, logicalDate, Boolean(settings), pageRevision]);

  return {
    ready: seedReady && settings !== undefined,
    userId,
    settings,
    logicalDate,
  };
}
