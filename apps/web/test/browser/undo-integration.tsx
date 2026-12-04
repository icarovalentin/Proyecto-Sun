import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DEFAULT_TIMES } from '@sun/core';
import { LockedError, SunDatabase } from '@sun/data';
import { SunStore } from '../../src/data/store';
import { SunApp } from '../../src/App';
import { offerUndoDelete } from '../../src/ui/undo';
import '../../src/styles.css';

async function make(label: string) {
  const db = new SunDatabase(`sun:qa-undo-${label}-${Date.now()}`);
  const store = new SunStore({
    db,
    nativeBridge: null,
    nowDate: () => new Date('2026-12-03T12:00:00Z'),
  });
  await store.refresh();
  const inst = await store.saveInstitution({
    name: `Ficticia ${label}`,
    color: '#316EE9',
    rates: {
      diurna: { semana: 10, finde: null, feriado: null },
      nocturna: { semana: null, finde: null, feriado: null },
    },
    times: DEFAULT_TIMES,
    diaPago: 10,
  });
  await store.saveGuardia(inst.id, { date: '2026-12-03', start: '07:00', end: '19:00' });
  await store.saveGuardia(inst.id, { date: '2026-12-04', start: '07:00', end: '19:00' });
  return store;
}
const [a, b] = await Promise.all([make('A'), make('B')]);
const originals = new Map([
  [a, a.restoreGuardia.bind(a)],
  [b, b.restoreGuardia.bind(b)],
]);
let release: (() => void) | undefined;
let calls = 0;
let settled = 0;
let current = a;
let firstDeletedId = '';
const qa = {
  switchTo: (_id: string) => {
    void _id;
  },
  get calls() {
    return calls;
  },
  get settled() {
    return settled;
  },
  get shiftId() {
    return current.getSnapshot().guardias[0]?.id;
  },
  get shifts() {
    return current.getSnapshot().guardias.map((g) => ({ id: g.id, date: g.date }));
  },
  async offer() {
    const shift = current.getSnapshot().guardias[0]!;
    const offer = await current.removeGuardiaForUndo(shift);
    if (!firstDeletedId) firstDeletedId = shift.id;
    offerUndoDelete(offer, `${current.db.name}:guest`);
    location.hash = '#/finanzas';
    setTimeout(() => {
      location.hash = '#/calendario';
    }, 50);
  },
  pause() {
    const original = originals.get(current)!;
    current.restoreGuardia = async (...args) => {
      calls++;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      try {
        return await original(...args);
      } finally {
        settled++;
      }
    };
  },
  resume() {
    release?.();
  },
  forceLocked() {
    current.removeGuardiaForUndo = async () => {
      throw new LockedError('fake');
    };
  },
  async editCurrent() {
    const id = current.getSnapshot().guardias[0]!.id;
    const record = (await current.db.guardias.get(id))!;
    await current.db.guardias.put({ ...record, note: 'detalhe concorrente' });
  },
  async currentRecord() {
    return await current.db.guardias.get(current.getSnapshot().guardias[0]!.id);
  },
  async editTombstone() {
    const record = (await a.db.guardias.get(firstDeletedId))!;
    await a.db.guardias.put({ ...record, note: 'edição concorrente fictícia' });
  },
  async record() {
    return await a.db.guardias.get(firstDeletedId);
  },
};
(window as unknown as { qa: typeof qa }).qa = qa;
function Fixture() {
  const [store, setStore] = useState(a);
  qa.switchTo = (id) => {
    current = id === 'A' ? a : b;
    setStore(current);
  };
  return <SunApp initialRoute="calendario" store={store} />;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
