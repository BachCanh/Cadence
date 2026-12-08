import { useLiveQuery as useDexieLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { isPageForeground, isPageFrozen } from '@/runtime/pageLifecycle';
import { usePageLifecycle } from './usePageLifecycle';

export function useLiveQuery<T>(querier: () => Promise<T> | T, deps?: unknown[]): T | undefined;
export function useLiveQuery<T, TDefault>(querier: () => Promise<T> | T, deps: unknown[], defaultResult: TDefault, background?: boolean): T | TDefault;
export function useLiveQuery<T, TDefault>(
  querier: () => Promise<T> | T,
  deps: unknown[] = [],
  defaultResult?: TDefault,
  background = false,
): T | TDefault | undefined {
  const revision = usePageLifecycle();
  const query = useMemo(() => querier, deps);
  const cache = useMemo<{ value: T | TDefault | undefined }>(() => ({ value: defaultResult }), deps);
  const result = useDexieLiveQuery(async () => {
    if (isPageFrozen() || (!background && !isPageForeground())) return cache.value;
    try {
      const value = await query();
      cache.value = value;
      return value;
    } catch (error) {
      if (isPageFrozen() || (!background && !isPageForeground())) return cache.value;
      throw error;
    }
  }, [query, cache, revision, background], defaultResult);
  return result === undefined ? cache.value : result;
}
