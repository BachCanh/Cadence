import type { User } from '@supabase/supabase-js';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { db } from '@/db/dexie';
import { bootstrapAccountData } from '@/sync/accountBootstrap';
import { subscribeOutboxEnqueued } from '@/db/repositories/outbox';
import { ensureUserSeed } from '@/db/seed';
import {
  cleanAuthParamsFromUrl,
  getCurrentSession,
  onAuthStateChange,
  setAccountPassword,
  signInWithEmail,
  signInWithGoogle,
  signOut,
  signUpWithEmail,
} from '@/sync/authService';
import { mergeGuestDataToUser } from '@/sync/guestMerge';
import { isSupabaseConfigured, supabase } from '@/sync/supabaseClient';
import {
  flushOutbox,
  getLastSyncedAt,
  pullRemoteChanges,
  subscribeRealtimeChanges,
  syncAll,
} from '@/sync/syncEngine';
import { LOCAL_GUEST_USER_ID } from '@/types/models';
import { usePageLifecycle } from '@/hooks/usePageLifecycle';
import { isPageForeground, isPageFrozen } from '@/runtime/pageLifecycle';
import { audioPlayer } from '@/utils/sound';
import { SyncCancelledError } from '@/sync/syncEngine';

export type SyncStatus = 'guest' | 'offline' | 'syncing' | 'synced' | 'error';

export interface AuthSyncContextValue {
  user: User | null;
  activeUserId: string;
  isGuest: boolean;
  isAccountReady: boolean;
  isSupabaseConfigured: boolean;
  isOnline: boolean;
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  syncError: string | null;
  syncNow: () => Promise<void>;
  signInWithGoogle: typeof signInWithGoogle;
  signInWithEmail: typeof signInWithEmail;
  signUpWithEmail: typeof signUpWithEmail;
  setAccountPassword: typeof setAccountPassword;
  signOut: () => Promise<void>;
}

const AuthSyncContext = createContext<AuthSyncContextValue | null>(null);

/** Last session Supabase persisted locally, so a returning user needs no network round-trip to open the app. */
function readStoredUser(): User | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !/^sb-.+-auth-token$/.test(key)) continue;
      const user = (JSON.parse(localStorage.getItem(key) ?? 'null') as { user?: User } | null)?.user;
      if (user?.id) return user;
    }
  } catch { /* corrupt or unavailable storage: fall back to the network check */ }
  return null;
}

const BOOT_GATE_MAX_MS = 6000;

function canSyncNow(): boolean {
  const audio = audioPlayer.getSnapshot();
  return !isPageFrozen() && (isPageForeground() || audio.focusPlaying || audio.alarmPlaying);
}

