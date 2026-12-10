import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';

export function cleanAuthParamsFromUrl(): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) {
    return;
  }

  const url = new URL(window.location.href);
  let changed = false;

  if (url.hash) {
    const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
    if (
      hashParams.has('access_token') ||
      hashParams.has('refresh_token') ||
      hashParams.has('expires_in') ||
      hashParams.has('token_type')
    ) {
      url.hash = '';
      changed = true;
    }
  }

  for (const param of ['code', 'state', 'error', 'error_code', 'error_description']) {
    if (url.searchParams.has(param)) {
      url.searchParams.delete(param);
      changed = true;
    }
  }

  if (changed) {
    const cleanUrl = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(null, '', cleanUrl);
  }
}

export async function signInWithGoogle() {
  if (!supabase) {
    const error = new Error('Supabase chưa được cấu hình');
    console.error('[Cadence Auth] signInWithGoogle:', error);
    return { data: { provider: 'google' as const, url: null }, error };
  }
  const result = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin,
    },
  });
  if (result.error) {
    console.error('[Cadence Auth] signInWithGoogle failed:', result.error);
  }
  return result;
}

export async function signInWithEmail(email: string, password: string) {
  if (!supabase) {
    return { data: { user: null, session: null }, error: new Error('Supabase chưa được cấu hình') };
  }
  return supabase.auth.signInWithPassword({ email, password });
}

export async function signUpWithEmail(email: string, password: string) {
  if (!supabase) {
    return { data: { user: null, session: null }, error: new Error('Supabase chưa được cấu hình') };
  }
  return supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: window.location.origin,
    },
  });
}

export async function setAccountPassword(userId: string, password: string) {
  if (!supabase) {
    return { data: { user: null }, error: new Error('Supabase chưa được cấu hình') };
  }
  const { data, error } = await supabase.auth.getSession();
  if (error) return { data: { user: null }, error };
  if (!data.session || data.session.user.id !== userId) {
    return { data: { user: null }, error: new Error('Phiên đăng nhập đã thay đổi. Vui lòng đăng nhập lại rồi thử thiết lập mật khẩu.') };
  }
  return supabase.auth.updateUser({ password });
}

export async function signOut() {
  if (!supabase) {
    return { error: null };
  }
  return supabase.auth.signOut();
}

export async function getCurrentSession(): Promise<Session | null> {
  if (!supabase) {
    return null;
  }
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    console.error('[Cadence Auth] getSession failed:', error);
    return null;
  }
  if (data.session) {
    cleanAuthParamsFromUrl();
  }
  return data.session ?? null;
}

export function onAuthStateChange(
  callback: (event: AuthChangeEvent, session: Session | null) => void,
): () => void {
  if (!supabase) {
    return () => {};
  }
  const { data } = supabase.auth.onAuthStateChange(callback);
  return () => data.subscription.unsubscribe();
}
