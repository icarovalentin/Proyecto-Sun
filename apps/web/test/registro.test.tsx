import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_TIMES, holidayLookup, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunApp } from '../src/App';
import { SunStore } from '../src/data/store';
import { dialGradient, evaluateRegistro, weekStripFor } from '../src/guardias/registroModel';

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

describe('registroModel (F1-3)', () => {
  const pyCtx = { holidays: holidayLookup('PY'), weekendDays: [0, 6] };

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

    const html = renderToStaticMarkup(<SunApp initialRoute="registro" store={store} />);
    expect(html).toContain('Nueva guardia');
    expect(html).toContain('VAS A GENERAR');
    expect(html).toContain('IPS Ingavi');
    expect(html).toContain('Choque de horario');
    // R7: conflicts inform and never block — "Guardar igual" stays active
    expect(html).toContain('Guardar igual');
    expect(html).toContain('₲ 600.000');
  });
});
