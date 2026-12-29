// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { DEFAULT_TIMES, startMinute, type Batch, type Guardia, type Institution } from '@sun/core';
import { createTranslator } from '@sun/i18n';
import { SunDatabase } from '@sun/data';
import { calendarShiftColor } from '../src/calendar/calendarModel';
import type { CalendarTeamShift } from '../src/equipos/calendarTeamShifts';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { buildWidgetCalendar, WIDGET_MONTHS } from '../src/widget/widgetCalendar';
import { buildWidgetData, WIDGET_UPCOMING_MAX } from '../src/widget/widgetModel';
import {
  useWidgetDataSync,
  useWidgetLaunchRoute,
  WidgetSync,
  type SunWidgetPluginApi,
} from '../src/widget/WidgetSync';

// V11-5, approved drawing "Widget Android": next guardia, amount to collect, Registrar guardia.

const t = createTranslator('PY', 'es-PY');
const dbs: SunDatabase[] = [];

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  for (const db of dbs.splice(0)) await db.delete();
});

const inst = { id: 'i1', name: 'IPS Ingavi', color: '#0F9D8A' } as Institution;
const g = (id: string, date: string, start: string, end: string): Guardia =>
  ({ id, institutionId: 'i1', date, start, end }) as Guardia;
const batch = (status: Batch['status'], total: number) => ({ status, total }) as Batch;

describe('widget data', () => {
  const now = startMinute('2026-12-18', '12:00');

  it('shows the next guardia in the app language and what is left to collect', () => {
    const data = buildWidgetData({
      guardias: [g('b', '2026-12-21', '07:00', '19:00'), g('a', '2026-12-19', '19:00', '07:00')],
      institutions: [inst],
      batches: [batch('pendiente', 3_000_000), batch('atrasado', 2_760_000), batch('cobrado', 1)],
      t,
      nowMinute: now,
    });
    expect(data.labels).toEqual({
      next: 'PRÓXIMA GUARDIA',
      owed: 'POR COBRAR',
      add: 'Registrar guardia',
      empty: 'Sin guardias próximas',
      emptySub: 'Registrá la próxima desde acá',
    });
    expect(data.upcoming[0]).toMatchObject({
      when: 'sáb 19 · 19:00',
      day: 'sáb 19',
      time: '19:00',
      inst: 'IPS Ingavi',
      color: '#0F9D8A',
      until: 'hasta 07:00',
    });
    expect(data.owed).toBe(t.money(5_760_000));
    expect(data.openLots).toBe('2 lotes abiertos');
  });

  it('keeps a guardia that is under way and gives its real end, the next morning', () => {
    const data = buildWidgetData({
      guardias: [g('a', '2026-12-17', '19:00', '07:00'), g('old', '2026-12-16', '07:00', '19:00')],
      institutions: [inst],
      batches: [],
      t,
      nowMinute: startMinute('2026-12-18', '03:00'),
    });
    expect(data.upcoming.map((x) => x.day)).toEqual(['jue 17']);
    expect(data.upcoming[0]!.endsAt).toBe(new Date(2026, 11, 18, 7, 0).getTime());
    expect(data.openLots).toBe('Nada pendiente');
  });

  it('sends only the next few guardias and skips deleted ones', () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      g(`g${i}`, `2026-12-${String(19 + i).padStart(2, '0')}`, '07:00', '19:00'),
    );
    many[0] = { ...many[0]!, deletedAt: '2026-12-01T00:00:00Z' } as Guardia;
    const data = buildWidgetData({
      guardias: many,
      institutions: [inst],
      batches: [],
      t,
      nowMinute: now,
    });
    expect(data.upcoming).toHaveLength(WIDGET_UPCOMING_MAX);
    expect(data.upcoming[0]!.day).toBe('dom 20');
  });
});