export function AuthSyncProvider({ children }: { children: ReactNode }) {
  usePageLifecycle();
  const audioStatus = useSyncExternalStore(audioPlayer.subscribe, audioPlayer.getSnapshot);
  const isActive = !isPageFrozen() && (isPageForeground() || audioStatus.focusPlaying || audioStatus.alarmPlaying);
  const [user, setUser] = useState<User | null>(() => (isSupabaseConfigured ? readStoredUser() : null));
  const [isAuthChecked, setIsAuthChecked] = useState<boolean>(
    () => !isSupabaseConfigured,
  );
  const [bootstrappedUserId, setBootstrappedUserId] = useState<string | null>(
    null,
  );
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('guest');
  const [lastSyncedAt, setLastSyncedAtState] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const initializedUserRef = useRef<string | null>(null);

  const userId = user?.id ?? null;
  const currentUserRef = useRef<string | null>(userId);
  currentUserRef.current = userId;
  const activeUserId = userId ?? LOCAL_GUEST_USER_ID;
  const isGuest = userId === null;
  const isAccountReady = userId ? bootstrappedUserId === userId : isAuthChecked;

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setIsAuthChecked(true);
      return;
    }

    let active = true;
    let authRevision = 0;

    // Register auth state listener BEFORE getCurrentSession (React 19 StrictMode safe)
    const unsub = onAuthStateChange((event, session) => {
      if (!active) return;
      authRevision++;
      currentUserRef.current = session?.user.id ?? null;
      if (event === 'SIGNED_OUT') {
        setUser(null);
      } else if (session?.user) {
        cleanAuthParamsFromUrl();
        setUser(session.user);
      } else if (event === 'INITIAL_SESSION') {
        setUser(null);
      }
      setIsAuthChecked(true);
    });

    const sessionRevision = authRevision;
    void getCurrentSession()
      .then((session) => {
        if (!active || sessionRevision !== authRevision) return;
        currentUserRef.current = session?.user.id ?? null;
        if (session?.user) {
          cleanAuthParamsFromUrl();
          setUser(session.user);
        }
        setIsAuthChecked(true);
      })
      .catch((err) => {
        console.error('[Cadence Auth] Failed to get session:', err);
        if (active) {
          setIsAuthChecked(true);
        }
      });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  const runSync = useCallback(async (uid: string, fullSync: boolean) => {
    const isCurrent = () => currentUserRef.current === uid && canSyncNow();
    if (!isCurrent()) return;
    if (!isSupabaseConfigured || !supabase) {
      setSyncStatus('offline');
      return;
    }
    if (!navigator.onLine) {
      setSyncStatus('offline');
      return;
    }

    setSyncStatus('syncing');
    setSyncError(null);
    try {
      await syncAll(uid, undefined, db, { fullSync, isCurrent });
      if (!isCurrent()) return;
      setLastSyncedAtState(getLastSyncedAt(uid));
      setSyncStatus('synced');
    } catch (err) {
      if (!isCurrent() || err instanceof SyncCancelledError) return;
      console.error('[Cadence Sync]', err);
      if (currentUserRef.current !== uid) return;
      setSyncError(err instanceof Error ? err.message : 'Sync failed');
      setSyncStatus('error');
    }
  }, []);

  const syncNow = useCallback(async () => {
    if (!userId || !isSupabaseConfigured || !supabase) {
      setSyncStatus('guest');
      return;
    }
    await runSync(userId, true);
  }, [userId, runSync]);

  useEffect(() => {
    if (!userId) {
      initializedUserRef.current = null;
      setBootstrappedUserId(null);
      setSyncStatus('guest');
      setSyncError(null);
      setLastSyncedAtState(null);
      return;
    }

    if (!isSupabaseConfigured || !supabase) {
      setBootstrappedUserId(userId);
      setSyncStatus('offline');
      return;
    }
    if (!isActive) return;

    const uid = userId;
    let cancelled = false;
    let gateTimer: number | null = null;
    let unsubRealtime = () => {};
    const isCurrent = () => !cancelled && currentUserRef.current === uid && canSyncNow();

    const bootstrapUserSync = async () => {
      setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
      setSyncError(null);
      try {
        gateTimer = window.setTimeout(() => { if (isCurrent()) setBootstrappedUserId(uid); }, BOOT_GATE_MAX_MS);
        const readyKey = `cadence_account_ready/${uid}`;
        let seenBefore = false;
        try { seenBefore = localStorage.getItem(readyKey) === '1'; } catch { /* storage unavailable */ }
        // Data seeded by an earlier bootstrap proves this device already holds the account.
        if (!seenBefore) seenBefore = Boolean(await db.user_settings.get(uid).catch(() => undefined));
        if (!isCurrent()) return;
        if (seenBefore && initializedUserRef.current !== uid) {
          setBootstrappedUserId(uid);
        }
        if (initializedUserRef.current !== uid) {
          const completed = await bootstrapAccountData({
            isCurrent,
            pull: async () => { if (navigator.onLine) await pullRemoteChanges(uid, undefined, db, { fullSync: true, isCurrent }); },
            mergeGuest: () => mergeGuestDataToUser(uid, db),
            seed: async () => {
              await ensureUserSeed(uid, db);
              if (isCurrent()) setBootstrappedUserId(uid);
            },
            push: async () => {
              initializedUserRef.current = uid;
              if (navigator.onLine) await syncAll(uid, undefined, db, { fullSync: true, skipPull: true, isCurrent });
            },
          });
          if (!completed) return;
          try { localStorage.setItem(readyKey, '1'); } catch { /* storage unavailable */ }
        } else if (navigator.onLine) {
          await syncAll(uid, undefined, db, { isCurrent });
        }

        if (isCurrent()) {
          setLastSyncedAtState(getLastSyncedAt(uid));
          setSyncStatus(navigator.onLine ? 'synced' : 'offline');
        }
      } catch (err) {
        if (!isCurrent() || err instanceof SyncCancelledError) return;
        console.error('[Cadence Sync]', err);
        if (cancelled || currentUserRef.current !== uid) return;
        await ensureUserSeed(uid, db);
        if (isCurrent()) {
          setSyncError(err instanceof Error ? err.message : 'Sync failed');
          setSyncStatus(navigator.onLine ? 'error' : 'offline');
        }
      } finally {
        if (isCurrent()) {
          setBootstrappedUserId(uid);
        }
      }
    };

    void bootstrapUserSync().catch(error => {
      if (isCurrent()) console.error('[Cadence Bootstrap]', error);
    });

    unsubRealtime = subscribeRealtimeChanges(uid, () => {
      if (cancelled || currentUserRef.current !== uid) return;
      setLastSyncedAtState(getLastSyncedAt(uid) ?? new Date().toISOString());
    }, supabase, db, isCurrent);

    let flushTimer: number | null = null;
    let flushing = false;
    let flushAgain = false;
    const enqueueFlush = (enqueuedUserId: string) => {
      if (enqueuedUserId !== uid || !navigator.onLine || !isCurrent()) return;
      if (initializedUserRef.current !== uid) return;
      if (flushing) { flushAgain = true; return; }

      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
      }
      flushTimer = window.setTimeout(() => {
        flushTimer = null;
        if (!isCurrent() || !navigator.onLine) return;
        flushing = true;
        setSyncStatus('syncing');
        void flushOutbox(uid, undefined, db, { isCurrent })
          .then(({ pushedCount }) => {
            if (!isCurrent()) return;
            if (pushedCount > 0) {
              setLastSyncedAtState(new Date().toISOString());
            }
            setSyncError(null);
            setSyncStatus('synced');
          })
          .catch((err) => {
            if (!isCurrent() || err instanceof SyncCancelledError) return;
            console.error('[Cadence Sync]', err);
            if (cancelled) return;
            setSyncError(err instanceof Error ? err.message : 'Sync failed');
            setSyncStatus(navigator.onLine ? 'error' : 'offline');
          }).finally(() => {
            flushing = false;
            if (flushAgain) { flushAgain = false; enqueueFlush(uid); }
          });
      }, 1200);
    };
    const unsubOutbox = subscribeOutboxEnqueued(enqueueFlush);

    const onOnline = () => {
      void runSync(uid, false);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void runSync(uid, false);
      }
    };

    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    const intervalId = window.setInterval(() => {
      if (navigator.onLine) {
        void runSync(uid, false);
      }
    }, 15000);

    return () => {
      cancelled = true;
      if (gateTimer !== null) window.clearTimeout(gateTimer);
      unsubRealtime();
      unsubOutbox();
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
      }
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(intervalId);
    };
  }, [userId, runSync, isActive]);

  const handleSignOut = useCallback(async () => {
    await signOut();
    setUser(null);
    setBootstrappedUserId(null);
    setSyncStatus('guest');
  }, []);

  return (
    <AuthSyncContext.Provider
      value={{
        user,
        activeUserId,
        isGuest,
        isAccountReady,
        isSupabaseConfigured,
        isOnline,
        syncStatus,
        lastSyncedAt,
        syncError,
        syncNow,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        setAccountPassword,
        signOut: handleSignOut,
      }}
    >
      {children}
    </AuthSyncContext.Provider>
  );
}

export function useAuthSync(): AuthSyncContextValue {
  const ctx = useContext(AuthSyncContext);
  if (!ctx) {
    throw new Error('useAuthSync must be used within AuthSyncProvider');
  }
  return ctx;
}
