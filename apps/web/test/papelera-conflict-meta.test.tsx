import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_TIMES, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { PapeleraScreen } from '../src/screens/PapeleraScreen';
import { conflictChanges } from '../src/screens/conflictDiff';

const dbs: SunDatabase[] = [];

function createStore(nowIso = '2026-12-04T01:00:00Z') {
  const db = new SunDatabase(`sun-papelera-conflict-meta-${dbs.length + 1}`);
  dbs.push(db);
  const clock: Clock = { now: () => nowIso };
  return new SunStore({ db, clock, nowDate: () => new Date(nowIso) });
}

/** Visible text, without tags or React's text separators. */
function textOf(html: string): string {
  return html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '');
}

function changedMarks(html: string): string[] {
  return [...html.matchAll(/data-changed="true"[^>]*>([^<]*)</g)].map((m) => m[1] ?? '');
}

async function makeGuardia(store: SunStore) {
  const inst = await store.saveInstitution({
    name: 'Sanatorio Ficticio',
    color: '#0F9D8A',
    rates: {
      diurna: { semana: 75_000, finde: null, feriado: null },
      nocturna: { semana: 90_000, finde: null, feriado: null },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  return store.saveGuardia(inst.id, { date: '2026-12-03', start: '19:00', end: '07:00' });
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('Papelera conflict (ref 39): what changed between the two versions', () => {
  it('shows manual or suggested value and the edit time of each version', async () => {
    const store = createStore();
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'Sanatorio Ficticio',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: null, feriado: null },
        nocturna: { semana: 90_000, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const base = await store.saveGuardia(inst.id, {
      date: '2026-12-03',
      start: '19:00',
      end: '07:00',
    });
    // 01:41Z and 01:38Z are 22:41 and 22:38 in Asunción (UTC-3).
    const kept = {
      ...base,
      amount: 1_200_000,
      amountIsManual: true,
      updatedAt: '2026-12-04T01:41:00Z',
    };
    const lost = { ...base, amountIsManual: false, updatedAt: '2026-12-04T01:38:00Z' };

    const html = renderToStaticMarkup(
      <SunProvider store={store}>
        <PapeleraScreen
          onBack={() => {}}
          conflict={{ kept, keptSource: 'En la nube', lost, lostSource: 'Tu versión anterior' }}
        />
      </SunProvider>,
    );

    const text = textOf(html);
    expect(text).toContain('Editaste esta guardia en dos dispositivos');
    expect(text).toContain('Cambió el valor. Quedó la versión más nueva.');
    expect(text).toContain('Nocturna · 19:00 – 07:00valor manual · En la nube, 22:41');
    expect(text).toContain('Nocturna · 19:00 – 07:00sugerido · Tu versión anterior, 22:38');
    expect(changedMarks(html)).toEqual(['valor manual', 'sugerido']);
    expect(text).toContain('Marcado en ámbar: lo que es distinto entre las dos versiones.');
  });

  it('leaves the time out when a version has no valid edit time', async () => {
    const store = createStore();
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'Sanatorio Ficticio',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    const base = await store.saveGuardia(inst.id, {
      date: '2026-12-03',
      start: '07:00',
      end: '19:00',
    });
    const lost = { ...base, updatedAt: 'not-a-date' };

    const html = renderToStaticMarkup(
      <SunProvider store={store}>
        <PapeleraScreen
          onBack={() => {}}
          conflict={{
            kept: base,
            keptSource: 'En la nube',
            lost,
            lostSource: 'Tu versión anterior',
          }}
        />
      </SunProvider>,
    );

    expect(textOf(html)).toContain('sugerido · Tu versión anterior');
    expect(html).toMatch(/Tu versión anterior(<!-- -->)?</);
    // Same guardia, only the edit time differs: nothing to mark.
    expect(changedMarks(html)).toEqual([]);
    expect(textOf(html)).not.toContain('Cambió');
    expect(textOf(html)).not.toContain('Marcado en ámbar');
  });

  it('marks the hours when they changed and lists every changed field (ref 53)', async () => {
    const store = createStore();
    await store.refresh();
    const base = await makeGuardia(store);
    const kept = { ...base, amount: 1_200_000, amountIsManual: true };
    const lost = { ...base, start: '18:00', end: '06:00' };

    const html = renderToStaticMarkup(
      <SunProvider store={store}>
        <PapeleraScreen
          onBack={() => {}}
          conflict={{ kept, keptSource: 'En la nube', lost, lostSource: 'Tu versión anterior' }}
        />
      </SunProvider>,
    );

    expect(textOf(html)).toContain('Cambiaron el horario y el valor.');
    expect(changedMarks(html)).toEqual([
      '19:00 – 07:00',
      'valor manual',
      '18:00 – 06:00',
      'sugerido',
    ]);
  });

  it('marks the date when only the date changed, so the amber note is never empty', async () => {
    const store = createStore();
    await store.refresh();
    const base = await makeGuardia(store);
    const lost = { ...base, date: '2026-12-04' };

    const html = renderToStaticMarkup(
      <SunProvider store={store}>
        <PapeleraScreen
          onBack={() => {}}
          conflict={{
            kept: base,
            keptSource: 'En la nube',
            lost,
            lostSource: 'Tu versión anterior',
          }}
        />
      </SunProvider>,
    );

    expect(textOf(html)).toContain('Cambió la fecha.');
    expect(textOf(html)).toContain('Marcado en ámbar');
    expect(changedMarks(html)).toHaveLength(2);
    expect(changedMarks(html)[0]).toMatch(/3 dic/);
    expect(changedMarks(html)[1]).toMatch(/4 dic/);
  });
});

describe('conflictChanges', () => {
  it('lists what differs in reading order and ignores the edit time', async () => {
    const store = createStore();
    await store.refresh();
    const base = await makeGuardia(store);
    expect(conflictChanges(base, { ...base, updatedAt: '2030-01-01T00:00:00Z' })).toEqual([]);
    expect(
      conflictChanges(base, {
        ...base,
        amount: base.amount + 1,
        end: '08:00',
        date: '2026-12-04',
        jornada: 'diurna',
        institutionId: 'otra',
      }),
    ).toEqual(['institution', 'date', 'jornada', 'horario', 'valor']);
    expect(conflictChanges(base, { ...base, amountIsManual: !base.amountIsManual })).toEqual([
      'valor',
    ]);
  });
});
