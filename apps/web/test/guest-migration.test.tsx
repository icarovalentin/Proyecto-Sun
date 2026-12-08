// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunApp } from '../src/App';
import { openAccountStore } from '../src/data/accountStorage';
import type { AuthController, AuthUser } from '../src/data/auth';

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
  const account = openAccountStore(accountId);
  await account.db.delete();
  const guest = openAccountStore(null);
  await guest.db.delete();
});

describe('mandatory guest last call', () => {
  it('keeps guest data after download and erases it only after explicit export confirmation', async () => {
    const guest = await seedGuest();
    render(<SunApp store={guest} auth={fakeAuth(null)} remote={null} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Exportar copia JSON' }));
    expect(await screen.findByText('¿Guardaste tu copia?')).toBeInTheDocument();
    expect(await guest.db.institutions.count()).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: 'Todavía no guardé la copia' }));
    expect(await guest.db.institutions.count()).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: 'Exportar copia JSON' }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Sí, guardé la copia y quiero borrar los datos de visitante',
      }),
    );

    await waitFor(async () => expect(await guest.db.institutions.count()).toBe(0));
    expect(await screen.findByText('Empezar')).toBeInTheDocument();
  });

  it('migrates into the authenticated account before clearing the guest workspace', async () => {
    const guest = await seedGuest();
    const account = openAccountStore(accountId);
    await account.refresh();
    render(<SunApp store={account} auth={fakeAuth(authUser)} remote={null} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Migrar mis datos a esta cuenta' }));

    await waitFor(async () => expect(await account.db.institutions.count()).toBe(1));
    await waitFor(async () => expect(await guest.db.institutions.count()).toBe(0));
    expect((await account.refresh()).institutions[0]?.name).toBe('IPS Ingavi');
    expect(
      screen.queryByRole('dialog', { name: 'Respaldá tus guardias en una cuenta' }),
    ).toBeNull();
  });

  it('preserves guest data and shows an error when account migration fails', async () => {
    const guest = await seedGuest();
    const account = openAccountStore(accountId);
    await account.refresh();
    vi.spyOn(account, 'importBackupJson').mockRejectedValueOnce(new Error('import failed'));
    render(<SunApp store={account} auth={fakeAuth(authUser)} remote={null} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Migrar mis datos a esta cuenta' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Tus datos de visitante siguen guardados',
    );
    expect(await guest.db.institutions.count()).toBe(1);
    expect(await account.db.institutions.count()).toBe(0);
  });
});
