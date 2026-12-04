import { useRef, type ReactNode } from 'react';
import { ScreenSwipeRegion } from './ScreenSwipeRegion';
import type { PreviewData } from './ScreenSwipePreview';
import type { Translator } from '@sun/i18n';
import {
  activeTabFor,
  BOTTOM_TABS,
  isFullscreenRoute,
  routeHref,
  showsFloatingAdd,
  SIDEBAR_TABS,
  type AppRoute,
  type TabRoute,
} from '../routes';
import { useDesktop } from '../ui/useDesktop';
import {
  IconCalendario,
  IconEquipos,
  IconFinanzas,
  IconLock,
  IconPerfil,
  IconPlus,
  IconResumen,
  SunMark,
} from './Icons';

export interface AppShellProps {
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  t: Translator;
  userName?: string;
  userInitials?: string;
  syncStatus?: string;
  equiposAvailable?: boolean;
  previewData?: PreviewData;
  previewIdentity?: string;
  children: ReactNode;
}

function TabIcon({ tab, active, size }: { tab: TabRoute; active: boolean; size?: number }) {
  const sw = active ? 2.2 : 1.9;
  switch (tab) {
    case 'resumen':
      return <IconResumen size={size ?? 22} strokeWidth={sw} />;
    case 'finanzas':
      return <IconFinanzas size={size ?? 22} strokeWidth={sw} />;
    case 'calendario':
      return <IconCalendario size={size ?? 26} strokeWidth={active ? 2.1 : 2.1} />;
    case 'equipos':
      return <IconEquipos size={size ?? 22} strokeWidth={sw} />;
    case 'perfil':
      return <IconPerfil size={size ?? 22} strokeWidth={sw} />;
  }
}

function bottomLabel(t: Translator, tab: TabRoute): string {
  if (tab === 'finanzas') return t.t('nav.finanzasShort');
  return t.t(`nav.${tab}`);
}

function sidebarLabel(t: Translator, tab: TabRoute): string {
  return t.t(`nav.${tab}`);
}

/**
 * Solsticio navigation shell (Main.dc.html + AEscritorio.dc.html):
 * - Mobile: floating 5-slot dark pill bar with elevated central Calendario circle & Equipos lock badge.
 * - Desktop (>= 960px): dark left sidebar with Sun logo, orange Nueva guardia button, 5 links & user card.
 * - Rule §8: floating "+" FAB renders exclusively on the Calendario route.
 */
