/**
 * Dev-only sample data matching docs/visual-reference (Dra. Laura Giménez, Dec 2026).
 * In `pnpm dev`, run `await __sunSeed()` in the browser console. Never bundled in production.
 */
import type { SunStore } from '../data/store';

const D = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

export async function seedReference(store: SunStore): Promise<void> {
  await store.saveProfile({ displayName: 'Dra. Laura Giménez' });
  const ips = await store.saveInstitution({
    name: 'IPS Ingavi',
    color: '#0F9D8A',
    diaPago: 10,
    rates: {
      diurna: { semana: 75000, finde: 110000, feriado: 110000 },
      nocturna: { semana: 90000, finde: 120000, feriado: null },
    },
    times: { diurna: { start: '07:00', end: '19:00' }, nocturna: { start: '19:00', end: '07:00' } },
  });
  const mig = await store.saveInstitution({
    name: 'Sanatorio Migone',
    color: '#D6336C',
    diaPago: 25,
    rates: {
      diurna: { semana: 80000, finde: null, feriado: null },
      nocturna: { semana: 90000, finde: null, feriado: null },
    },
    times: { diurna: { start: '07:00', end: '19:00' }, nocturna: { start: '19:00', end: '07:00' } },
  });
  const cli = await store.saveInstitution({
    name: 'Hospital de Clínicas',
    color: '#2F6FED',
    diaPago: 15,
    rates: {
      diurna: { semana: 82500, finde: 110000, feriado: 110000 },
      nocturna: { semana: 110000, finde: 120000, feriado: 120000 },
    },
    times: { diurna: { start: '07:00', end: '19:00' }, nocturna: { start: '19:00', end: '07:00' } },
  });
  const day = { start: '07:00', end: '19:00' };
  const night = { start: '19:00', end: '07:00' };
  const add = (id: string, date: string, t: typeof day, note?: string) =>
    store.saveGuardia(id, { date, ...t, acceptClash: true, ...(note ? { note } : {}) });

  // IPS Ingavi: Jun–Nov (Jun–Oct cobrados), plus December.
  for (const [m, days] of [
    [6, [2, 9, 16, 23, 30]],
    [7, [7, 14, 21, 28]],
    [8, [4, 11, 18, 25]],
    [9, [1, 8, 15, 22, 29]],
    [10, [6, 13, 20, 27]],
  ] as const) {
    for (const d of days) await add(ips.id, D(2026, m, d), day);
    await add(ips.id, D(2026, m, days[0] + 2), night);
    await store.markBatchPaid(ips.id, `2026-${String(m).padStart(2, '0')}`, {
      paidOn: D(2026, m + 1, 9),
    });
  }
  for (const d of [3, 10, 24]) await add(ips.id, D(2026, 11, d), day);
  await add(ips.id, D(2026, 11, 17), day, 'Reemplazo del Dr. Ortiz');
  for (const d of [12, 26]) await add(ips.id, D(2026, 11, d), night);
  for (const d of [1, 5, 10, 15, 22, 25, 29]) await add(ips.id, D(2026, 12, d), day);

  for (const d of [5, 12, 19]) await add(mig.id, D(2026, 11, d), night);
  await store.markBatchPaid(mig.id, '2026-11', { paidOn: D(2026, 11, 25) });
  for (const d of [3, 12, 17, 24]) await add(mig.id, D(2026, 12, d), night);

  for (const d of [8, 22]) await add(cli.id, D(2026, 10, d), day);
  for (const d of [11, 25]) await add(cli.id, D(2026, 11, d), night);
  await add(cli.id, D(2026, 12, 8), day);
  await add(cli.id, D(2026, 12, 8), night);
  await add(cli.id, D(2026, 12, 19), day);
  await add(cli.id, D(2026, 12, 31), night);

  await store.savePrefs({
    onboardingDone: true,
    profession: 'Clínica médica',
    city: 'Asunción',
    regProf: '12.345',
    ci: '3.456.789',
    phone: '+595 981 234 567',
    email: 'laura.gimenez@correo.com',
    institutionInfo: {
      [ips.id]: {
        legalName: 'Instituto de Previsión Social · Hospital Ingavi',
        sector: 'Urgencias adultos',
        contactName: 'Lic. Marta Benítez',
        contactRole: 'Tesorería',
        contact: 'tesoreria.ingavi@ips.gov.py',
        address: 'Av. Ingavi c/ Tte. Cusmanich, Fdo. de la Mora',
        ruc: '',
      },
    },
  });
}
