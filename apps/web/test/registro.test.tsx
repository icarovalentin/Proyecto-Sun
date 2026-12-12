import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { COUNTRIES, DEFAULT_TIMES, holidayLookup, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunApp } from '../src/App';
import { type AuthController, type AuthUser } from '../src/data/auth';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import {
  arrowStepInWeek,
  dialGradient,
  evaluateRegistro,
  holidayResetNoticeForSelection,
  parseWholeAmount,
  registroManualAmount,
  resolveWeekSwipe,
  shiftWeek,
  toggleDateSelection,
  weekHeadingFor,
  weekStripFor,
} from '../src/guardias/registroModel';
import { RegistroScreen } from '../src/screens/RegistroScreen';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(start: string): Clock {
  const t = Date.parse(start);
  return { now: () => new Date(t).toISOString() };
}

function makeStore(clock: Clock) {
  const db = new SunDatabase(`sun-reg-test-${++seq}`);
  dbs.push(db);
  return new SunStore({ db, clock, nowDate: () => new Date('2026-12-02T12:00:00Z') });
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

describe('registroModel (F1-3)', () => {
  const pyCtx = { holidays: holidayLookup('PY'), weekendDays: [0, 6] };

  it('keeps the holiday reset notice through deselection until all dates are cleared', () => {
    const dates = ['2026-12-03'] as const;
    const batch = toggleDateSelection(dates, '2026-12-04');
    const wasCleared = holidayResetNoticeForSelection(false, batch.length, 'feriado');
    expect(wasCleared).toBe(true);
    expect(holidayResetNoticeForSelection(false, batch.length, null)).toBe(false);
    const single = toggleDateSelection(batch, '2026-12-04');
    expect(holidayResetNoticeForSelection(wasCleared, single.length, null)).toBe(true);
    const empty = toggleDateSelection(single, '2026-12-03');
    expect(holidayResetNoticeForSelection(wasCleared, empty.length, null)).toBe(false);
  });

  it('distinguishes invalid manual input from an automatic amount without changing parsing', () => {
    const currency = COUNTRIES.PY.currency;
    expect(registroManualAmount('diurna', null, currency)).toEqual({
      status: 'automatic',
      amount: null,
    });
    expect(registroManualAmount('diurna', '', currency)).toEqual({
      status: 'invalid',
      amount: null,
    });
    expect(registroManualAmount('nocturna', '-1', currency)).toEqual({
      status: 'invalid',
      amount: null,
    });
    expect(registroManualAmount('diurna', '735.000', currency)).toEqual({
      status: 'manual',
      amount: 735_000,
    });
    expect(registroManualAmount('24h', '-1', currency)).toEqual({
      status: 'automatic',
      amount: null,
    });
  });

  it('builds the same Sunday-first strip for dates from Sunday to Saturday', () => {
    expect(weekStripFor('2026-12-05')).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ]);
    expect(weekStripFor('2026-12-06')[0]).toBe('2026-12-06');
  });

  it('computes 24h IPS Ingavi Caacupé total = ₲ 2.040.000 and detects overlap / sameDay / free', async () => {
    const store = makeStore(fakeClock('2026-12-02T12:00:00Z'));
    await store.refresh();

    const ips = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });

    const eval24 = evaluateRegistro({
      institution: ips,
      date: '2026-12-08',
      blockMode: '24h',
      start: '07:00',
      end: '19:00',
      startWith24: 'diurna',
      ctx: pyCtx,
      existingGuardias: [],
    });
    expect(eval24.totalSuggested).toBe(2_040_000);
    expect(eval24.conflicts.level).toBe('free');

    // Add a night shift on Dec 3 -> overlap when planning Dec 3 nocturna, sameDay on Dec 3 diurna
    const existing = await store.saveGuardia(ips.id, {
      date: '2026-12-03',
      start: '19:00',
      end: '07:00',
    });

    const overlapEval = evaluateRegistro({
      institution: ips,
      date: '2026-12-03',
      blockMode: 'nocturna',
      start: '19:00',
      end: '07:00',
      startWith24: 'diurna',
      ctx: pyCtx,
      existingGuardias: [existing],
    });
    expect(overlapEval.conflicts.level).toBe('overlap');

    const sameDayEval = evaluateRegistro({
      institution: ips,
      date: '2026-12-03',
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
      startWith24: 'diurna',
      ctx: pyCtx,
      existingGuardias: [existing],
    });
    expect(sameDayEval.conflicts.level).toBe('sameDay');

    // Manual holiday on weekday (2026-12-01 martes) and 24h mode
    const manualHolidayWeekday = evaluateRegistro({
      institution: ips,
      date: '2026-12-01',
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
      startWith24: 'diurna',
      holidayOverride: 'feriado',
      ctx: pyCtx,
      existingGuardias: [],
    });
    expect(manualHolidayWeekday.previews[0]?.tipoDia).toBe('feriado');
    expect(manualHolidayWeekday.totalSuggested).toBe(960_000);

    const manualHoliday24h = evaluateRegistro({
      institution: ips,
      date: '2026-12-01',
      blockMode: '24h',
      start: '07:00',
      end: '19:00',
      startWith24: 'diurna',
      holidayOverride: 'feriado',
      ctx: pyCtx,
      existingGuardias: [],
    });
    expect(manualHoliday24h.totalSuggested).toBe(2_040_000);

    // Unmark official holiday (2026-12-08 Caacupé -> día hábil)
    const unmarkedOfficial = evaluateRegistro({
      institution: ips,
      date: '2026-12-08',
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
      startWith24: 'diurna',
      holidayOverride: 'no_feriado',
      ctx: pyCtx,
      existingGuardias: [],
    });
    expect(unmarkedOfficial.previews[0]?.tipoDia).toBe('semana');
    expect(unmarkedOfficial.previews[0]?.holidayName).toBeNull();
    expect(unmarkedOfficial.totalSuggested).toBe(600_000);
  });

  it('computes clock dial angles and active hour labels', () => {
    const dayDial = dialGradient('diurna', '07:00', '19:00', '#0F9D8A', '#E6DDCB');
    expect(dayDial.activeAngles).toEqual({ top: false, right: false, bottom: true, left: true });

    const nightDial = dialGradient('nocturna', '19:00', '07:00', '#0F9D8A', '#E6DDCB');
    expect(nightDial.activeAngles).toEqual({ top: true, right: true, bottom: false, left: false });
  });
});

