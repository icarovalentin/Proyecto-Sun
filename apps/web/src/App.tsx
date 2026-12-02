import {
  COUNTRIES,
  DEFAULT_COUNTRY,
  create24h,
  holidayLookup,
  preview,
  type Rates,
} from '@sun/core';
import { createTranslator } from '@sun/i18n';

const t = createTranslator(DEFAULT_COUNTRY);
const ctx = { holidays: holidayLookup(DEFAULT_COUNTRY) };

// IPS Ingavi, the real configuration from the spec
const IPS = {
  id: 'demo-ips',
  rates: {
    diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
    nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
  } satisfies Rates,
  times: { diurna: { start: '07:00', end: '19:00' }, nocturna: { start: '19:00', end: '07:00' } },
};

const cases = [
  { date: '2026-12-01', start: '07:00', end: '19:00' },
  { date: '2026-12-08', start: '07:00', end: '19:00' },
  { date: '2026-12-08', start: '19:00', end: '07:00' },
].map((s) => ({ s, p: preview(IPS.rates, s, ctx) }));

const full24 = create24h(IPS, '2026-12-08', ctx);

/**
 * F0 shell: proves the app runs on the shared core and the i18n layer.
 * Real screens (Solsticio) start in F1.
 */
export function App() {
  return (
    <main className="shell">
      <header className="brand">
        <span className="sun" aria-hidden />
        <div>
          <h1>{t.t('app.name')}</h1>
          <p>{t.t('app.tagline')}</p>
        </div>
      </header>

      <section className="card">
        <h2>{t.t('dev.engine.title')}</h2>
        <p className="muted">{t.t('dev.engine.subtitle')}</p>
        <table>
          <thead>
            <tr>
              <th>{t.t('dev.engine.case')}</th>
              <th className="num">{t.t('dev.engine.total')}</th>
            </tr>
          </thead>
          <tbody>
            {cases.map(({ s, p }) => (
              <tr key={s.date + s.start}>
                <td>
                  {p.jornada === 'diurna' ? '☀' : '☾'} {t.t(`jornada.${p.jornada}`)} ·{' '}
                  {t.date(s.date)} · {p.holidayName ?? t.t(`tipoDia.${p.tipoDia}`)}
                  {p.nextDay && <span className="tag">{t.t('guardia.nextDay')}</span>}
                </td>
                <td className="num">{t.money(p.suggestedAmount)}</td>
              </tr>
            ))}
            <tr className="total">
              <td>24 h · {t.date('2026-12-08')}</td>
              <td className="num">{t.money(full24[0].amount + full24[1].amount)}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>{t.t('dev.engine.countries')}</h2>
        <ul className="countries">
          {Object.values(COUNTRIES).map((c) => (
            <li key={c.code} className={c.enabled ? '' : 'off'}>
              {t.t(c.nameKey)} · {c.currency.code}
              {!c.enabled && <span className="tag">{t.t('country.comingSoon')}</span>}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
