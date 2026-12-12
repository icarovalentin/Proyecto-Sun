// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunApp } from '../src/App';
import { openAccountStore } from '../src/data/accountStorage';
import type { AuthController, AuthUser } from '../src/data/auth';
import type { NativeKvRow } from '../src/data/nativeSqlite';

const mirrors = vi.hoisted(() => new Map<string, NativeKvRow[]>());
const nativeFailures = vi.hoisted(() => ({ wipeAll: false }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => 'android', isNativePlatform: () => true },
  registerPlugin: (name: string) =>
    name === 'SunSqlite'
      ? {
          dumpLegacy: async () => ({ rows: [] }),
          dumpAll: async ({ accountId }: { accountId: string }) => ({
            rows: structuredClone(mirrors.get(accountId) ?? []),
          }),
          saveSnapshot: async ({ accountId, rows }: { accountId: string; rows: NativeKvRow[] }) => {
            mirrors.set(accountId, structuredClone(rows));
          },
          wipeAll: async ({ accountId }: { accountId: string }) => {
            if (nativeFailures.wipeAll) throw new Error('native wipe failed');
            mirrors.delete(accountId);
          },
          eraseAccount: async ({ accountId }: { accountId: string }) => {
            mirrors.delete(accountId);
          },
        }
      : {},
}));

const accountId = 'aaaaaaaa-0000-4000-8000-000000000001';
const authUser: AuthUser = {
  id: accountId,
  email: 'ana@example.com',
  name: 'Ana',
};

function fakeAuth(user: AuthUser | null): AuthController {
  return {
    configured: true,
    client: null,
    getUser: async () => user,
    subscribe(listener) {
      listener(user, 'INITIAL_SESSION');
      return () => {};
    },
    watchCallbacks: () => () => {},
    isRecovering: () => false,
    updatePassword: async () => ({ ok: true }),
    cancelRecovery: async () => ({ ok: true }),
    signInWithGoogle: async () => ({ ok: true }),
    signUpWithEmail: async () => ({ ok: true }),
    signInWithEmail: async () => ({ ok: true }),
    resetPassword: async () => ({ ok: true }),
    resendConfirmation: async () => ({ ok: true }),
    signOut: async () => ({ ok: true }),
    deleteAccount: async () => ({ ok: true }),
  };
}

async function seedGuest() {
  const guest = openAccountStore(null);
  await guest.refresh();
  await guest.saveInstitution({
    name: 'IPS Ingavi',
    color: '#0F9D8A',
    rates: {
      diurna: { semana: 50_000, finde: null, feriado: null },
      nocturna: { semana: null, finde: null, feriado: null },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  return guest;
}

beforeEach(() => {
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:sun-test'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: vi.fn(),
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  nativeFailures.wipeAll = false;
  mirrors.clear();
  await openAccountStore(accountId).db.delete();
  await openAccountStore(null).db.delete();
});

describe('native mandatory guest last call', () => {
  it('refuses unverifiable blob export and preserves guest data', async () => {
    const guest = await seedGuest();
    render(<SunApp store={guest} auth={fakeAuth(null)} remote={null} />);

    expect(
      await screen.findByRole('dialog', { name: 'Respaldá tus guardias en una cuenta' }),
    ).toHaveAccessibleDescription(/En Android, creá una cuenta o entrá con tu correo/);
    expect(screen.queryByRole('button', { name: 'Exportar copia JSON' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Crear cuenta y migrar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ya tengo cuenta' })).toBeInTheDocument();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    expect(await guest.db.institutions.count()).toBe(1);
    expect(mirrors.has('guest')).toBe(true);
  });

  it('shows native wipe failure in the migration gate and preserves the guest mirror', async () => {
    const guest = await seedGuest();
    const account = openAccountStore(accountId);
    await account.refresh();
    nativeFailures.wipeAll = true;
    render(<SunApp store={account} auth={fakeAuth(authUser)} remote={null} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Migrar mis datos a esta cuenta' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Tus datos de visitante siguen guardados',
    );
    expect(
      screen.getByRole('dialog', { name: 'Respaldá tus guardias en una cuenta' }),
    ).toBeInTheDocument();
    expect(await guest.db.institutions.count()).toBe(1);
    expect(await account.db.institutions.count()).toBe(1);
    expect(mirrors.has('guest')).toBe(true);
  });
});
