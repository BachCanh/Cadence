import { useCallback, useEffect, useState } from 'react';
import { db } from '@/db/dexie';
import { updateUserSettings } from '@/db/repositories/settingsRepo';
import type { ThemeMode } from '@/types/models';

export function useTheme(userId: string, theme: ThemeMode = 'system') {
  const [systemDark, setSystemDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    setSystemDark(mq.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  const resolvedTheme: 'light' | 'dark' =
    theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

  useEffect(() => {
    const root = document.documentElement;
    if (resolvedTheme === 'dark') {
      root.classList.add('dark');
      root.dataset.theme = 'dark';
    } else {
      root.classList.remove('dark');
      root.dataset.theme = 'light';
    }
  }, [resolvedTheme]);

  const setTheme = useCallback(
    async (nextTheme: ThemeMode) => {
      await updateUserSettings(userId, { theme: nextTheme }, db);
    },
    [userId],
  );

  return { theme, resolvedTheme, setTheme };
}
