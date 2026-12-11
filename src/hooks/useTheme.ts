import { useCallback, useEffect, useState } from 'react';
import { db } from '@/db/dexie';
import { updateUserSettings } from '@/db/repositories/settingsRepo';
import type { ThemeMode } from '@/types/models';

export type UiStyle = 'chronograph' | 'liquid-glass';

const UI_STYLE_STORAGE_KEY = 'cadence:ui-style';

function readStoredUiStyle(): UiStyle {
  if (typeof window === 'undefined') return 'liquid-glass';
  try {
    const raw = window.localStorage.getItem(UI_STYLE_STORAGE_KEY);
    if (raw === 'chronograph') return 'chronograph';
    return 'liquid-glass';
  } catch {
    return 'liquid-glass';
  }
}

export function useTheme(userId: string, theme: ThemeMode = 'system') {
  const [systemDark, setSystemDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  const [uiStyle, setUiStyleState] = useState<UiStyle>(readStoredUiStyle);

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
    root.dataset.style = uiStyle;

    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      const color =
        uiStyle === 'liquid-glass'
          ? resolvedTheme === 'dark'
            ? '#000000'
            : '#f2f2f7'
          : resolvedTheme === 'dark'
            ? '#0e0d0b'
            : '#f7f5f0';
      metaThemeColor.setAttribute('content', color);
    }
  }, [resolvedTheme, uiStyle]);

  const setTheme = useCallback(
    async (nextTheme: ThemeMode) => {
      await updateUserSettings(userId, { theme: nextTheme }, db);
    },
    [userId],
  );

  const setUiStyle = useCallback((nextStyle: UiStyle) => {
    setUiStyleState(nextStyle);
    try {
      window.localStorage.setItem(UI_STYLE_STORAGE_KEY, nextStyle);
    } catch {
      // Ignore storage quota / private mode errors
    }
  }, []);

  return { theme, resolvedTheme, setTheme, uiStyle, setUiStyle };
}