describe('RegistroScreen rendering (F1-3)', () => {
  it('renders close button and full-screen preview with live institution & conflict alert', async () => {
    const store = makeStore(fakeClock('2026-12-02T12:00:00Z'));
    await store.refresh();

    const ips = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await store.saveGuardia(ips.id, { date: '2026-12-02', start: '07:00', end: '19:00' });

    const html = renderToStaticMarkup(
      <SunApp initialRoute="registro" store={store} auth={createFakeAuthController(authUser)} />,
    );
    expect(html).toContain('Nueva guardia');
    expect(html).toContain('VAS A GENERAR');
    expect(html).toContain('IPS Ingavi');
    expect(html).toContain('Choque de horario');
    // R7: conflicts inform and never block — "Guardar igual" stays active
    expect(html).toContain('Guardar igual');
    expect(html).toContain('₲ 600.000');
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('Automático');
    expect(html).toContain('Feriado');
    expect(html).toContain('No es feriado');
  });

  it('preserves manual holiday when editing and resets to Automático when duplicating', async () => {
    const store = makeStore(fakeClock('2026-12-02T12:00:00Z'));
    await store.refresh();

    const ips = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const manual = await store.saveGuardia(ips.id, {
      date: '2026-12-01',
      start: '07:00',
      end: '19:00',
      holidayOverride: 'feriado',
    });

    const editHtml = renderToStaticMarkup(
      <SunProvider store={store} auth={createFakeAuthController(authUser)}>
        <RegistroScreen editGuardiaId={manual.id} onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(editHtml).toContain('Feriado manual:');
    expect(editHtml).toContain('₲ 960.000');

    const dupHtml = renderToStaticMarkup(
      <SunProvider store={store} auth={createFakeAuthController(authUser)}>
        <RegistroScreen duplicateFromId={manual.id} onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(dupHtml).toContain('Tarifa automática:');
    expect(dupHtml).toContain('₲ 600.000');
  });

  it('supports week navigation across month/year boundaries, swipe thresholds, arrow keys and integer validation', () => {
    const crossesMonth = weekStripFor('2026-12-02'); // Nov 29 -> Dec 5
    expect(crossesMonth[0]).toBe('2026-11-29');
    expect(crossesMonth[6]).toBe('2026-12-05');

    const crossesYear = weekStripFor('2026-12-30'); // Dec 27 2026 -> Jan 2 2027
    expect(crossesYear[0]).toBe('2026-12-27');
    expect(crossesYear[6]).toBe('2027-01-02');
    expect(shiftWeek('2026-12-30', 1)).toBe('2027-01-06');
    expect(shiftWeek('2027-01-06', -1)).toBe('2026-12-30');

    const monthsShort: Record<string, string> = {
      '11': 'nov',
      '12': 'dic',
      '01': 'ene',
    };
    const fmt = (d: string, opts: Intl.DateTimeFormatOptions) =>
      opts.month === 'long' ? (monthsShort[d.slice(5, 7)] ?? d) : (monthsShort[d.slice(5, 7)] ?? d);
    expect(weekHeadingFor(crossesMonth, '2026-12-02', fmt)).toBe('NOV – DIC');
    expect(weekHeadingFor(crossesYear, '2026-12-02', fmt)).toBe('DIC 2026 – ENE 2027');

    // Multi-date toggle adds/removes cleanly across weeks and allows empty selection
    let sel = toggleDateSelection(['2026-12-01'], '2026-12-08');
    sel = toggleDateSelection(sel, '2027-01-02');
    expect(sel).toEqual(['2026-12-01', '2026-12-08', '2027-01-02']);
    sel = toggleDateSelection(sel, '2026-12-08');
    expect(sel).toEqual(['2026-12-01', '2027-01-02']);
    sel = toggleDateSelection(toggleDateSelection(sel, '2026-12-01'), '2027-01-02');
    expect(sel).toEqual([]);

    // Swipe & keyboard step math
    expect(resolveWeekSwipe(-52, 8)).toBe(1);
    expect(resolveWeekSwipe(48, 4)).toBe(-1);
    expect(resolveWeekSwipe(-20, 4)).toBe(0);
    expect(resolveWeekSwipe(-60, 80)).toBe(0);
    expect(arrowStepInWeek('2026-12-06', 0, 'ArrowLeft')).toEqual({
      nextDate: '2026-12-05',
      weekDelta: -1,
    });
    expect(arrowStepInWeek('2026-12-12', 6, 'ArrowRight')).toEqual({
      nextDate: '2026-12-13',
      weekDelta: 1,
    });

    // Integer PYG validation rejects decimals and negatives
    const pyCurrency = COUNTRIES.PY.currency;
    expect(parseWholeAmount('100.000', pyCurrency)).toBe(100_000);
    expect(parseWholeAmount('0', pyCurrency)).toBe(0);
    expect(parseWholeAmount('10.5', pyCurrency)).toBeNull();
    expect(parseWholeAmount('-500', pyCurrency)).toBeNull();
    expect(parseWholeAmount('-₲ 0', pyCurrency)).toBeNull();
    expect(parseWholeAmount('1₲2', pyCurrency)).toBeNull();
    expect(parseWholeAmount('abc', pyCurrency)).toBeNull();
    expect(parseWholeAmount('R$ 1.000,00', COUNTRIES.BR.currency)).toBe(100_000);
    expect(parseWholeAmount('R$ 1,00,90', COUNTRIES.BR.currency)).toBeNull();
  });

  it('evaluates per-date rates + bonificación across multiple dates and renders edit bonificación controls', async () => {
    const pyCtx = { holidays: holidayLookup('PY'), weekendDays: [0, 6] };
    const store = makeStore(fakeClock('2026-12-02T12:00:00Z'));
    await store.refresh();

    const ips = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });

    const multiEval = evaluateRegistro({
      institution: ips,
      date: '2026-12-01',
      dates: ['2026-12-01', '2026-12-05', '2026-12-08'], // weekday 600k + weekend 696k + holiday 960k
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
      startWith24: 'diurna',
      bonificacion: 50_000,
      ctx: pyCtx,
      existingGuardias: [],
    });
    expect(multiEval.previews.map((p) => p.suggestedAmount)).toEqual([650_000, 746_000, 1_010_000]);
    expect(multiEval.totalSuggested).toBe(2_406_000);

    const emptyEval = evaluateRegistro({
      institution: ips,
      date: '2026-12-01',
      dates: [],
      blockMode: 'diurna',
      start: '07:00',
      end: '19:00',
      startWith24: 'diurna',
      bonificacion: 50_000,
      ctx: pyCtx,
      existingGuardias: [],
    });
    expect(emptyEval.previews).toHaveLength(0);
    expect(emptyEval.totalSuggested).toBe(0);

    const edited = await store.saveGuardia(ips.id, {
      date: '2026-12-01',
      start: '07:00',
      end: '19:00',
      bonificacion: 150_000,
    });
    const editHtml = renderToStaticMarkup(
      <SunProvider store={store}>
        <RegistroScreen editGuardiaId={edited.id} onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(editHtml).toContain('Semana anterior');
    expect(editHtml).toContain('Semana siguiente');
    expect(editHtml).toContain('Quitar bonificación');
    expect(editHtml).toContain('150.000');
    expect(editHtml).toContain('₲ 750.000');
    expect(editHtml).toContain('Incluye + ₲ 150.000 de bonificación por guardia');
    expect(editHtml).toContain('+ ₲ 150.000 bonif.');

    const manual = await store.saveGuardia(ips.id, {
      date: '2026-12-02',
      start: '07:00',
      end: '19:00',
      bonificacion: 150_000,
      amount: 735_000,
    });
    const manualHtml = renderToStaticMarkup(
      <SunProvider store={store}>
        <RegistroScreen editGuardiaId={manual.id} onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(manualHtml).toContain(
      'Solo la sugerencia incluye + ₲ 150.000 de bonificación por guardia',
    );
    expect(manualHtml).toContain('₲ 735.000');
    expect(manualHtml).not.toContain('+ ₲ 150.000 bonif.');
  });
});
