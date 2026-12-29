// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SunDatabase } from '@sun/data';
import { DEFAULT_TIMES } from '@sun/core';
import { SunStore } from '../src/data/store';
import type { AuthController, AuthUser } from '../src/data/auth';
import { SunApp } from '../src/App';
import { createSwUpdateController, isPageFormDirty } from '../src/pwa/swUpdate';
import type { AppRoute } from '../src/routes';

vi.mock('../src/screens/CalendarioScreen', () => ({
  CalendarioScreen: ({
    onNavigate,
  }: {
    onNavigate: (route: 'registro', opts: { date: string }) => void;
  }) => (
    <button onClick={() => onNavigate('registro', { date: '2026-12-03' })}>Abrir registro</button>
  ),
}));
vi.mock('../src/screens/AjustesScreen', () => ({
  AjustesScreen: () => <div>Destino ajustes</div>,
}));
afterEach(() => cleanup());

function createFakeAuth(initialUser: AuthUser | null) {
  const user = initialUser;
  const listeners = new Set<
    (u: AuthUser | null, event: 'INITIAL_SESSION' | 'SIGNED_IN' | 'SIGNED_OUT') => void
  >();
  const controller: AuthController = {
    configured: true,
    client: null,
    getUser: async () => user,
    subscribe(listener) {
      listeners.add(listener);
      // Emit INITIAL_SESSION synchronously so the app gets the user immediately
      listener(user, 'INITIAL_SESSION');
      return () => listeners.delete(listener);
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
  return { controller };
}

async function setup(initialRoute: AppRoute) {
  window.location.hash = `#/${initialRoute}`;
  window.history.replaceState({}, '', `#/${initialRoute}`);
  const db = new SunDatabase('qa-pr41-' + crypto.randomUUID());
  const store = new SunStore({ db, nativeBridge: null });
  await store.refresh();
  return { db, store, initialRoute };
}

async function setupWithInstitution(initialRoute: AppRoute) {
  window.location.hash = `#/${initialRoute}`;
  window.history.replaceState({}, '', `#/${initialRoute}`);
  const db = new SunDatabase('qa-pr41-' + crypto.randomUUID());
  const store = new SunStore({ db, nativeBridge: null });
  await store.refresh();
  await store.saveInstitution({
    name: 'Ficticia',
    color: '#123456',
    rates: {
      diurna: { semana: 10, finde: null, feriado: null },
      nocturna: { semana: null, finde: null, feriado: null },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  return { db, store, initialRoute };
}

// Authenticated user for mandatory account mode
const authUser: AuthUser = {
  id: 'test-user',
  email: 'test@example.com',
  name: 'Test User',
  // signupOnboarding: undefined means user has completed onboarding
};
const fakeAuth = createFakeAuth(authUser);

it('opens an Ajustes hash link on a fresh session', async () => {
  const { db, store, initialRoute } = await setup('ajustes');
  try {
    render(
      <SunApp initialRoute={initialRoute} store={store} auth={fakeAuth.controller} remote={null} />,
    );
    expect(await screen.findByText('Destino ajustes')).toBeTruthy();
    expect(window.location.hash).toBe('#/ajustes');
  } finally {
    cleanup();
    await db.delete();
  }
});

it('opens an Ajustes hash link on a fresh session without auth', async () => {
  const { db, store, initialRoute } = await setup('ajustes');
  try {
    const unauth = createFakeAuth(null);
    render(
      <SunApp initialRoute={initialRoute} store={store} auth={unauth.controller} remote={null} />,
    );
    // Should show onboarding for unauthenticated users (no guest data)
    expect(await screen.findByRole('button', { name: 'Página 1 de 3' })).toBeTruthy();
  } finally {
    cleanup();
    await db.delete();
  }
});
it('observes what browser back and forward do to an unsaved real Registro note', async () => {
  const { db, store, initialRoute } = await setupWithInstitution('calendario');
  try {
    render(
      <SunApp initialRoute={initialRoute} store={store} auth={fakeAuth.controller} remote={null} />,
    );
    fireEvent.click(await screen.findByText('Abrir registro'));
    fireEvent.click(await screen.findByText(/MÁS OPCIONES|MAIS OPÇÕES|MORE OPTIONS/i));
    const note = screen.getByPlaceholderText(/Opcional:|Optional:/i) as HTMLInputElement;
    expect(note).toBeTruthy();
    fireEvent.change(note, { target: { value: 'rascunho ficticio' } });
    expect(note.value).toBe('rascunho ficticio');
    window.history.back();
    await waitFor(() => expect(screen.queryByText('Abrir registro')).toBeTruthy());
    expect(isPageFormDirty(document)).toBe(true);
    expect(isPageFormDirty(document, true)).toBe(false);
    window.history.forward();
    await waitFor(() => expect(window.location.hash).toBe('#/registro'));
    expect(
      ((await screen.findByPlaceholderText(/Opcional:|Optional:/i)) as HTMLInputElement).value,
    ).toBe('rascunho ficticio');
  } finally {
    cleanup();
    await db.delete();
  }
});

it('can resume a draft after a new route replaces the forward history', async () => {
  const { db, store, initialRoute } = await setupWithInstitution('calendario');
  try {
    render(
      <SunApp initialRoute={initialRoute} store={store} auth={fakeAuth.controller} remote={null} />,
    );
    fireEvent.click(await screen.findByText('Abrir registro'));
    fireEvent.click(await screen.findByText(/MÁS OPCIONES|MAIS OPÇÕES|MORE OPTIONS/i));
    fireEvent.change(screen.getByPlaceholderText(/Opcional:|Optional:/i), {
      target: { value: 'outra nota ficticia' },
    });
    window.history.back();
    await screen.findByText('Abrir registro');
    window.history.pushState({}, '', '#/ajustes');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await screen.findByText('Destino ajustes');
    fireEvent.click(
      await screen.findByRole('button', { name: /Continuar registro|Continue shift/i }),
    );
    expect(
      ((await screen.findByPlaceholderText(/Opcional:|Optional:/i)) as HTMLInputElement).value,
    ).toBe('outra nota ficticia');
  } finally {
    cleanup();
    await db.delete();
  }
});

it('asks before discarding and releases the update guard after confirmation', async () => {
  const { db, store, initialRoute } = await setupWithInstitution('calendario');
  try {
    render(
      <SunApp initialRoute={initialRoute} store={store} auth={fakeAuth.controller} remote={null} />,
    );
    fireEvent.click(await screen.findByText('Abrir registro'));
    fireEvent.click(await screen.findByText(/MÁS OPCIONES|MAIS OPÇÕES|MORE OPTIONS/i));
    fireEvent.change(screen.getByPlaceholderText(/Opcional:|Optional:/i), {
      target: { value: 'nota para descartar' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Cerrar|Fechar|Close/i }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: /Descartar borrador|Descartar rascunho|Discard draft/i,
      }),
    );
    let dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Cancelar|Cancel/i }));
    expect(isPageFormDirty(document)).toBe(true);
    expect(createSwUpdateController({ doc: document, isOnline: () => true }).applyUpdate()).toBe(
      'confirm-dirty',
    );
    fireEvent.click(screen.getByRole('button', { name: /Continuar registro|Continue shift/i }));
    expect(
      ((await screen.findByPlaceholderText(/Opcional:|Optional:/i)) as HTMLInputElement).value,
    ).toBe('nota para descartar');
    fireEvent.click(screen.getByRole('button', { name: /Cerrar|Fechar|Close/i }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: /Descartar borrador|Descartar rascunho|Discard draft/i,
      }),
    );
    dialog = await screen.findByRole('alertdialog');
    fireEvent.click(
      within(dialog).getByRole('button', {
        name: /Descartar borrador|Descartar rascunho|Discard draft/i,
      }),
    );
    await waitFor(() => expect(isPageFormDirty(document)).toBe(false));
    expect(createSwUpdateController({ doc: document, isOnline: () => true }).applyUpdate()).toBe(
      'no-waiting',
    );
    expect(screen.queryByRole('button', { name: /Continuar registro|Continue shift/i })).toBeNull();
    expect(await db.guardias.count()).toBe(0);
  } finally {
    cleanup();
    await db.delete();
  }
});

