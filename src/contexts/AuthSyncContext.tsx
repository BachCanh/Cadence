import type { User } from '@supabase/supabase-js';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { db } from '@/db/dexie';
import { subscribeOutboxEnqueued } from '@/db/repositories/outbox';
import { ensureUserSeed } from '@/db/seed';
import {
  cleanAuthParamsFromUrl,
  getCurrentSession,
  onAuthStateChange,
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
  signOut: () => Promise<void>;
}

const AuthSyncContext = createContext<AuthSyncContextValue | null>(null);

export function AuthSyncProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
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

  const activeUserId = user?.id ?? LOCAL_GUEST_USER_ID;
  const isGuest = user === null;
  const isAccountReady = user ? bootstrappedUserId === user.id : isAuthChecked;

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

    // Register auth state listener BEFORE getCurrentSession (React 19 StrictMode safe)
    const unsub = onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT') {
        setUser(null);
      } else if (session?.user) {
        cleanAuthParamsFromUrl();
        setUser(session.user);
      } else if (event === 'INITIAL_SESSION') {
        setUser((prev) => prev ?? null);
      }
      setIsAuthChecked(true);
    });

    void getCurrentSession()
      .then((session) => {
        if (!active) return;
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

  const syncNow = useCallback(async () => {
    if (!user || !isSupabaseConfigured || !supabase) {
      setSyncStatus('guest');
      return;
    }
    if (!navigator.onLine) {
      setSyncStatus('offline');
      return;
    }

    setSyncStatus('syncing');
    setSyncError(null);
    try {
      await syncAll(user.id, undefined, db);
      setLastSyncedAtState(getLastSyncedAt(user.id));
      setSyncStatus('synced');
    } catch (err) {
      console.error('[Cadence Sync]', err);
      setSyncError(err instanceof Error ? err.message : 'Sync failed');
      setSyncStatus('error');
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      initializedUserRef.current = null;
      setBootstrappedUserId(null);
      setSyncStatus('guest');
      setSyncError(null);
      setLastSyncedAtState(null);
      return;
    }

    if (!isSupabaseConfigured || !supabase) {
      setBootstrappedUserId(user.id);
      setSyncStatus('offline');
      return;
    }

    const uid = user.id;
    let cancelled = false;
    let unsubRealtime = () => {};

    const bootstrapUserSync = async () => {
      setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
      setSyncError(null);
      try {
        if (initializedUserRef.current !== uid) {
          if (navigator.onLine) {
            await pullRemoteChanges(uid, undefined, db, { fullSync: true });
          }
          await mergeGuestDataToUser(uid, db);
          await ensureUserSeed(uid, db);
          if (navigator.onLine) {
            await flushOutbox(uid, undefined, db);
          }
          initializedUserRef.current = uid;
        } else if (navigator.onLine) {
          await syncAll(uid, undefined, db);
        }

        if (!cancelled) {
          setLastSyncedAtState(getLastSyncedAt(uid));
          setSyncStatus(navigator.onLine ? 'synced' : 'offline');
        }
      } catch (err) {
        console.error('[Cadence Sync]', err);
        await ensureUserSeed(uid, db);
        if (!cancelled) {
          setSyncError(err instanceof Error ? err.message : 'Sync failed');
          setSyncStatus(navigator.onLine ? 'error' : 'offline');
        }
      } finally {
        if (!cancelled) {
          setBootstrappedUserId(uid);
        }
      }
    };

    void bootstrapUserSync();

    unsubRealtime = subscribeRealtimeChanges(uid, () => {
      setLastSyncedAtState(getLastSyncedAt(uid) ?? new Date().toISOString());
    });

    let flushTimer: number | null = null;
    const unsubOutbox = subscribeOutboxEnqueued((enqueuedUserId) => {
      if (enqueuedUserId !== uid || !navigator.onLine) return;
      if (initializedUserRef.current !== uid) return;

      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
      }
      flushTimer = window.setTimeout(() => {
        flushTimer = null;
        if (cancelled || !navigator.onLine) return;
        setSyncStatus('syncing');
        void flushOutbox(uid, undefined, db)
          .then(({ pushedCount }) => {
            if (cancelled) return;
            if (pushedCount > 0) {
              setLastSyncedAtState(new Date().toISOString());
            }
            setSyncError(null);
            setSyncStatus('synced');
          })
          .catch((err) => {
            console.error('[Cadence Sync]', err);
            if (cancelled) return;
            setSyncError(err instanceof Error ? err.message : 'Sync failed');
            setSyncStatus(navigator.onLine ? 'error' : 'offline');
          });
      }, 1200);
    });

    const onOnline = () => {
      void syncNow();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void syncNow();
      }
    };

    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    const intervalId = window.setInterval(() => {
      if (navigator.onLine) {
        void syncNow();
      }
    }, 15000);

    return () => {
      cancelled = true;
      unsubRealtime();
      unsubOutbox();
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
      }
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(intervalId);
    };
  }, [user, syncNow]);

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
