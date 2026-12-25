import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_TIMES, rateFor, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunApp } from '../src/App';
import { type AuthController, type AuthUser } from '../src/data/auth';
import { SunStore, ValidationException } from '../src/data/store';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(start: string): Clock {
  const t = Date.parse(start);
  return { now: () => new Date(t).toISOString() };
}

function createDevice(name = `sun-perf-test-${++seq}`) {
  const db = new SunDatabase(name);
  dbs.push(db);
  return {
    db,
    name,
    store: new SunStore({
      db,
      clock: fakeClock('2026-12-02T12:00:00Z'),
      nowDate: () => new Date('2026-12-02T12:00:00Z'),
    }),
  };
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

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

describe('Perfil, Instituciones & Ajustes (F1-6)', () => {
  it('creating an institution with only base rate works and inherits correctly (R5/D16)', async () => {
    const { store } = createDevice();
    await store.refresh();

    const soloBase = await store.saveInstitution({
      name: 'Sanatorio La Costa',
      color: '#2F6FED',
      rates: {
        diurna: { semana: 75_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 15,
    });

    expect(rateFor(soloBase.rates, 'nocturna', 'feriado')).toBe(75_000);
    const g = await store.saveGuardia(soloBase.id, {
      date: '2026-12-08',
      start: '19:00',
      end: '07:00',
    });
    expect(g.amount).toBe(900_000);
  });

  it('exports and imports JSON backup preserving profile, institutions, guardias, cobros & prefs', async () => {
    const src = createDevice();
    await src.store.refresh();
    await src.store.saveProfile({ displayName: 'Dra. Laura Giménez' });
    await src.store.savePrefs({ profession: 'Clínica médica', city: 'Asunción', theme: 'oscuro' });
    const ips = await src.store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: null, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: null, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await src.store.saveGuardia(ips.id, { date: '2026-12-08', start: '07:00', end: '19:00' });
    await src.store.markBatchPaid(ips.id, '2026-12', { paidOn: '2026-12-28' });

    const json = await src.store.exportBackupJson();

    const dest = createDevice();
    await dest.store.refresh();
    const summary = await dest.store.importBackupJson(json);
    expect(summary).toEqual({ institutions: 1, guardias: 1, cobros: 1 });

    const snap = dest.store.getSnapshot();
    expect(snap.profile?.displayName).toBe('Dra. Laura Giménez');
    expect(snap.prefs.profession).toBe('Clínica médica');
    expect(snap.prefs.theme).toBe('oscuro');
    expect(snap.institutions[0]?.name).toBe('IPS Ingavi');
    expect(snap.guardias[0]?.amount).toBe(960_000);
    expect(snap.batches[0]?.status).toBe('cobrado');

    await expect(dest.store.importBackupJson('not json')).rejects.toBeInstanceOf(
      ValidationException,
    );
  });

  it('renders Perfil, Institucion and Ajustes screens in Solsticio style', async () => {
    const { store } = createDevice();
    await store.refresh();
    await store.saveProfile({ displayName: 'Dra. Laura Giménez' });
    await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: 110_000, feriado: 110_000 },
        nocturna: { semana: 90_000, finde: 120_000, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });

    const perfilHtml = renderToStaticMarkup(
      <SunApp initialRoute="perfil" store={store} auth={createFakeAuthController(authUser)} />,
    );
    expect(perfilHtml).toContain('Dra. Laura Giménez');
    expect(perfilHtml).toContain('IPS Ingavi');
    expect(perfilHtml).toContain('Paga el día 10 · desde ₲\u00a075.000/h');

    const instHtml = renderToStaticMarkup(
      <SunApp initialRoute="institucion" store={store} auth={createFakeAuthController(authUser)} />,
    );
    expect(instHtml).toContain('TARIFA POR HORA');
    expect(instHtml).toContain('Día de pago');

    const ajustesHtml = renderToStaticMarkup(
      <SunApp initialRoute="ajustes" store={store} auth={createFakeAuthController(authUser)} />,
    );
    expect(ajustesHtml).toContain('Ajustes');
    expect(ajustesHtml).toContain('Paraguay');
    expect(ajustesHtml).toContain('Más países pronto');
    expect(ajustesHtml).toContain('Exportar copia de seguridad (JSON)');
  });
});
