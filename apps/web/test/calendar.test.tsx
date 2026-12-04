import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_TIMES, holidayLookup, type Clock, type Period } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunApp } from '../src/App';
import {
  buildMonthGrid,
  calendarBandBackground,
  calendarArrowDate,
  defaultDateForPeriod,
  findNextGuardia,
  formatHeroDate,
  monthSummary,
  nextPeriod,
  prevPeriod,
} from '../src/calendar/calendarModel';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { buildInforme } from '../src/pdf/informeModel';
import { CalendarioScreen } from '../src/screens/CalendarioScreen';

let seq = 0;
const dbs: SunDatabase[] = [];

function fakeClock(start: string): Clock & { advance(ms: number): void } {
  let t = Date.parse(start);
  return {
    now: () => new Date(t).toISOString(),
    advance: (ms) => {
      t += ms;
    },
  };
}

function createStore(clock: Clock) {
  const db = new SunDatabase(`sun-cal-test-${++seq}`);
  dbs.push(db);
  return {
    db,
    store: new SunStore({ db, clock, nowDate: () => new Date('2026-12-02T12:00:00Z') }),
  };
}

afterEach(async () => {
  vi.unstubAllGlobals();
  for (const db of dbs.splice(0)) await db.delete();
});

describe('calendarModel (F1-2)', () => {
  it('uses the profile shade for night while keeping each institution color', () => {
    vi.stubGlobal('CSS', { supports: () => true });
    const groups = [
      { id: 'a', name: 'A', color: '#CE8D00', count: 1 },
      { id: 'b', name: 'B', color: '#316EE9', count: 1 },
    ];
    expect(calendarBandBackground(groups.slice(0, 1))).toBe('#CE8D00');
    expect(calendarBandBackground(groups.slice(0, 1), 'nocturna')).toBe(
      'color-mix(in srgb, #CE8D00 55%, var(--cell))',
    );
    expect(calendarBandBackground(groups, 'nocturna')).toBe(
      'linear-gradient(90deg, color-mix(in srgb, #CE8D00 55%, var(--cell)) 0%, color-mix(in srgb, #CE8D00 55%, var(--cell)) 50%, color-mix(in srgb, #316EE9 55%, var(--cell)) 50%, color-mix(in srgb, #316EE9 55%, var(--cell)) 100%)',
    );
    expect(calendarBandBackground([], 'nocturna')).toBe('transparent');
    expect(calendarBandBackground([{ ...groups[0]!, color: null }], 'nocturna')).toContain(
      'var(--line)',
    );
  });
  it('keeps institution colors visible when color-mix is unsupported', () => {
    vi.stubGlobal('CSS', { supports: () => false });
    const groups = [
      { id: 'a', name: 'A', color: '#CE8D00', count: 1 },
      { id: 'b', name: 'B', color: '#316EE9', count: 1 },
    ];
    expect(calendarBandBackground(groups.slice(0, 1), 'nocturna')).toBe(
      'linear-gradient(90deg, rgba(206, 141, 0, 0.55), rgba(206, 141, 0, 0.55)), var(--cell)',
    );
    expect(calendarBandBackground(groups, 'nocturna')).toBe(
      'linear-gradient(90deg, rgba(206, 141, 0, 0.55) 0%, rgba(206, 141, 0, 0.55) 50%, rgba(49, 110, 233, 0.55) 50%, rgba(49, 110, 233, 0.55) 100%), var(--cell)',
    );
  });
  it('retains each institution and shift count separately for day and night', async () => {
    const { store } = createStore(fakeClock('2026-12-02T12:00:00Z'));
    await store.refresh();
    const createInstitution = (name: string, color: string) =>
      store.saveInstitution({
        name,
        color,
        rates: {
          diurna: { semana: 50_000, finde: null, feriado: null },
          nocturna: { semana: null, finde: null, feriado: null },
        },
        times: DEFAULT_TIMES,
        diaPago: 10,
      });
    const a = await createInstitution('Clínica A', '#0F9D8A');
    const b = await createInstitution('Clínica B', '#D6336C');
    const c = await createInstitution('Clínica C', '#0F9D8A');
    await store.saveGuardia(a.id, { date: '2026-12-03', start: '07:00', end: '19:00' });
    await store.saveGuardia(a.id, { date: '2026-12-03', start: '08:00', end: '20:00' });
    await store.saveGuardia(b.id, { date: '2026-12-03', start: '07:00', end: '19:00' });
    await store.saveGuardia(c.id, { date: '2026-12-03', start: '07:00', end: '19:00' });
    await store.saveGuardia(b.id, { date: '2026-12-03', start: '19:00', end: '07:00' });
    const snap = store.getSnapshot();
    const makeGrid = (filterInstitutionId: string | null) =>
      buildMonthGrid({
        period: '2026-12',
        guardias: snap.guardias,
        institutionsById: new Map(snap.institutions.map((i) => [i.id, i])),
        cobros: snap.cobros,
        today: '2026-12-02',
        holidays: holidayLookup('PY'),
        filterInstitutionId,
      }).find((cell) => cell.date === '2026-12-03')!;
    const day = makeGrid(null);
    expect(day.topInstitutions).toEqual(
      expect.arrayContaining([
        { id: a.id, name: 'Clínica A', color: '#0F9D8A', count: 2 },
        { id: b.id, name: 'Clínica B', color: '#D6336C', count: 1 },
        { id: c.id, name: 'Clínica C', color: '#0F9D8A', count: 1 },
      ]),
    );
    expect(day.bottomInstitutions).toEqual([
      { id: b.id, name: 'Clínica B', color: '#D6336C', count: 1 },
    ]);
    for (const group of day.topInstitutions.slice(0, 2)) {
      expect(calendarBandBackground(day.topInstitutions)).toContain(group.color);
    }
    expect(makeGrid(b.id).topInstitutions).toHaveLength(1);
    const missing = buildMonthGrid({
      period: '2026-12',
      guardias: snap.guardias,
      institutionsById: new Map(
        snap.institutions.filter((i) => i.id !== a.id).map((i) => [i.id, i]),
      ),
      cobros: snap.cobros,
      today: '2026-12-02',
      holidays: holidayLookup('PY'),
      filterInstitutionId: null,
    }).find((cell) => cell.date === '2026-12-03')!;
    expect(missing.topInstitutions).toContainEqual({ id: a.id, name: a.id, color: null, count: 2 });
    await store.saveGuardia(b.id, { date: '2026-12-04', start: '07:00', end: '19:00' });
    await store.markBatchPaid(a.id, '2026-12', { paidOn: '2026-12-28' });
    const html = renderToStaticMarkup(
      <SunProvider store={store}>
        <CalendarioScreen onNavigate={() => {}} />
      </SunProvider>,
    );
    const cell = html.match(/<button[^>]*data-date="2026-12-03"[^>]*>/)?.[0];
    expect(cell).toContain('5 guardias');
    expect(cell).toContain('Contiene guardias cobradas');
    expect(cell).toContain('Clínica A · Diurna · 2 guardias');
    expect(cell).toContain('Clínica B · Nocturna · 1 guardia');
    expect(cell).toContain('Clínica C · Diurna · 1 guardia');
    const unpaidCell = html.match(/<button[^>]*data-date="2026-12-04"[^>]*>/)?.[0];
    expect(unpaidCell).toContain('Clínica B');
    expect(unpaidCell).not.toContain('Contiene guardias cobradas');
  });
  it.each([
    ['2026-02', 0, 28, '2026-02-01', '2026-02-28'],
    ['2027-02', 1, 35, '2027-01-31', '2027-03-06'],
    ['2026-08', 6, 42, '2026-07-26', '2026-09-05'],
  ] as const)(
    'aligns the first day of %s and completes the last week',
    (period, col, size, start, end) => {
      const cells = buildMonthGrid({
        period,
        guardias: [],
        institutionsById: new Map(),
        cobros: [],
        today: `${period}-01`,
        holidays: holidayLookup('PY'),
        filterInstitutionId: null,
      });
      expect(cells).toHaveLength(size);
      expect(cells[0]?.date).toBe(start);
      expect(cells.slice(0, col).every((cell) => cell.isOutsideMonth)).toBe(true);
      expect(cells[col]).toMatchObject({ dayNumber: 1, isOutsideMonth: false, isToday: true });
      expect(cells.at(-1)?.date).toBe(end);
    },
  );

  it('moves grid focus by date across weeks and years', () => {
    expect(calendarArrowDate('2026-12-31', 'ArrowRight')).toBe('2027-01-01');
    expect(calendarArrowDate('2027-01-01', 'ArrowUp')).toBe('2026-12-25');
    expect(calendarArrowDate('2027-01-01', 'Home')).toBe('2026-12-27');
    expect(calendarArrowDate('2027-01-01', 'End')).toBe('2027-01-02');
    expect(calendarArrowDate('2027-01-01', 'Tab')).toBeNull();
  });

  it('navigates between December and January in both directions', () => {
    const december: Period = '2026-12';
    expect(nextPeriod(december)).toBe('2027-01');
    expect(prevPeriod(nextPeriod(december))).toBe(december);
  });

  it.each([
    ['2026-07', '2026-07-01'],
    ['2026-12', '2026-12-02'],
    ['2027-01', '2027-01-01'],
  ] as const)('defaults a new guardia to a valid date in %s', (period, expectedDate) => {
    expect(defaultDateForPeriod(period, '2026-12-02')).toBe(expectedDate);
  });

  it('builds a Sunday-first 35-day grid for Dec 2026 with holidays, split colors and locks', async () => {
    const c = fakeClock('2026-12-02T12:00:00Z');
    const { store } = createStore(c);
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
    const mig = await store.saveInstitution({
      name: 'Sanatorio Migone',
      color: '#D6336C',
      rates: {
        diurna: { semana: 80_000, finde: null, feriado: null },
        nocturna: { semana: 90_000, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 25,
    });

    await store.save24hGuardia(ips.id, '2026-12-08', 'diurna');
    await store.saveGuardia(mig.id, { date: '2026-12-03', start: '19:00', end: '07:00' });
    await store.markBatchPaid(ips.id, '2026-12', { paidOn: '2026-12-28' });

    const snap = store.getSnapshot();
    const byId = new Map(snap.institutions.map((i) => [i.id, i]));
    const cells = buildMonthGrid({
      period: '2026-12',
      guardias: snap.guardias,
      institutionsById: byId,
      cobros: snap.cobros,
      today: '2026-12-02',
      holidays: holidayLookup('PY'),
      filterInstitutionId: null,
    });

    expect(cells).toHaveLength(35);
    expect(cells[0]!.date).toBe('2026-11-29');
    expect(cells[0]!.isOutsideMonth).toBe(true);
    expect(cells[34]!.date).toBe('2027-01-02');
    expect(cells[34]!.isOutsideMonth).toBe(true);

    const dec2 = cells.find((x) => x.date === '2026-12-02')!;
    expect(dec2.isToday).toBe(true);

    const dec3 = cells.find((x) => x.date === '2026-12-03')!;
    expect(dec3.topColor).toBeNull();
    expect(dec3.bottomColor).toBe('#D6336C');
    expect(dec3.locked).toBe(false);

    const dec8 = cells.find((x) => x.date === '2026-12-08')!;
    expect(dec8.holidayName).toBe('Virgen de Caacupé');
    expect(dec8.topColor).toBe('#0F9D8A');
    expect(dec8.bottomColor).toBe('#0F9D8A');
    expect(dec8.locked).toBe(true);

    const summaryAll = monthSummary('2026-12', snap.guardias, null);
    expect(summaryAll).toEqual({ count: 3, hours: 36, total: 3_120_000 });

    const summaryIps = monthSummary('2026-12', snap.guardias, ips.id);
    expect(summaryIps).toEqual({ count: 2, hours: 24, total: 2_040_000 });

    const next = findNextGuardia(snap.guardias, byId, '2026-12-02');
    expect(next?.kind).toBe('tomorrow');
    expect(next?.guardia.date).toBe('2026-12-03');

    const report = buildInforme({
      period: '2026-12',
      institution: ips,
      guardias: snap.guardias,
      batches: snap.batches,
      prefs: snap.prefs,
      displayName: null,
      today: '2026-12-02',
    });
    expect(report.calendar.slice(0, 3)).toEqual([
      null,
      null,
      { day: 1, diurna: false, nocturna: false },
    ]);
    expect(report.weeks.slice(0, 2)).toEqual([
      { from: 1, to: 5, diurna: 0, nocturna: 0 },
      { from: 6, to: 12, diurna: 960_000, nocturna: 1_080_000 },
    ]);
    expect(report.weeks.at(-1)?.to).toBe(31);
    expect(report.total).toBe(summaryIps.total);
  });
});

describe('CalendarioScreen rendering with live SunStore', () => {
  it('renders a restored period outside the current month', async () => {
    const { store } = createStore(fakeClock('2026-12-02T12:00:00Z'));
    await store.refresh();

    const html = renderToStaticMarkup(
      <SunProvider store={store}>
        <CalendarioScreen viewPeriod="2026-07" onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(html).toContain('Julio');
    expect(html).toContain('data-date="2026-07-01"');
    expect(html).not.toContain('data-date="2026-12-02"');
  });

  it('renders clean Solsticio Main view on initial load without open day drawer or selection ring', async () => {
    const c = fakeClock('2026-12-02T12:00:00Z');
    const { store } = createStore(c);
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
    await store.saveGuardia(ips.id, { date: '2026-12-02', start: '19:00', end: '07:00' });
    await store.markBatchPaid(ips.id, '2026-12', { paidOn: '2026-12-28' });

    const html = renderToStaticMarkup(<SunApp initialRoute="calendario" store={store} />);
    const { t } = store.getSnapshot();
    expect(html).toContain('Diciembre');
    expect(html).toMatch(/sol-cal-weekdays[^>]*><span><span class="sol-wd-short">DO<\/span>/);
    expect(html).toContain('2026');
    expect(html).toContain('1 guardia · 12 h ·');
    expect(html).toContain('₲ 720.000</strong> previstos');
    expect(html).toContain(`HOY · ${formatHeroDate('2026-12-02', t.locale)}`);
    expect(html).toContain('IPS Ingavi');
    expect(html).toContain('sol-split-lock');
    expect(html).toContain('data-date="2026-12-08"');
    expect(html).toContain('Virgen de Caacupé');
    expect(html).not.toContain('sol-cal-day-card');
    expect(html).not.toContain('is-selected');
  });

  it('renders selected day detail drawer with "+1 día" and locked badge when a date is selected', async () => {
    const c = fakeClock('2026-12-02T12:00:00Z');
    const { store } = createStore(c);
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
    await store.saveGuardia(ips.id, { date: '2026-12-02', start: '19:00', end: '07:00' });
    await store.markBatchPaid(ips.id, '2026-12', { paidOn: '2026-12-28' });

    const html = renderToStaticMarkup(
      <SunProvider store={store}>
        <CalendarioScreen initialSelectedDate="2026-12-02" onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('Agregar otra');
    expect(html).toContain('Duplicar día');
    expect(html).toContain('+1 día');
    expect(html).toContain('sol-pill--cobrado');
  });

  it('renders free day bottom sheet (ref 24b) when tapping a day without shifts', async () => {
    const c = fakeClock('2026-12-02T12:00:00Z');
    const { store } = createStore(c);
    await store.refresh();

    await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
        nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });

    const html = renderToStaticMarkup(
      <SunProvider store={store}>
        <CalendarioScreen initialSelectedDate="2026-12-09" onNavigate={() => {}} />
      </SunProvider>,
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('DÍA LIBRE');
    expect(html).toContain('Diurna');
    expect(html).toContain('Nocturna');
    expect(html).toContain('24 h · diurna + nocturna');
  });
});
