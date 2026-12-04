import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { SunStore } from '../../src/data/store';
import { SunProvider } from '../../src/data/SunContext';
import { RegistroScreen } from '../../src/screens/RegistroScreen';
import { LoteScreen } from '../../src/screens/LoteScreen';
import '../../src/styles.css';
const db = new SunDatabase(`sun:qa-regfin-${Date.now()}`);
const store = new SunStore({
  db,
  nativeBridge: null,
  nowDate: () => new Date('2026-12-03T12:00:00Z'),
});
await store.refresh();
const inst = await store.saveInstitution({
  name: 'Ficticia',
  color: '#316EE9',
  rates: {
    diurna: { semana: 100, finde: null, feriado: null },
    nocturna: { semana: 200, finde: null, feriado: null },
  },
  times: DEFAULT_TIMES,
  diaPago: 10,
});
const initial = await store.saveGuardia(inst.id, {
  date: '2026-12-03',
  start: '07:00',
  end: '19:00',
});
const qa = {
  store,
  db,
  initial,
  inst,
  setView: (value: string): void => {
    void value;
  },
  getNav: (): string => '',
  get shifts() {
    return store.getSnapshot().guardias;
  },
  get cobros() {
    return store.getSnapshot().cobros;
  },
};
(window as unknown as { qa: typeof qa }).qa = qa;
function Fixture() {
  const [view, setView] = useState(new URLSearchParams(location.search).get('view') ?? 'registro');
  const [nav, setNav] = useState('');
  qa.setView = setView;
  qa.getNav = () => nav;
  return (
    <SunProvider store={store}>
      {view === 'lote' ? (
        <LoteScreen batchKey={`${inst.id}|2026-12`} onNavigate={(x) => setNav(String(x))} />
      ) : (
        <RegistroScreen
          initialDate="2026-12-03"
          duplicateFromId={view === 'duplicate' ? initial.id : undefined}
          onNavigate={(x) => setNav(String(x))}
        />
      )}
    </SunProvider>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);