describe('widget sync in the app', () => {
  it('sends the data to the Android widget once, and again when it changes', async () => {
    const db = new SunDatabase(`sun-widget-${crypto.randomUUID()}`);
    dbs.push(db);
    const store = new SunStore({
      db,
      nativeBridge: null,
      nowDate: () => new Date('2026-12-03T12:00:00Z'),
    });
    await store.refresh();
    const api: SunWidgetPluginApi = {
      update: vi.fn(async () => {}),
      takeLaunchRoute: vi.fn(async () => ({ route: null })),
    };
    render(
      <SunProvider store={store} remote={null}>
        <WidgetSync api={api} />
      </SunProvider>,
    );
    await act(async () => {});
    expect(api.update).toHaveBeenCalledTimes(1);
    await act(async () => {
      await store.saveInstitution({
        name: 'IPS Ingavi',
        color: '#0F9D8A',
        rates: {
          diurna: { semana: 50_000, finde: 60_000, feriado: 80_000 },
          nocturna: { semana: 65_000, finde: 75_000, feriado: 90_000 },
        },
        times: DEFAULT_TIMES,
        diaPago: 10,
      });
    });
    const before = (api.update as ReturnType<typeof vi.fn>).mock.calls.length;
    await act(async () => {
      const i = store.getSnapshot().institutions[0]!;
      await store.saveGuardia(i.id, { date: '2099-01-02', start: '07:00', end: '19:00' });
    });
    const calls = (api.update as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls.length).toBeGreaterThan(before);
    expect(calls.at(-1)![0].data.upcoming[0].inst).toBe('IPS Ingavi');

    // Deleting the account (or leaving it) wipes the local data: the widget must not keep it.
    await act(async () => {
      await store.wipeLocalData();
    });
    const last = (api.update as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0].data;
    expect(last.upcoming).toEqual([]);
    expect(JSON.stringify(last)).not.toContain('IPS Ingavi');
  });

  it('clears the widget when the app is not ready, keeping no previous data', async () => {
    const db = new SunDatabase(`sun-widget-${crypto.randomUUID()}`);
    dbs.push(db);
    const store = new SunStore({
      db,
      nativeBridge: null,
      nowDate: () => new Date('2026-12-03T12:00:00Z'),
    });
    // Keep the store loading so state.ready stays false, as on sign-out/account switch.
    vi.spyOn(store, 'init').mockImplementation(() => new Promise<never>(() => {}));
    const api: SunWidgetPluginApi = {
      update: vi.fn(async () => {}),
      takeLaunchRoute: vi.fn(async () => ({ route: null })),
    };
    render(
      <SunProvider store={store} remote={null}>
        <WidgetSync api={api} />
      </SunProvider>,
    );
    await act(async () => {});
    expect(api.update).toHaveBeenCalledTimes(1);
    const data = (api.update as ReturnType<typeof vi.fn>).mock.calls[0]![0].data;
    expect(data.upcoming).toEqual([]);
    expect(data.owed).toBe(t.money(0));
    expect(data.openLots).toBe('Nada pendiente');
  });

  it('serializes widget updates and sends only the latest snapshot', async () => {
    const db = new SunDatabase(`sun-widget-${crypto.randomUUID()}`);
    dbs.push(db);
    const store = new SunStore({
      db,
      nativeBridge: null,
      nowDate: () => new Date('2026-12-03T12:00:00Z'),
    });
    await store.refresh();
    const pending: Array<{
      resolve: () => void;
      reject: (error: unknown) => void;
      data: unknown;
    }> = [];
    const api: SunWidgetPluginApi = {
      update: vi.fn(
        ({ data }: { data: unknown }) =>
          new Promise<void>((resolve, reject) => {
            pending.push({ resolve, reject, data });
          }),
      ),
      takeLaunchRoute: vi.fn(async () => ({ route: null })),
    };
    render(
      <SunProvider store={store} remote={null}>
        <WidgetSync api={api} />
      </SunProvider>,
    );
    await act(async () => {});
    expect(api.update).toHaveBeenCalledTimes(1);
    expect(pending).toHaveLength(1);

    // Two quick changes while the first write is still in flight.
    await act(async () => {
      await store.saveInstitution({
        name: 'IPS Ingavi',
        color: '#0F9D8A',
        rates: {
          diurna: { semana: 50_000, finde: 60_000, feriado: 80_000 },
          nocturna: { semana: 65_000, finde: 75_000, feriado: 90_000 },
        },
        times: DEFAULT_TIMES,
        diaPago: 10,
      });
    });
    await act(async () => {
      const i = store.getSnapshot().institutions[0]!;
      await store.saveGuardia(i.id, { date: '2099-01-02', start: '07:00', end: '19:00' });
    });
    // Still only the first write is running; the newest snapshot waits its turn.
    expect(api.update).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending[0]!.resolve();
      await Promise.resolve();
    });
    expect(api.update).toHaveBeenCalledTimes(2);
    const second = pending[1]!.data as { upcoming: Array<{ inst: string }> };
    expect(second.upcoming[0]!.inst).toBe('IPS Ingavi');
    await act(async () => {
      pending[1]!.resolve();
      await Promise.resolve();
    });
    expect(api.update).toHaveBeenCalledTimes(2);
  });

  it('queues A again when returning to A while B is still being written', async () => {
    const a = buildWidgetData({
      guardias: [],
      institutions: [],
      batches: [],
      t,
      nowMinute: startMinute('2026-12-18', '12:00'),
    });
    const b = buildWidgetData({
      guardias: [g('a', '2026-12-19', '19:00', '07:00')],
      institutions: [inst],
      batches: [batch('pendiente', 1_000)],
      t,
      nowMinute: startMinute('2026-12-18', '12:00'),
    });
    const pending: Array<{ resolve: () => void; data: unknown }> = [];
    const api: SunWidgetPluginApi = {
      update: vi.fn(
        ({ data }: { data: unknown }) =>
          new Promise<void>((resolve) => pending.push({ resolve, data })),
      ),
      takeLaunchRoute: vi.fn(async () => ({ route: null })),
    };
    const { rerender } = renderHook(
      ({ data }: { data: typeof a }) => useWidgetDataSync(api, data),
      { initialProps: { data: a } },
    );
    await act(async () => {});
    expect(api.update).toHaveBeenCalledTimes(1);
    await act(async () => {
      pending[0]!.resolve();
      await Promise.resolve();
    });
    expect(pending).toHaveLength(1);

    // B starts writing and stays pending; returning to A must not be skipped.
    rerender({ data: b });
    await act(async () => {});
    expect(api.update).toHaveBeenCalledTimes(2);
    expect(pending).toHaveLength(2);

    rerender({ data: a });
    await act(async () => {});
    expect(api.update).toHaveBeenCalledTimes(2);

    await act(async () => {
      pending[1]!.resolve();
      await Promise.resolve();
    });
    expect(api.update).toHaveBeenCalledTimes(3);
    expect(pending[2]!.data).toEqual(a);
    await act(async () => {
      pending[2]!.resolve();
      await Promise.resolve();
    });
    expect(api.update).toHaveBeenCalledTimes(3);
  });

  it('opens Registrar guardia when the widget button asked for it', async () => {
    const navigate = vi.fn();
    const api: SunWidgetPluginApi = {
      update: vi.fn(async () => {}),
      takeLaunchRoute: vi.fn(async () => ({ route: 'registro' })),
    };
    renderHook(() => useWidgetLaunchRoute(navigate, true, api));
    await act(async () => {});
    expect(navigate).toHaveBeenCalledWith('registro');
  });

  it('waits while the app is not ready (onboarding)', async () => {
    const navigate = vi.fn();
    const api: SunWidgetPluginApi = {
      update: vi.fn(async () => {}),
      takeLaunchRoute: vi.fn(async () => ({ route: 'registro' })),
    };
    renderHook(() => useWidgetLaunchRoute(navigate, false, api));
    await act(async () => {});
    expect(api.takeLaunchRoute).not.toHaveBeenCalled();
  });

  it('registers the three widgets and the plugin in the Android app', () => {
    const main = resolve(__dirname, '../android/app/src/main');
    const manifest = readFileSync(resolve(main, 'AndroidManifest.xml'), 'utf8');
    const activity = readFileSync(resolve(main, 'java/com/kodaapps/sun/MainActivity.java'), 'utf8');
    expect(activity).toContain('registerPlugin(SunWidgetPlugin.class)');
    expect(manifest).toContain('.SunWidgetLargeProvider');
    expect(manifest).toContain('.SunWidgetSmallProvider');
    expect(manifest).toContain('.SunWidgetCalendarProvider');
    expect(manifest).toContain('@xml/sun_widget_calendar_info');
    expect(manifest).toContain('@xml/sun_widget_large_info');
    for (const dir of ['values', 'values-es', 'values-en', 'values-pt', 'values-pt-rBR']) {
      const strings = readFileSync(resolve(main, `res/${dir}/strings.xml`), 'utf8');
      expect(strings).toContain('name="widget_open_app"');
      expect(strings).toContain('name="widget_calendar_label"');
    }
  });

  it("fills in the previews of Android's widget list and never cuts the empty hint", () => {
    const res = resolve(__dirname, '../android/app/src/main/res');
    for (const kind of ['large', 'small']) {
      const info = readFileSync(resolve(res, `xml/sun_widget_${kind}_info.xml`), 'utf8');
      expect(info).toContain(`previewLayout="@layout/widget_${kind}_preview"`);
      const preview = readFileSync(resolve(res, `layout/widget_${kind}_preview.xml`), 'utf8');
      const texts = preview.match(/<TextView[^>]*>/g) ?? [];
      expect(texts.length).toBeGreaterThan(3);
      expect(preview).toContain('android:tint="@color/widget_preview_dot"');
      for (const text of texts) expect(text).toContain('android:text=');
      const layout = readFileSync(resolve(res, `layout/widget_${kind}.xml`), 'utf8');
      const hint = layout.match(/<TextView[^>]*widget_next_hint[^>]*>/)?.[0];
      expect(hint).toContain('android:maxLines="2"');
    }
  });
});

