import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import type { AuthUser } from '../types/cmpz';

interface SupabaseConfig {
  url: string;
  anonKey: string;
  apiBaseUrl: string;
}

const SESSION_KEY = 'cmpz_auth_session_v1';
const TOKEN_KEY = 'cmpz_auth_token_v1';
const REFRESH_TOKEN_KEY = 'cmpz_auth_refresh_token_v1';

let cachedConfig: SupabaseConfig | null | undefined;
let cachedApiBaseUrl: string | undefined;
let cachedClient: SupabaseClient | null = null;
let refreshInFlight: Promise<string | null> | null = null;
let pendingAuthError: string | null = null;

export function consumePendingAuthError(): string | null {
  const msg = pendingAuthError;
  pendingAuthError = null;
  return msg;
}

export async function getApiBaseUrl(): Promise<string> {
  if (cachedApiBaseUrl) return cachedApiBaseUrl;
  const cfg = await loadSupabaseConfig();
  if (cfg?.apiBaseUrl) {
    cachedApiBaseUrl = cfg.apiBaseUrl;
    return cachedApiBaseUrl;
  }
  const envBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  cachedApiBaseUrl = (envBase || '/api').replace(/\/+$/, '');
  return cachedApiBaseUrl;
}

export async function loadSupabaseConfig(): Promise<SupabaseConfig | null> {
  if (cachedConfig !== undefined) return cachedConfig;

  const envUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  const envKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();
  const envApi = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();

  try {
    const res = await fetch('/config.json', { cache: 'no-store' });
    if (res.ok) {
      const json = (await res.json()) as {
        supabaseUrl?: string;
        supabaseAnonKey?: string;
        apiBaseUrl?: string;
      };
      const apiBaseUrl = (json.apiBaseUrl || envApi || '/api').replace(/\/+$/, '');
      cachedApiBaseUrl = apiBaseUrl;
      if (json.supabaseUrl && json.supabaseAnonKey) {
        cachedConfig = {
          url: json.supabaseUrl.replace(/\/+$/, ''),
          anonKey: json.supabaseAnonKey,
          apiBaseUrl,
        };
        return cachedConfig;
      }
    }
  } catch {
    // No runtime config present — fall back to Vite env vars or Demo Mode.
  }

  if (envUrl && envKey) {
    const apiBaseUrl = (envApi || '/api').replace(/\/+$/, '');
    cachedApiBaseUrl = apiBaseUrl;
    cachedConfig = { url: envUrl.replace(/\/+$/, ''), anonKey: envKey, apiBaseUrl };
    return cachedConfig;
  }

  cachedConfig = null;
  return null;
}

async function getSupabaseClient(): Promise<SupabaseClient | null> {
  if (cachedClient) return cachedClient;
  const cfg = await loadSupabaseConfig();
  if (!cfg) return null;
  cachedClient = createClient(cfg.url, cfg.anonKey, {
    auth: {
      flowType: 'pkce',
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
    },
  });
  return cachedClient;
}

export function getStoredUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthUser;
    if (!parsed?.email || !parsed?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getAccessToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getRefreshToken(): string | null {
  try {
    return localStorage.getItem(REFRESH_TOKEN_KEY);
  } catch {
    return null;
  }
}

function isTokenExpiredSoon(token: string, skewSeconds = 30): boolean {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return true;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const payload = JSON.parse(atob(padded)) as { exp?: number };
    if (typeof payload.exp !== 'number') return false;
    return payload.exp * 1000 <= Date.now() + skewSeconds * 1000;
  } catch {
    return false;
  }
}

function persistSession(user: AuthUser, token: string | null, refreshToken?: string | null) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
    if (refreshToken) localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    else if (refreshToken === null) localStorage.removeItem(REFRESH_TOKEN_KEY);
  } catch {
    // Storage quota or privacy mode fallback.
  }
}

function syncFromSupabaseSession(session: Session | null): AuthUser | null {
  if (!session?.access_token || !session.user) return null;
  const user: AuthUser = {
    id: session.user.id,
    email: session.user.email || 'google-user',
    mode: 'supabase',
  };
  persistSession(user, session.access_token, session.refresh_token ?? null);
  return user;
}

export function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Resolves any active Supabase session (including PKCE ?code=... OAuth callbacks).
 * Clears stale Supabase sessions if no live session can be recovered while leaving
 * Demo Mode sessions untouched.
 */
