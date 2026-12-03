import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@sun/data';
import { createAuthController, createBrowserSupabaseClient } from '../src/data/auth';

describe('Supabase Auth controller (F3-2 / F3-7)', () => {
  it('stays safely disabled when env vars are missing', async () => {
    expect(createBrowserSupabaseClient('', '')).toBeNull();
    const ctrl = createAuthController(null);
    expect(ctrl.configured).toBe(false);
    expect(await ctrl.getUser()).toBeNull();
    expect(await ctrl.signInWithGoogle()).toEqual({ ok: false, message: 'not_configured' });
    expect(await ctrl.signOut()).toEqual({ ok: true });
    expect(await ctrl.deleteAccount()).toEqual({ ok: true });
  });

  it('delegates Google OAuth, email auth, recovery, signOut and deleteAccount to SupabaseClient', async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const fakeAuth = {
      getSession: vi.fn().mockResolvedValue({
        data: {
          session: {
            user: {
              id: 'u-1',
              email: 'laura@correo.py',
              user_metadata: { full_name: 'Dra. Laura Giménez' },
            },
          },
        },
      }),
      onAuthStateChange: vi
        .fn()
        .mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
      signInWithOAuth: vi.fn().mockResolvedValue({ error: null }),
      signUp: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      signInWithPassword: vi.fn().mockResolvedValue({ error: null }),
      resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
      resend: vi.fn().mockResolvedValue({ error: null }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
    };
    const fakeClient = { auth: fakeAuth, rpc } as unknown as SupabaseClient;

    const ctrl = createAuthController(fakeClient);
    expect(ctrl.configured).toBe(true);

    const user = await ctrl.getUser();
    expect(user).toEqual({
      id: 'u-1',
      email: 'laura@correo.py',
      name: 'Dra. Laura Giménez',
    });

    expect(await ctrl.signInWithGoogle()).toEqual({ ok: true });
    expect(fakeAuth.signInWithOAuth).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'google' }),
    );

    expect(await ctrl.signUpWithEmail('laura@correo.py', '12345678')).toEqual({
      ok: true,
      needsConfirmation: true,
    });
    expect(await ctrl.signInWithEmail('laura@correo.py', '12345678')).toEqual({ ok: true });
    expect(await ctrl.resetPassword('laura@correo.py')).toEqual({ ok: true });
    expect(await ctrl.resendConfirmation('laura@correo.py')).toEqual({ ok: true });

    expect(await ctrl.deleteAccount()).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('delete_my_account');
    expect(fakeAuth.signOut).toHaveBeenCalled();
  });
});