describe('calendar widget data (EX-44)', () => {
  const shift = (id: string, institutionId: string, date: string, jornada: Guardia['jornada']) =>
    ({ id, institutionId, date, jornada }) as Guardia;
  const calendar = buildWidgetCalendar({
    guardias: [
      shift('a', 'i1', '2026-12-08', 'diurna'),
      shift('b', 'i1', '2026-12-08', 'nocturna'),
      shift('c', 'i1', '2027-01-02', 'nocturna'),
      { ...shift('d', 'i1', '2026-12-09', 'diurna'), deletedAt: '2026-12-01T00:00:00Z' },
    ],
    institutions: [inst],
    teamShifts: [
      {
        id: 't',
        teamId: 'team',
        teamName: 'UTI',
        teamColor: '#0000ff',
        role: 'medico',
        startsAt: '',
        endsAt: '',
        amount: 0,
        date: '2026-12-08',
        start: '07:00',
        end: '19:00',
        jornada: 'diurna',
      } as CalendarTeamShift,
    ],
    holidays: (date) => (date === '2026-12-08' ? 'Virgen de Caacupé' : null),
    t,
    today: '2026-12-29',
    timeZone: 'America/Asuncion',
  });

  it('paints day and night like the app, with the team guardias', () => {
    const december = calendar.months[0]!;
    expect(december).toMatchObject({
      id: '2026-12',
      title: 'Diciembre',
      year: '2026',
      lead: 2,
      days: 31,
      holidays: [8],
    });
    expect(december.marks).toEqual({
      8: {
        top: [calendarShiftColor('#0F9D8A', 'diurna'), calendarShiftColor('#0000ff', 'diurna')],
        bottom: [calendarShiftColor('#0F9D8A', 'nocturna')],
      },
    });
    expect(calendar.weekdays).toEqual(['DO', 'LU', 'MA', 'MI', 'JU', 'VI', 'SÁ']);
  });

  it('sends the months ahead, so the widget changes month with the app closed', () => {
    expect(calendar.months).toHaveLength(WIDGET_MONTHS);
    expect(calendar.months[1]).toMatchObject({ id: '2027-01', year: '2027', lead: 5, days: 31 });
    expect(Object.keys(calendar.months[1]!.marks)).toEqual(['2']);
  });
});
