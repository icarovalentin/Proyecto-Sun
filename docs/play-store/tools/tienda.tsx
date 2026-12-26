import { createRoot } from 'react-dom/client';
import { SunApp } from './App';
import type { AuthController } from './data/auth';
import type { SunStore } from './data/store';
import './fonts/fonts.css';
import './styles.css';

// Sample account for the store screenshots: no server, invented names and institutions.
const user = { id: 'tienda-demo', email: 'laura.gimenez@example.com', name: 'Dra. Laura Giménez' };
const ok = async () => ({ ok: true as const });
const auth: AuthController = {
  configured: true,
  client: null,
  getUser: async () => user,
  subscribe: (listener) => {
    queueMicrotask(() => listener(user, 'INITIAL_SESSION'));
    return () => {};
  },
  watchCallbacks: () => () => {},
  isRecovering: () => false,
  updatePassword: ok,
  cancelRecovery: ok,
  signInWithGoogle: ok,
  signUpWithEmail: ok,
  signInWithEmail: ok,
  resetPassword: ok,
  resendConfirmation: ok,
  signOut: ok,
  deleteAccount: ok,
};

const D = (m: number, d: number) =>
  `2026-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const day = { start: '07:00', end: '19:00' };
const night = { start: '19:00', end: '07:00' };

async function seed(store: SunStore, opts: { overdue?: boolean; dark?: boolean }) {
  await store.saveProfile({ displayName: 'Dra. Laura Giménez' });
  const inst = (name: string, color: string, diaPago: number, d: number[], n: number[]) =>
    store.saveInstitution({
      name,
      color,
      diaPago,
      rates: {
        diurna: { semana: d[0]!, finde: d[1]!, feriado: d[2]! },
        nocturna: { semana: n[0]!, finde: n[1]!, feriado: n[2]! },
      },
      times: { diurna: day, nocturna: night },
    });
  const lap = await inst(
    'Hospital Lapacho',
    '#0F9D8A',
    10,
    [75000, 90000, 110000],
    [90000, 110000, 120000],
  );
  const jaz = await inst(
    'Sanatorio Jazmín',
    '#D6336C',
    25,
    [80000, 95000, 110000],
    [90000, 110000, 120000],
  );
  const mbu = await inst(
    'Clínica Mburucuyá',
    '#2F6FED',
    15,
    [82500, 100000, 110000],
    [100000, 115000, 120000],
  );
  const add = (id: string, m: number, d: number, t: typeof day) =>
    store.saveGuardia(id, { date: D(m, d), ...t });
  const paid = (id: string, m: number, d: number) =>
    store.markBatchPaid(id, `2026-${String(m).padStart(2, '0')}`, { paidOn: D(m + 1, d) });
  const past: [number, number[], number[], number[]][] = [
    [1, [6, 13, 20, 27], [9], [15]],
    [2, [3, 10, 17, 24], [6, 20], []],
    [3, [3, 10, 17, 31], [13], [5, 19]],
    [4, [7, 14, 21, 28], [10, 24], []],
    [5, [5, 12, 19, 26], [8], [21]],
    [6, [2, 9, 16, 23, 30], [5, 19], [11]],
    [7, [7, 14, 21, 28], [10, 24], [16]],
    [8, [4, 11, 18, 25], [7, 21], [13, 27]],
    [9, [1, 8, 15, 22], [11, 25], [17]],
    [10, [6, 13, 20, 27], [2, 16, 30], [8, 22]],
    [11, [3, 10, 17, 24], [6, 20], [12, 26]],
  ];
  for (const [m, a, b, c] of past) {
    for (const d of a) await add(lap.id, m, d, day);
    for (const d of b) await add(jaz.id, m, d, night);
    for (const d of c) await add(mbu.id, m, d, day);
    await paid(lap.id, m, 9);
    if (m < 11 && b.length) await paid(jaz.id, m, 24);
    if (c.length && (m < 11 || !opts.overdue)) await paid(mbu.id, m, 14);
  }
  for (const d of [1, 5, 9, 15, 22, 29]) await add(lap.id, 12, d, day);
  for (const d of [3, 11, 18, 26]) await add(jaz.id, 12, d, night);
  for (const d of [7, 13, 20]) await add(mbu.id, 12, d, day);
  await add(mbu.id, 12, 13, night);
  await store.savePrefs({
    onboardingDone: true,
    profession: 'Clínica médica',
    city: 'Asunción',
    email: user.email,
    monthlyGoal: 16_000_000 as never,
    theme: opts.dark ? 'oscuro' : 'claro',
  });
}

createRoot(document.getElementById('root')!).render(<SunApp auth={auth} remote={null} />);
(window as unknown as Record<string, unknown>).__tiendaSeed = (opts: {
  overdue?: boolean;
  dark?: boolean;
}) => seed((window as unknown as { __sunStore: SunStore }).__sunStore, opts);
