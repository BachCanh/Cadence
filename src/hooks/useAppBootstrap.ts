import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db } from '@/db/dexie';
import { ensureUserSeed } from '@/db/seed';
import { generateRecurringTasksForDate } from '@/engines/dayLifecycleEngine';
import type { UserSettings } from '@/types/models';
import { getLogicalDate } from '@/utils/logicalDate';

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
  const [readyUserId, setReadyUserId] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setReadyUserId(null);
      return;
    }
    let active = true;
    setReadyUserId(null);
    void ensureUserSeed(userId, db).then(() => {
      if (active) setReadyUserId(userId);
    });
    return () => {
      active = false;
    };
  }, [userId, enabled]);

  const seedReady = enabled && readyUserId === userId;

  const settings = useLiveQuery(
    () => (seedReady ? db.user_settings.get(userId) : undefined),
    [userId, seedReady],
  );

  const cutoffMinutes = settings?.day_cutoff_minutes ?? 0;
  const logicalDate = getLogicalDate(new Date(nowMs), cutoffMinutes);

  useEffect(() => {
    if (!seedReady || !settings) return;
    void generateRecurringTasksForDate(userId, logicalDate, new Date(nowMs), db);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedReady, userId, logicalDate, Boolean(settings)]);

  return {
    ready: seedReady && settings !== undefined,
    userId,
    settings,
    logicalDate,
  };
}
