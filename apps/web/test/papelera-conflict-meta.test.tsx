import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_TIMES, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { PapeleraScreen } from '../src/screens/PapeleraScreen';

const dbs: SunDatabase[] = [];

function createStore(nowIso = '2026-12-04T01:00:00Z') {
  const db = new SunDatabase(`sun-papelera-conflict-meta-${dbs.length + 1}`);
  dbs.push(db);
  const clock: Clock = { now: () => nowIso };
  return new SunStore({ db, clock, nowDate: () => new Date(nowIso) });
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

    expect(html).toContain('Editaste esta guardia en dos dispositivos');
    expect(html).toContain('Nocturna · valor manual · En la nube, 22:41');
    expect(html).toContain('Nocturna · sugerido · Tu versión anterior, 22:38');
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

    expect(html).toContain('Diurna · sugerido · Tu versión anterior<');
  });
});
