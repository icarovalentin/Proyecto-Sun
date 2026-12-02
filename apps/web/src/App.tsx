import { useEffect, useState } from 'react';
import {
  COUNTRIES,
  DEFAULT_COUNTRY,
  create24h,
  holidayLookup,
  preview,
  type Rates,
} from '@sun/core';
import type { Translator } from '@sun/i18n';
import { AppShell } from './components/AppShell';
import { IconClose, IconLock, SunMark } from './components/Icons';
import { ClockDial, SectionLabel, SplitDayCell } from './components/SolsticioUI';
import { SunProvider, useSun } from './data/SunContext';
import type { SunStore } from './data/store';
import { parseHashRoute, routeHref, type AppRoute } from './routes';

const ctx = { holidays: holidayLookup(DEFAULT_COUNTRY) };

// IPS Ingavi reference examples verified by @sun/core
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

function CalendarioPlaceholder({ t }: { t: Translator }) {
  return (
    <div className="sol-page">
      <header className="sol-header">
        <div className="sol-brand-inline">
          <SunMark size={30} label={t.t('app.name')} />
          <span className="sol-brand-wordmark">{t.t('app.name')}</span>
        </div>
      </header>

      <section className="sol-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <ClockDial mode="diurna" size={56} inset={8} innerBg="var(--card)">
            <span style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 13 }}>
              12 h
            </span>
          </ClockDial>
          <div>
            <h1 className="sol-h1">{t.t('nav.calendario')}</h1>
            <p className="sol-muted">{t.t('f1.wip.calendario')}</p>
          </div>
        </div>
      </section>

      <section className="sol-card">
        <h2 className="sol-h1" style={{ fontSize: 20 }}>
          {t.t('dev.engine.title')}
        </h2>
        <p className="sol-muted">{t.t('dev.engine.subtitle')}</p>
        <table className="sol-table">
          <thead>
            <tr>
              <th>{t.t('dev.engine.case')}</th>
              <th className="num">{t.t('dev.engine.total')}</th>
            </tr>
          </thead>
          <tbody>
            {cases.map(({ s, p }) => (
              <tr key={s.date + s.start}>
                <td style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <SplitDayCell
                    size="sm"
                    topColor={p.jornada === 'diurna' ? '#0F9D8A' : null}
                    bottomColor={p.jornada === 'nocturna' ? '#0F9D8A' : null}
                  />
                  <span>
                    {t.t(`jornada.${p.jornada}`)} · {t.date(s.date)} ·{' '}
                    {p.holidayName ?? t.t(`tipoDia.${p.tipoDia}`)}
                    {p.nextDay && <span className="sol-tag">{t.t('guardia.nextDay')}</span>}
                  </span>
                </td>
                <td className="num">{t.money(p.suggestedAmount)}</td>
              </tr>
            ))}
            <tr className="total">
              <td style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <SplitDayCell size="sm" topColor="#0F9D8A" bottomColor="#0F9D8A" />
                <span>24 h · {t.date('2026-12-08')}</span>
              </td>
              <td className="num">{t.money(full24[0].amount + full24[1].amount)}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className="sol-card">
        <SectionLabel>{t.t('dev.engine.countries')}</SectionLabel>
        <ul className="sol-countries">
          {Object.values(COUNTRIES).map((c) => (
            <li key={c.code} className={c.enabled ? '' : 'off'}>
              {t.t(c.nameKey)} · {c.currency.code}
              {!c.enabled && <span className="sol-tag">{t.t('country.comingSoon')}</span>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function TabStub({ title, badge, subtitle }: { title: string; badge?: string; subtitle: string }) {
  return (
    <div className="sol-page">
      <header className="sol-header">
        <h1 className="sol-h1">{title}</h1>
      </header>
      <section className="sol-card">
        {badge && (
          <span className="sol-pill sol-pill--pendiente" style={{ marginBottom: 10 }}>
            <IconLock size={11} />
            {badge}
          </span>
        )}
        <p className="sol-muted" style={{ marginTop: 0 }}>
          {subtitle}
        </p>
      </section>
    </div>
  );
}

function initialsFrom(name: string | null | undefined): string {
  if (!name?.trim()) return '☀';
  const parts = name.trim().split(/\s+/);
  return (
    parts
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || '☀'
  );
}

function SunShellRouter({
  initialRoute,
  t: overrideT,
}: {
  initialRoute?: AppRoute;
  t?: Translator;
}) {
  const { state } = useSun();
  const t = overrideT ?? state.t;

  const [route, setRoute] = useState<AppRoute>(() => {
    if (initialRoute) return initialRoute;
    if (typeof window !== 'undefined') return parseHashRoute(window.location.hash);
    return 'calendario';
  });

  useEffect(() => {
    const onHash = () => setRoute(parseHashRoute(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const navigate = (next: AppRoute) => {
    setRoute(next);
    if (typeof window !== 'undefined' && window.location.hash !== routeHref(next)) {
      window.location.hash = routeHref(next);
    }
  };

  const syncStatus =
    state.pendingChanges > 0
      ? t.t('sync.pending', { count: state.pendingChanges })
      : t.t('sync.localOnly');

  return (
    <AppShell
      route={route}
      onNavigate={navigate}
      t={t}
      userName={state.profile?.displayName ?? undefined}
      userInitials={initialsFrom(state.profile?.displayName)}
      syncStatus={syncStatus}
    >
      {route === 'calendario' && <CalendarioPlaceholder t={t} />}
      {route === 'resumen' && <TabStub title={t.t('nav.resumen')} subtitle={t.t('f1.wip.tab')} />}
      {(route === 'finanzas' || route === 'guardias' || route === 'lote') && (
        <TabStub title={t.t('nav.finanzas')} subtitle={t.t('f1.wip.tab')} />
      )}
      {route === 'equipos' && (
        <TabStub
          title={t.t('equipos.title')}
          badge={t.t('equipos.badge')}
          subtitle={t.t('f1.wip.tab')}
        />
      )}
      {(route === 'perfil' || route === 'institucion' || route === 'ajustes') && (
        <TabStub title={t.t('nav.perfil')} subtitle={t.t('f1.wip.tab')} />
      )}
      {route === 'registro' && (
        <div className="sol-page">
          <header className="sol-header">
            <button
              type="button"
              className="sol-circle-btn"
              aria-label={t.t('nav.close')}
              onClick={() => navigate('calendario')}
            >
              <IconClose size={20} />
            </button>
            <h1 className="sol-h1" style={{ fontSize: 20 }}>
              {t.t('nav.nuevaGuardia')}
            </h1>
            <span style={{ width: 44 }} aria-hidden="true" />
          </header>
          <section className="sol-card">
            <p className="sol-muted" style={{ marginTop: 0 }}>
              {t.t('f1.wip.tab')}
            </p>
          </section>
        </div>
      )}
    </AppShell>
  );
}

export function SunApp({
  initialRoute,
  t,
  store,
}: {
  initialRoute?: AppRoute;
  t?: Translator;
  store?: SunStore;
}) {
  return (
    <SunProvider store={store}>
      <SunShellRouter initialRoute={initialRoute} t={t} />
    </SunProvider>
  );
}

export function App() {
  return <SunApp />;
}
