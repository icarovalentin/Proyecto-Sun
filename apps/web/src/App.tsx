import { useEffect, useState } from 'react';
import type { IsoDate } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { AppShell } from './components/AppShell';
import { IconLock } from './components/Icons';
import { SunProvider, useSun } from './data/SunContext';
import type { SunStore } from './data/store';
import { parseHashRoute, routeHref, type AppRoute } from './routes';
import { CalendarioScreen } from './screens/CalendarioScreen';
import { RegistroScreen } from './screens/RegistroScreen';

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

interface RegistroTarget {
  date?: IsoDate;
  editId?: string | null;
  duplicateId?: string | null;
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
  const [registroTarget, setRegistroTarget] = useState<RegistroTarget>({});

  useEffect(() => {
    const onHash = () => setRoute(parseHashRoute(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const navigate = (next: AppRoute, opts: RegistroTarget = {}) => {
    setRegistroTarget(next === 'registro' ? opts : {});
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
      onNavigate={(next) => navigate(next)}
      t={t}
      userName={state.profile?.displayName ?? undefined}
      userInitials={initialsFrom(state.profile?.displayName)}
      syncStatus={syncStatus}
    >
      {route === 'calendario' && <CalendarioScreen onNavigate={navigate} />}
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
        <RegistroScreen
          initialDate={registroTarget.date}
          editGuardiaId={registroTarget.editId}
          duplicateFromId={registroTarget.duplicateId}
          onNavigate={(next) => navigate(next)}
        />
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
