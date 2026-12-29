import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SunDatabase } from '@sun/data';
import { SunApp } from '../src/App';
import { type AuthController, type AuthUser } from '../src/data/auth';
import { SunStore } from '../src/data/store';

let seq = 0;
const dbs: SunDatabase[] = [];

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

// Authenticated user for mandatory account mode (signup complete)
const authUser: AuthUser = {
  id: 'test-user',
  email: 'test@example.com',
  name: 'Test User',
  // signupOnboarding is optional and only set to `true` when onboarding is in progress
  // Omitting it means onboarding is complete
};

// Create a fake auth controller for tests
function createFakeAuthController(user: AuthUser | null, configured = true): AuthController {
  return {
    configured: configured as boolean,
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

// The locked screen that comes back if Equipos is turned off.
vi.mock('../src/features', async (load) => ({
  ...(await load<typeof import('../src/features')>()),
  EQUIPOS_ENABLED: false,
}));

describe('EquiposScreen (F1-10)', () => {
  it('renders Solsticio AEquipos card, feature list and persists notify interest offline', async () => {
    const dbName = `sun-equipos-test-${++seq}`;
    const db = new SunDatabase(dbName);
    dbs.push(db);
    const store = new SunStore({ db });
    await store.refresh();
    await store.savePrefs({ onboardingDone: true });

    const initialHtml = renderToStaticMarkup(
      <SunApp
        initialRoute="equipos"
        store={store}
        auth={createFakeAuthController(authUser, true)}
      />,
    );
    expect(initialHtml).toContain('Próximamente · plan pago');
    expect(initialHtml).toContain('Equipos');
    expect(initialHtml).toContain('Calendario compartido del servicio');
    expect(initialHtml).toContain('Cambiá guardias con un toque');
    expect(initialHtml).toContain('Las guardias llegan solas a tu calendario');
    expect(initialHtml).toContain('Avisame cuando esté');
    expect(initialHtml).toContain('aria-pressed="false"');

    await store.savePrefs({ equiposNotify: true });

    // Reopen fresh DB & store instance to prove local persistence
    const dbReload = new SunDatabase(dbName);
    dbs.push(dbReload);
    const reloaded = new SunStore({ db: dbReload });
    await reloaded.refresh();

    expect(reloaded.getSnapshot().prefs.equiposNotify).toBe(true);
    const notifiedHtml = renderToStaticMarkup(
      <SunApp
        initialRoute="equipos"
        store={reloaded}
        auth={createFakeAuthController(authUser, true)}
      />,
    );
    expect(notifiedHtml).toContain('Te vamos a avisar');
    expect(notifiedHtml).toContain('aria-pressed="true"');
  });

  it('shows the Solsticio onboarding on a fresh device and leaves it once done (F1-7)', async () => {
    const db = new SunDatabase(`sun-onb-test-${++seq}`);
    dbs.push(db);
    const store = new SunStore({ db });
    await store.refresh();
    // Fresh store has no prefs, onboardingDone is false by default

    const fresh = renderToStaticMarkup(
      <SunApp store={store} auth={createFakeAuthController(null, false)} />,
    );
    expect(fresh).toContain('Tus guardias y lo que te deben, en un solo lugar.');
    expect(fresh).toContain('Página 1 de 3');

    await store.savePrefs({ onboardingDone: true });
    const after = renderToStaticMarkup(
      <SunApp
        initialRoute="equipos"
        store={store}
        auth={createFakeAuthController(authUser, true)}
      />,
    );
    expect(after).not.toContain('Página 1 de 3');
    expect(after).toContain('Avisame cuando esté');
  });
});
