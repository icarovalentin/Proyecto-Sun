// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunApp } from '../src/App';
import { GuestMigrationScreen } from '../src/components/GuestMigrationScreen';
import { openAccountStore } from '../src/data/accountStorage';
import type { AuthController, AuthUser } from '../src/data/auth';
import { SunProvider } from '../src/data/SunContext';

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
  window.history.replaceState(null, '', '#/calendario');
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:sun-test'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: vi.fn(),
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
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
    const dialog = await screen.findByRole('dialog', { name: '¿Guardaste tu copia?' });
    expect(await within(dialog).findByRole('status')).toHaveTextContent(
      'La copia JSON fue preparada',
    );
    expect(await guest.db.institutions.count()).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: 'Todavía no guardé la copia' }));
    const dialog2 = await screen.findByRole('dialog', {
      name: 'Respaldá tus guardias en una cuenta',
    });
    expect(await within(dialog2).findByRole('status')).toHaveTextContent(
      'Volviste sin borrar nada',
    );
    expect(await guest.db.institutions.count()).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: 'Exportar copia JSON' }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Sí, guardé la copia y quiero borrar los datos de visitante',
      }),
    );

    await waitFor(async () => expect(await guest.db.institutions.count()).toBe(0));
    const start = await screen.findByRole('button', { name: 'Entrar' });
    expect(start).toBeInTheDocument();
    expect(start).toHaveAttribute('data-guest-migration-focus', 'onboarding');
    expect(start).toHaveFocus();
    expect(screen.queryByRole('dialog', { name: '¿Guardaste tu copia?' })).toBeNull();
    const success = await screen.findByText(
      'Los datos de visitante fueron borrados. Tu copia de seguridad está guardada.',
    );
    expect(success).toHaveAttribute('role', 'status');
    expect(success).toHaveAttribute('aria-live', 'polite');
    expect(success).toHaveAttribute('aria-atomic', 'true');
    expect(success.closest('[role="dialog"]')).toBeNull();

    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(success).toBeEmptyDOMElement());
    expect(success).toHaveAttribute('role', 'status');
  });

  it('moves focus into the mandatory dialog, traps Tab and restores focus on exit', async () => {
    const guest = await seedGuest();
    const previous = document.createElement('button');
    previous.textContent = 'Previous focus';
    document.body.append(previous);
    previous.focus();

    const view = render(<SunApp store={guest} auth={fakeAuth(null)} remote={null} />);
    try {
      const dialog = await screen.findByRole('dialog', {
        name: 'Respaldá tus guardias en una cuenta',
      });
      expect(dialog).toHaveFocus();
      expect(dialog).toHaveAttribute('aria-describedby', 'guest-migrate-description');
      expect(document.getElementById('guest-migrate-description')).toHaveTextContent(
        'Tus datos locales siguen a salvo',
      );

      const first = screen.getByRole('button', { name: 'Crear cuenta y migrar' });
      const last = screen.getByRole('button', { name: 'Exportar copia JSON' });
      last.focus();
      fireEvent.keyDown(dialog, { key: 'Tab' });
      expect(first).toHaveFocus();
      fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
      expect(last).toHaveFocus();

      view.unmount();
      expect(previous).toHaveFocus();
    } finally {
      view.unmount();
      previous.remove();
    }
  });

  it.each([
    { action: 'Crear cuenta y migrar', heading: 'Creá tu cuenta' },
    { action: 'Ya tengo cuenta', heading: 'Hola de nuevo' },
  ])('moves focus to the account heading after $action', async ({ action, heading }) => {
    const guest = await seedGuest();
    render(<SunApp store={guest} auth={fakeAuth(null)} remote={null} />);

    fireEvent.click(await screen.findByRole('button', { name: action }));
    const accountHeading = await screen.findByRole('heading', { name: heading });
    expect(accountHeading).toHaveAttribute('data-guest-migration-focus', 'entrar');
    expect(accountHeading).toHaveFocus();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await guest.db.institutions.count()).toBe(1);
  });

  it('migrates into the authenticated account before clearing the guest workspace', async () => {
    window.history.replaceState(null, '', '#/equipos');
    const guest = await seedGuest();
    const account = openAccountStore(accountId);
    await account.refresh();
    const importBackup = account.importBackupJson.bind(account);
    let releaseImport!: () => void;
    const importGate = new Promise<void>((resolve) => (releaseImport = resolve));
    vi.spyOn(account, 'importBackupJson').mockImplementation(async (json) => {
      await importGate;
      return importBackup(json);
    });
    render(<SunApp store={account} auth={fakeAuth(authUser)} remote={null} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Migrar mis datos a esta cuenta' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Respaldá tus guardias en una cuenta',
    });
    expect(await within(dialog).findByRole('status')).toHaveTextContent(
      'Estamos migrando tus datos a esta cuenta',
    );
    releaseImport();

    await waitFor(async () => expect(await account.db.institutions.count()).toBe(1));
    await waitFor(async () => expect(await guest.db.institutions.count()).toBe(0));
    expect((await account.refresh()).institutions[0]?.name).toBe('IPS Ingavi');
    expect(
      screen.queryByRole('dialog', { name: 'Respaldá tus guardias en una cuenta' }),
    ).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toHaveAttribute('data-guest-migration-focus', 'calendario'),
    );
    expect(window.location.hash).toBe('#/calendario');
    expect(document.activeElement).toHaveAttribute('role', 'group');
    expect(document.activeElement?.closest('.sol-main')).not.toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    const success = await screen.findByText(
      'Tus datos fueron migrados a la cuenta. Los datos de visitante fueron borrados.',
    );
    expect(success).toHaveAttribute('role', 'status');
    expect(success).toHaveAttribute('aria-live', 'polite');
    expect(success).toHaveAttribute('aria-atomic', 'true');
    expect(success.closest('[role="dialog"]')).toBeNull();
  });

  it.each([{ desktop: false }, { desktop: true }])(
    'focuses the populated calendar grid after migration (desktop: $desktop)',
    async ({ desktop }) => {
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: desktop && query.includes('960px'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
      const guest = await seedGuest();
      const institution = (await guest.refresh()).institutions[0]!;
      await guest.saveGuardia(institution.id, { date: '2026-12-01', start: '07:00', end: '19:00' });
      const account = openAccountStore(accountId);
      await account.refresh();
      render(<SunApp store={account} auth={fakeAuth(authUser)} remote={null} />);
      fireEvent.click(
        await screen.findByRole('button', { name: 'Migrar mis datos a esta cuenta' }),
      );
      const grid = await screen.findByRole('grid');
      await waitFor(() => expect(grid).toHaveFocus());
      expect(grid).toHaveAttribute('data-guest-migration-focus', 'calendario');
      expect(grid.classList.contains('sol-cal-grid')).toBe(!desktop);
      vi.unstubAllGlobals();
    },
  );

  it('preserves guest data and shows an error when account migration fails', async () => {
    const guest = await seedGuest();
    const account = openAccountStore(accountId);
    await account.refresh();
    vi.spyOn(account, 'importBackupJson').mockRejectedValueOnce(new Error('import failed'));
    render(<SunApp store={account} auth={fakeAuth(authUser)} remote={null} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Migrar mis datos a esta cuenta' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Tus datos de visitante siguen guardados');
    expect(alert).toHaveAttribute('style', expect.stringContaining('background: var(--bad-bg)'));
    expect(alert).toHaveAttribute('style', expect.stringContaining('color: var(--bad-ink)'));
    expect(await guest.db.institutions.count()).toBe(1);
    expect(await account.db.institutions.count()).toBe(0);
  });

  it('shows an export error without offering deletion when backup creation fails', async () => {
    const guest = await seedGuest();
    vi.spyOn(guest, 'exportBackupJson').mockRejectedValueOnce(new Error('export failed'));
    render(
      <SunProvider store={guest} auth={fakeAuth(null)} remote={null}>
        <GuestMigrationScreen
          backup={null}
          onCreateAccount={vi.fn()}
          onSignIn={vi.fn()}
          onDone={vi.fn()}
        />
      </SunProvider>,
    );

    const exportButton = await screen.findByRole('button', { name: 'Exportar copia JSON' });
    exportButton.focus();
    fireEvent.click(exportButton);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Tus datos de visitante siguen guardados',
    );
    expect(screen.queryByRole('button', { name: /Sí, guardé la copia/ })).toBeNull();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(exportButton).toHaveFocus();
    expect(exportButton).toHaveAttribute('aria-disabled', 'false');
    expect(await guest.db.institutions.count()).toBe(1);
  });

  it('keeps the unauthenticated gate and guest data after a reload', async () => {
    const guest = await seedGuest();
    const first = render(<SunApp store={guest} auth={fakeAuth(null)} remote={null} />);
    expect(await screen.findByRole('button', { name: 'Exportar copia JSON' })).toBeInTheDocument();
    first.unmount();

    const reloaded = openAccountStore(null);
    render(<SunApp store={reloaded} auth={fakeAuth(null)} remote={null} />);
    expect(
      await screen.findByRole('dialog', { name: 'Respaldá tus guardias en una cuenta' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Página 1 de 3' })).toBeNull();
    expect(await reloaded.db.institutions.count()).toBe(1);
  });

  it('retries a failed guest lookup without losing data', async () => {
    const guest = await seedGuest();
    const account = openAccountStore(accountId);
    await account.refresh();
    const databaseExists = SunDatabase.exists.bind(SunDatabase);
    let failGuestRead = true;
    vi.spyOn(SunDatabase, 'exists').mockImplementation(async (name) => {
      if (failGuestRead && name === 'sun:guest') {
        failGuestRead = false;
        throw new Error('storage unavailable');
      }
      return databaseExists(name);
    });
    render(<SunApp store={account} auth={fakeAuth(authUser)} remote={null} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Buscar mis datos de nuevo' }));
    expect(
      await screen.findByRole('button', { name: 'Migrar mis datos a esta cuenta' }),
    ).toBeInTheDocument();
    expect(await guest.db.institutions.count()).toBe(1);
    expect(await account.db.institutions.count()).toBe(0);
  });
});