it('removes the pending draft after saving the actual registro', async () => {
  const { db, store, initialRoute } = await setupWithInstitution('calendario');
  try {
    render(
      <SunApp initialRoute={initialRoute} store={store} auth={fakeAuth.controller} remote={null} />,
    );
    fireEvent.click(await screen.findByText('Abrir registro'));
    fireEvent.click(await screen.findByText(/MÁS OPCIONES|MAIS OPÇÕES|MORE OPTIONS/i));
    fireEvent.change(screen.getByPlaceholderText(/Opcional:|Optional:/i), {
      target: { value: 'nota guardada' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Guardar guardia|Salvar plantão|Save shift/i }),
    );
    await waitFor(async () => expect(await db.guardias.count()).toBe(1));
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: /Continuar registro|Continue shift/i }),
      ).toBeNull(),
    );
    await waitFor(() => expect(isPageFormDirty(document)).toBe(false));
  } finally {
    cleanup();
    await db.delete();
  }
});

it('extracts a valid invite deep link and removes it from the visible URL', async () => {
  const { takeEquiposInviteFromUrl } = await import('../src/routes');
  const token = 'a'.repeat(64);
  window.history.replaceState({}, '', `#/equipos?invite=${token}`);
  expect(takeEquiposInviteFromUrl()).toBe(token);
  expect(window.location.hash).toBe('#/equipos');
});
it('rejects malformed invite links', async () => {
  const { takeEquiposInviteFromUrl } = await import('../src/routes');
  window.history.replaceState({}, '', '#/equipos?invite=not-valid');
  expect(takeEquiposInviteFromUrl()).toBe('');
  expect(window.location.hash).toBe('#/equipos');
});
