import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_TIMES, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunApp } from '../src/App';
import { SunProvider } from '../src/data/SunContext';
import { EditarPerfilScreen } from '../src/screens/DatosScreens';
import { SunStore } from '../src/data/store';
import { isFullscreenRoute, parseHashRoute, type AppRoute } from '../src/routes';
import { type AuthController, type AuthUser } from '../src/data/auth';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(start: string): Clock {
  return { now: () => start };
}

function createStore(nowIso = '2026-12-02T12:00:00Z') {
  const db = new SunDatabase(`sun-datos-test-${++seq}`);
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

describe('Data management screens 40–43', () => {
  it('registers routes 40–43 as fullscreen hash routes', () => {
    const routes: AppRoute[] = ['editar-perfil', 'institucion-informe', 'copia', 'borrar-cuenta'];
    for (const r of routes) {
      expect(isFullscreenRoute(r)).toBe(true);
      expect(parseHashRoute(`#/${r}`)).toBe(r);
    }
  });

  it('renders screens 40, 41b, 42 and 43 matching Solsticio references', async () => {
    const store = createStore();
    await store.refresh();
    await store.saveProfile({ displayName: 'Dra. Laura Giménez' });
    await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });

    const editPerfilHtml = renderToStaticMarkup(
      <SunApp
        initialRoute="editar-perfil"
        store={store}
        auth={createFakeAuthController(authUser)}
      />,
    );
    expect(editPerfilHtml).toContain('Tu perfil');
    expect(editPerfilHtml).toContain('REGISTRO PROF.');
    expect(editPerfilHtml).toContain('Guardar perfil');

    const instInfoHtml = renderToStaticMarkup(
      <SunApp
        initialRoute="institucion-informe"
        store={store}
        auth={createFakeAuthController(authUser)}
      />,
    );
    expect(instInfoHtml).toContain('Datos del informe');
    expect(instInfoHtml).toContain('IPS Ingavi');
    expect(instInfoHtml).toContain('Guardar datos');

    const copiaHtml = renderToStaticMarkup(
      <SunApp initialRoute="copia" store={store} auth={createFakeAuthController(authUser)} />,
    );
    expect(copiaHtml).toContain('Copia de seguridad');
    expect(copiaHtml).toContain('Descargar copia');
    expect(copiaHtml).toContain('Elegí un archivo .json de Sun');

    const borrarHtml = renderToStaticMarkup(
      <SunApp
        initialRoute="borrar-cuenta"
        store={store}
        auth={createFakeAuthController(authUser)}
      />,
    );
    expect(borrarHtml).toContain('Borrar cuenta');
    expect(borrarHtml).toContain('Esto no se puede deshacer');
    expect(borrarHtml).toContain('ESCRIBÍ BORRAR PARA CONFIRMAR');
    expect(borrarHtml).toContain('Borrar mi cuenta para siempre');
  });

  it.each([
    ['es-PY', 'Volver'],
    ['es-AR', 'Volver'],
    ['pt-BR', 'Voltar'],
    ['en', 'Back'],
  ] as const)('localizes the edit profile back button for %s', async (locale, label) => {
    const store = createStore();
    await store.refresh();
    await store.saveProfile({ displayName: 'QA', locale });
    const html = renderToStaticMarkup(
      <SunProvider store={store}>
        <EditarPerfilScreen onBack={() => {}} />
      </SunProvider>,
    );
    expect(html).toContain('aria-label="' + label + '"');
  });

  it('wipes all local tables via wipeLocalData', async () => {
    const store = createStore();
    await store.refresh();
    const ips = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await store.saveGuardia(ips.id, { date: '2026-12-01', start: '07:00', end: '19:00' });
    await store.wipeLocalData();

    const snap = store.getSnapshot();
    expect(snap.institutions).toHaveLength(0);
    expect(snap.guardias).toHaveLength(0);
    expect(snap.prefs.onboardingDone).toBe(false);
  });
});
