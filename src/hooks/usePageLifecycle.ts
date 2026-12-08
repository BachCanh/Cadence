import { useSyncExternalStore } from 'react';
import { getPageRevision, subscribePageLifecycle } from '@/runtime/pageLifecycle';

export function usePageLifecycle(): number {
  return useSyncExternalStore(subscribePageLifecycle, getPageRevision, () => 0);
}
