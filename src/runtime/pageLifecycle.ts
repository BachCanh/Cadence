import type { CadenceDB } from '../db/dexie';

let frozen = false;
let revision = 0;
const listeners = new Set<() => void>();

export function isPageFrozen(): boolean { return frozen; }
export function isPageForeground(): boolean {
  return !frozen && (typeof document === 'undefined' || document.visibilityState !== 'hidden');
}
export function getPageRevision(): number { return revision; }
export function subscribePageLifecycle(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function publish() {
  revision++;
  listeners.forEach(listener => listener());
}

export function installPageLifecycle(database: CadenceDB): () => void {
  let disposed = false;
  let generation = 0;
  let reopening: Promise<void> | undefined;
  const resume = () => {
    if (document.visibilityState === 'hidden' || !frozen || reopening) return;
    const current = generation;
    reopening = database.open().then(() => {
      if (!disposed && current === generation) { frozen = false; publish(); }
    }).catch(error => {
      if (!disposed && current === generation) console.error('[Cadence DB] Reopen failed:', error);
    }).finally(() => {
      reopening = undefined;
      if (!disposed && current !== generation) resume();
    });
  };
  const onVisibility = () => { publish(); resume(); };
  const onFreeze = () => {
    generation++;
    frozen = true;
    publish();
    database.close({ disableAutoOpen: true });
  };
  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('freeze', onFreeze);
  document.addEventListener('resume', resume);
  window.addEventListener('pageshow', resume);
  return () => {
    disposed = true;
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('freeze', onFreeze);
    document.removeEventListener('resume', resume);
    window.removeEventListener('pageshow', resume);
  };
}
