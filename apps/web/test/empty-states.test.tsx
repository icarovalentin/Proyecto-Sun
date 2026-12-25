import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunApp } from '../src/App';
import { LogoutSheet } from '../src/components/Overlays';
import { SunStore } from '../src/data/store';
import { type AuthController, type AuthUser } from '../src/data/auth';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(start: string): Clock {
  return { now: () => start };
}

function createStore(nowIso = '2026-12-02T12:00:00Z') {
  const db = new SunDatabase(`sun-empty-test-${++seq}`);
  dbs.push(db);
  return new SunStore({ db, clock: fakeClock(nowIso), nowDate: () => new Date(nowIso) });
}

// Authenticated user for mandatory account mode
const authUser: AuthUser = {
  id: 'test-user',
  email: 'test@example.com',
  name: 'Test User',
  signupOnboarding: true,
};

// Create a fake auth controller for tests
function createFakeAuthController(user: AuthUser | null): AuthController {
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

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('Empty states 32–35 & Logout dialog 31', () => {
  it('renders empty states across Calendario, Finanzas, Resumen and Perfil when empty', async () => {
    const store = createStore();
    await store.refresh();
    await store.savePrefs({ onboardingDone: true });

    const calHtml = renderToStaticMarkup(
      <SunApp initialRoute="calendario" store={store} auth={createFakeAuthController(authUser)} />,
    );
    expect(calHtml).toContain('Tu mes está libre');
    expect(calHtml).toContain('Sin guardias este mes');
    expect(calHtml).toContain('Cargar guardia');

    const finHtml = renderToStaticMarkup(
      <SunApp initialRoute="finanzas" store={store} auth={createFakeAuthController(authUser)} />,
    );
    expect(finHtml).toContain('Todavía no hay nada que cobrar');
    expect(finHtml).toContain('Cargar guardia');

    const resHtml = renderToStaticMarkup(
      <SunApp initialRoute="resumen" store={store} auth={createFakeAuthController(authUser)} />,
    );
    expect(resHtml).toContain('Tu sol del año se arma solo');
    expect(resHtml).toContain('Cargar guardia');

    const perfilHtml = renderToStaticMarkup(
      <SunApp initialRoute="perfil" store={store} auth={createFakeAuthController(authUser)} />,
    );
    expect(perfilHtml).toContain('Sumá dónde trabajás');
    expect(perfilHtml).toContain('Agregar institución');
  });

  it('renders LogoutSheet (ref 31) with pending sync alert', () => {
    const html = renderToStaticMarkup(
      <LogoutSheet
        pendingChanges={2}
        title="¿Cerrar sesión?"
        text="Tus guardias están en la nube: las vas a ver de nuevo cuando entres con <b>laura.gimenez@correo.com</b>. En este dispositivo se borran."
        pendingText="Hay <b>2 cambios</b> sin subir. Esperá a tener conexión o se pierden."
        confirmLabel="Cerrar sesión"
        cancelLabel="Cancelar"
        busyLabel="Cerrando sesión…"
        busyNote="Un momento, no cierres Sun."
        onConfirm={async () => {}}
        onClose={() => {}}
      />,
    );
    expect(html).toContain('¿Cerrar sesión?');
    expect(html).toContain('2 cambios');
    expect(html).toContain('Cerrar sesión');
    expect(html).toContain('Cancelar');
  });
});
