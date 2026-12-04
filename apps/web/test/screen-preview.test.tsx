import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunStore } from '../src/data/store';
import { renderToStaticMarkup } from 'react-dom/server';
import { ScreenSwipePreview } from '../src/components/ScreenSwipePreview';
import type { SwipeTab } from '../src/navigation/screenSwipe';

describe('screen swipe placeholder', () => {
  it.each(['resumen', 'finanzas', 'calendario', 'equipos', 'perfil'] as SwipeTab[])(
    'renders a neutral %s illustration without live screen elements',
    (tab) => {
      const html = renderToStaticMarkup(<ScreenSwipePreview tab={tab} label="Preview" />);
      expect(html).toContain(`data-preview="${tab}"`);
      expect(html).toContain('Preview');
      expect(html).not.toMatch(/<(button|input|a|img|iframe|script)\b|\sid=/i);
    },
  );
});

it('renders local calendar and finance projections without querying or changing the store', async () => {
  const db = new SunDatabase('preview-fake-data');
  const store = new SunStore({ db, nowDate: () => new Date('2026-12-03T12:00:00Z') });
  try {
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'Fixture A',
      color: '#316EE9',
      rates: {
        diurna: { semana: 50000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await store.saveGuardia(inst.id, { date: '2026-12-03', start: '07:00', end: '19:00' });
    const state = store.getSnapshot();
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const data = { state, calendarPeriod: '2026-12', institutionFilter: null };
    const cal = renderToStaticMarkup(
      <ScreenSwipePreview tab="calendario" label="Calendar" data={data} />,
    );
    const fin = renderToStaticMarkup(
      <ScreenSwipePreview tab="finanzas" label="Finance" data={data} />,
    );
    const team = renderToStaticMarkup(
      <ScreenSwipePreview tab="equipos" label="Teams" data={data} />,
    );
    expect(cal).toContain('data-availability="loaded"');
    expect(cal).toContain('#8eaff3');
    expect(fin).toContain('data-availability="loaded"');
    expect(fin).toContain(state.t.money(state.batches[0]!.total));
    expect(team).toContain('data-availability="placeholder"');
    expect(team).not.toContain('Fixture A');
    for (const tab of ['resumen', 'perfil'] as const) {
      const placeholder = renderToStaticMarkup(
        <ScreenSwipePreview tab={tab} label="Preview" data={data} />,
      );
      expect(placeholder).toContain('data-availability="placeholder"');
      expect(placeholder).not.toContain('Fixture A');
    }
    const unready = renderToStaticMarkup(
      <ScreenSwipePreview
        tab="calendario"
        label="Calendar"
        data={{ ...data, state: { ...state, ready: false } }}
      />,
    );
    expect(unready).toContain('data-availability="placeholder"');
    expect(unready).not.toContain('#8eaff3');
    const filtered = renderToStaticMarkup(
      <ScreenSwipePreview
        tab="calendario"
        label="Calendar"
        data={{ ...data, institutionFilter: 'other' }}
      />,
    );
    expect(filtered).not.toContain('#8eaff3');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(store.getSnapshot()).toBe(state);
  } finally {
    vi.unstubAllGlobals();
    await db.delete();
  }
});