export function AppShell({
  route,
  onNavigate,
  t,
  userName,
  userInitials = '☀',
  syncStatus,
  equiposAvailable = false,
  previewData,
  previewIdentity,
  children,
}: AppShellProps) {
  const desktop = useDesktop();
  const barRef = useRef<HTMLElement>(null);
  const activeTab = activeTabFor(route);
  const fullscreen =
    isFullscreenRoute(route) && !(desktop && (route === 'lote' || route === 'registro'));
  const bareMain =
    route === 'calendario' ||
    route === 'finanzas' ||
    route === 'guardias' ||
    route === 'resumen' ||
    route === 'perfil' ||
    route === 'lote' ||
    (desktop && route === 'registro');
  const showFab = showsFloatingAdd(route);

  return (
    <div className={`sol-shell ${fullscreen ? 'sol-shell--fullscreen' : ''}`}>
      {!fullscreen && (
        <aside className="sol-sidebar" aria-label={t.t('nav.mainLabel')}>
          <div className="sol-sidebar-brand">
            <SunMark size={34} bg="#F6F1E7" label={t.t('app.name')} />
            <span className="sol-sidebar-wordmark">{t.t('app.name')}</span>
          </div>

          <a
            href={routeHref('registro')}
            className="sol-sidebar-cta"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('registro');
            }}
          >
            <IconPlus size={18} strokeWidth={2.8} />
            <span>{t.t('nav.nuevaGuardia')}</span>
          </a>

          <nav className="sol-sidebar-nav" aria-label={t.t('nav.mainLabel')}>
            {SIDEBAR_TABS.map((tab) => {
              const active = activeTab === tab;
              const isEquipos = tab === 'equipos' && !equiposAvailable;
              return (
                <a
                  key={tab}
                  href={routeHref(tab)}
                  aria-current={active ? 'page' : undefined}
                  aria-label={isEquipos ? t.t('nav.equiposLocked') : undefined}
                  className={`sol-sidebar-link ${active ? 'is-active' : ''} ${isEquipos ? 'is-locked' : ''}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(tab);
                  }}
                >
                  <TabIcon tab={tab} active={active} size={20} />
                  <span className="sol-sidebar-link-text">{sidebarLabel(t, tab)}</span>
                  {isEquipos && (
                    <span className="sol-sidebar-lock" aria-hidden="true">
                      <IconLock size={14} strokeWidth={2.6} />
                    </span>
                  )}
                </a>
              );
            })}
          </nav>

          <div className="sol-sidebar-user">
            <span className="sol-sidebar-avatar" aria-hidden="true">
              {userInitials}
            </span>
            <span className="sol-sidebar-user-meta">
              <strong>{userName ?? t.t('app.name')}</strong>
              <span>{syncStatus ?? t.t('sync.localOnly')}</span>
            </span>
          </div>
        </aside>
      )}

      <div
        className={`sol-main ${fullscreen ? 'sol-main--fullscreen' : ''} ${bareMain ? 'sol-main--bare' : ''}`}
      >
        {desktop ? (
          children
        ) : (
          <ScreenSwipeRegion
            key={previewIdentity}
            route={route}
            onNavigate={onNavigate}
            t={t}
            previewData={previewData}
            barRef={barRef}
          >
            {children}
          </ScreenSwipeRegion>
        )}
      </div>

      {showFab && (
        <a
          href={routeHref('registro')}
          aria-label={t.t('nav.registerGuardia')}
          className="sol-fab"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('registro');
          }}
        >
          <IconPlus size={28} strokeWidth={2.6} />
        </a>
      )}

      {!fullscreen && (
        <nav
          ref={barRef}
          className="sol-bottom-nav"
          aria-label={t.t('nav.mainLabel')}
          style={
            route === 'finanzas' || route === 'guardias'
              ? { boxShadow: '0 -10px 30px color-mix(in srgb, var(--bg) 95%, transparent)' }
              : undefined
          }
        >
          <span
            className="sol-nav-swipe-indicator"
            aria-hidden="true"
            style={{ left: `calc(${(BOTTOM_TABS.indexOf(activeTab) + 0.5) * 20}% - 12px)` }}
          />
          {BOTTOM_TABS.map((tab) => {
            const active = activeTab === tab;
            if (tab === 'calendario') {
              return (
                <a
                  key={tab}
                  href={routeHref(tab)}
                  aria-current={active ? 'page' : undefined}
                  className={`sol-nav-center ${active ? 'is-active' : ''}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(tab);
                  }}
                >
                  <span className="sol-nav-center-orb">
                    <TabIcon tab={tab} active={active} size={26} />
                  </span>
                  <span>{bottomLabel(t, tab)}</span>
                </a>
              );
            }
            const isEquipos = tab === 'equipos' && !equiposAvailable;
            return (
              <a
                key={tab}
                href={routeHref(tab)}
                aria-current={active ? 'page' : undefined}
                aria-label={isEquipos ? t.t('nav.equiposLocked') : undefined}
                className={`sol-nav-item ${active ? 'is-active' : ''} ${isEquipos ? 'is-locked' : ''}`}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(tab);
                }}
              >
                <span className="sol-nav-icon-wrap">
                  <TabIcon tab={tab} active={active} size={22} />
                  {isEquipos && (
                    <span className="sol-nav-lock-badge" aria-hidden="true">
                      <IconLock size={9} strokeWidth={3} />
                    </span>
                  )}
                </span>
                <span>{bottomLabel(t, tab)}</span>
              </a>
            );
          })}
        </nav>
      )}
    </div>
  );
}
