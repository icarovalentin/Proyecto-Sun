import { createSupabaseClient, type SupabaseClient } from '@sun/data';

export interface AuthUser {
  id: string;
  email: string | null;
  name: string | null;
}

export type AuthResult = { ok: true; needsConfirmation?: boolean } | { ok: false; message: string };

export interface AuthController {
  readonly configured: boolean;
  readonly client: SupabaseClient | null;
  getUser(): Promise<AuthUser | null>;
  subscribe(listener: (user: AuthUser | null) => void): () => void;
  signInWithGoogle(): Promise<AuthResult>;
  signUpWithEmail(email: string, password: string): Promise<AuthResult>;
  signInWithEmail(email: string, password: string): Promise<AuthResult>;
  resetPassword(email: string): Promise<AuthResult>;
  resendConfirmation(email: string): Promise<AuthResult>;
  signOut(): Promise<AuthResult>;
  deleteAccount(): Promise<AuthResult>;
}

function mapSupabaseUser(
  raw: { id: string; email?: string | null; user_metadata?: Record<string, unknown> } | null,
): AuthUser | null {
  if (!raw) return null;
  const meta = raw.user_metadata ?? {};
  const nameRaw = meta.full_name ?? meta.name;
  return {
    id: raw.id,
    email: raw.email ?? null,
    name: typeof nameRaw === 'string' && nameRaw.trim() ? nameRaw.trim() : null,
  };
}

/**
 * Creates a browser Supabase client when VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are configured.
 * Returns null in offline builds and unit tests so the app never fails without env vars.
 */
export function createBrowserSupabaseClient(
  url = import.meta.env.VITE_SUPABASE_URL as string | undefined,
  anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
): SupabaseClient | null {
  if (typeof window === 'undefined') return null;
  const cleanUrl = url?.trim();
  const cleanKey = anonKey?.trim();
  if (!cleanUrl || !cleanKey) return null;
  return createSupabaseClient(cleanUrl, cleanKey);
}

/**
 * Wraps Supabase Auth + self-service account deletion RPC behind a uniform interface.
 */
export function createAuthController(client: SupabaseClient | null): AuthController {
  const origin = () => (typeof window !== 'undefined' ? window.location.origin : '');

  return {
    configured: client !== null,
    client,

    async getUser() {
      if (!client) return null;
      const { data } = await client.auth.getSession();
      return mapSupabaseUser(data.session?.user ?? null);
    },

    subscribe(listener) {
      if (!client) return () => {};
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        listener(mapSupabaseUser(session?.user ?? null));
      });
      return () => data.subscription.unsubscribe();
    },

    async signInWithGoogle() {
      if (!client) return { ok: false, message: 'not_configured' };
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: origin() },
      });
      return error ? { ok: false, message: error.message } : { ok: true };
    },

    async signUpWithEmail(email, password) {
      if (!client) return { ok: false, message: 'not_configured' };
      const { data, error } = await client.auth.signUp({
        email: email.trim(),
        password,
        options: { emailRedirectTo: origin() },
      });
      if (error) return { ok: false, message: error.message };
      return { ok: true, needsConfirmation: !data.session };
    },

    async signInWithEmail(email, password) {
      if (!client) return { ok: false, message: 'not_configured' };
      const { error } = await client.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      return error ? { ok: false, message: error.message } : { ok: true };
    },

    async resetPassword(email) {
      if (!client) return { ok: false, message: 'not_configured' };
      const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${origin()}/#/entrar`,
      });
      return error ? { ok: false, message: error.message } : { ok: true };
    },

    async resendConfirmation(email) {
      if (!client) return { ok: false, message: 'not_configured' };
      const { error } = await client.auth.resend({
        type: 'signup',
        email: email.trim(),
      });
      return error ? { ok: false, message: error.message } : { ok: true };
    },

    async signOut() {
      if (!client) return { ok: true };
      const { error } = await client.auth.signOut();
      return error ? { ok: false, message: error.message } : { ok: true };
    },

    async deleteAccount() {
      if (!client) return { ok: true };
      const { error } = await client.rpc('delete_my_account');
      if (error) return { ok: false, message: error.message };
      await client.auth.signOut();
      return { ok: true };
    },
  };
}