export async function resolveSupabaseSession(): Promise<AuthUser | null> {
  if (typeof window !== 'undefined') {
    const url = new URL(window.location.href);
    const oauthErr =
      url.searchParams.get('error_description') || url.searchParams.get('error');
    if (oauthErr) {
      pendingAuthError = oauthErr.replace(/\+/g, ' ');
      url.searchParams.delete('error');
      url.searchParams.delete('error_code');
      url.searchParams.delete('error_description');
      url.searchParams.delete('state');
      window.history.replaceState({}, '', url.toString());
    }
  }

  const stored = getStoredUser();
  const client = await getSupabaseClient();
  if (!client) return stored;

  try {
    const { data } = await client.auth.getSession();
    const synced = syncFromSupabaseSession(data.session);
    if (synced) {
      // Clean OAuth ?code= / ?state= params from URL once exchanged
      if (typeof window !== 'undefined' && window.location.search.includes('code=')) {
        const url = new URL(window.location.href);
        url.searchParams.delete('code');
        url.searchParams.delete('state');
        window.history.replaceState({}, '', url.toString());
      }
      return synced;
    }
  } catch {
    // Fall through to refresh/cleanup check below
  }

  if (stored?.mode === 'demo') {
    return stored;
  }

  if (stored?.mode === 'supabase') {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return getStoredUser();
    }
    clearSession();
  }

  return null;
}

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const client = await getSupabaseClient();
      if (client) {
        try {
          const { data } = await client.auth.refreshSession();
          if (data.session?.access_token) {
            syncFromSupabaseSession(data.session);
            return data.session.access_token;
          }
        } catch {
          // Fall through to manual refresh token grant below
        }
      }

      const refreshToken = getRefreshToken();
      const cfg = await loadSupabaseConfig();
      if (!refreshToken || !cfg) {
        return null;
      }

      const res = await fetch(`${cfg.url}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: cfg.anonKey,
        },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });

      if (!res.ok) {
        return null;
      }

      const payload = (await res.json()) as {
        access_token?: string;
        refresh_token?: string;
        user?: { id: string; email?: string };
      };

      if (!payload.access_token) {
        return null;
      }

      const existing = getStoredUser();
      const user: AuthUser = {
        id: payload.user?.id || existing?.id || 'supabase-user',
        email: payload.user?.email || existing?.email || '',
        mode: 'supabase',
      };
      persistSession(user, payload.access_token, payload.refresh_token ?? refreshToken);
      return payload.access_token;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function getValidAccessToken(): Promise<string | null> {
  const token = getAccessToken();
  if (!token) return null;
  if (isTokenExpiredSoon(token)) {
    return await refreshAccessToken();
  }
  return token;
}

export function enterDemoMode(email = 'demo@cmpz.studio'): AuthUser {
  const user: AuthUser = {
    id: 'demo-workspace-user',
    email,
    mode: 'demo',
  };
  persistSession(user, null, null);
  return user;
}

interface AuthActionResult {
  user?: AuthUser;
  requiresVerification?: boolean;
  error?: string;
}

export async function signInWithGoogle(): Promise<{ error?: string }> {
  const client = await getSupabaseClient();
  if (!client) {
    return {
      error:
        'Supabase credentials are not configured yet. Set SUPABASE_URL and SUPABASE_ANON_KEY to use Google login.',
    };
  }

  try {
    const redirectTo =
      typeof window !== 'undefined' ? `${window.location.origin}/` : undefined;
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        queryParams: {
          access_type: 'offline',
          prompt: 'select_account',
        },
      },
    });
    if (error) {
      return { error: error.message };
    }
    return {};
  } catch {
    return { error: 'Unable to start Google sign-in. Please try again.' };
  }
}

export async function signInWithEmail(email: string, password: string): Promise<AuthActionResult> {
  const client = await getSupabaseClient();
  if (!client) {
    return {
      error:
        'Supabase credentials are not configured yet (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY). Use Continue in Demo Mode below to explore all dashboards.',
    };
  }

  try {
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error || !data.session || !data.user) {
      return { error: error?.message || 'Invalid email or password.' };
    }
    const user = syncFromSupabaseSession(data.session);
    return user ? { user } : { error: 'Unable to establish session.' };
  } catch {
    return { error: 'Unable to reach authentication service. Try again or use Demo Mode.' };
  }
}

export async function signUpWithEmail(email: string, password: string): Promise<AuthActionResult> {
  const client = await getSupabaseClient();
  if (!client) {
    return {
      error:
        'Supabase credentials are not configured yet (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY). Use Continue in Demo Mode below.',
    };
  }

  try {
    const { data, error } = await client.auth.signUp({ email, password });
    if (error) {
      return { error: error.message || 'Could not create account.' };
    }
    if (!data.session) {
      return { requiresVerification: true };
    }
    const user = syncFromSupabaseSession(data.session);
    return user ? { user } : { requiresVerification: true };
  } catch {
    return { error: 'Network error while creating account. Try again or use Demo Mode.' };
  }
}

export async function requestPasswordReset(email: string): Promise<{ ok: boolean; message: string }> {
  const client = await getSupabaseClient();
  if (!client) {
    return {
      ok: true,
      message: `Password reset preview sent to ${email} (configure Supabase env vars to enable live delivery).`,
    };
  }

  try {
    const redirectTo =
      typeof window !== 'undefined' ? `${window.location.origin}/?view=auth` : undefined;
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) {
      return { ok: false, message: error.message || 'Unable to send reset email.' };
    }
    return { ok: true, message: `Check ${email} for your password reset link.` };
  } catch {
    return { ok: false, message: 'Network error sending reset email.' };
  }
}

export async function signOutUser(): Promise<void> {
  const client = await getSupabaseClient();
  clearSession();
  if (!client) return;
  try {
    await client.auth.signOut();
  } catch {
    // Session is already cleared locally.
  }
}
