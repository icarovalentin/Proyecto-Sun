import { useState, type ReactNode } from 'react';
import type { Institution } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { useCsvExport } from '../components/ExportCsvSheet';
import { LogoutSheet, SolIcon, sheetDragLabels } from '../components/Overlays';
import type { DevicePrefs } from '../data/store';
import type { AppRoute } from '../routes';
import type { ThemeMode } from '../theme';
import { institutionMeta } from '../ui/institutionMeta';
import { initialsFrom } from '../ui/names';
import { DISPLAY, eyebrow, PATH, Svg } from '../ui/sol';
import { PRIVACY_POLICY_URL, TERMS_URL } from '../legal';

export interface PerfilDesktopProps {
  t: Translator;
  displayName: string;
  prefs: DevicePrefs;
  authEmail?: string | null;
  /** The account only enters with Google and has no password yet. */
  googleOnly?: boolean;
  institutions: Institution[];
  pendingChanges: number;
  onNavigate: (route: AppRoute, opts?: { institutionId?: string }) => void;
  onOpenGestureDemo?: () => void;
  onSelectTheme: (theme: ThemeMode) => void;
  /** Signs out; the sheet shows "Cerrando sesión…" until it is done. */
  onConfirmLogout: () => Promise<unknown>;
  /** The AVISOS controls (V11-1), shown between Apariencia and Tus datos. */
  alertsSlot?: ReactNode;
}

/** Desktop layout for Perfil y ajustes (ref 49-escritorio-perfil.html). */
export function PerfilDesktop({
  t,
  displayName,
  prefs,
  authEmail = null,
  googleOnly = false,
  institutions,
  pendingChanges,
  onNavigate,
  onOpenGestureDemo,
  onSelectTheme,
  onConfirmLogout,
  alertsSlot,
}: PerfilDesktopProps) {
  const { openCsv, csvFeedback, csvSheet } = useCsvExport();
  const [logoutOpen, setLogoutOpen] = useState(false);

  const metaParts = [
    prefs.profession.trim(),
    prefs.city.trim(),
    prefs.regProf.trim() ? t.t('perfil.regProfShort', { num: prefs.regProf.trim() }) : '',
    prefs.ci.trim() ? t.t('perfil.ciShort', { num: prefs.ci.trim() }) : '',
  ].filter(Boolean);
  const subtitle = metaParts.length > 0 ? metaParts.join(' · ') : t.t('perfil.defaultSub');

  const themes: ReadonlyArray<{ id: ThemeMode; label: string }> = [
    { id: 'claro', label: t.t('ajustes.themeClaro') },
    { id: 'oscuro', label: t.t('ajustes.themeOscuro') },
    { id: 'auto', label: t.t('ajustes.themeAuto') },
  ];

  const dataRows: ReadonlyArray<{
    onClick: () => void;
    icon: 'doc' | 'box' | 'refresh' | 'download' | 'gear';
    label: string;
  }> = [
    { onClick: () => onNavigate('finanzas'), icon: 'doc', label: t.t('perfil.pdfMonth') },
    { onClick: openCsv, icon: 'download', label: t.t('exportCsv.ajustesRow') },
    { onClick: () => onNavigate('copia'), icon: 'box', label: t.t('backup.title') },
    { onClick: () => onNavigate('papelera'), icon: 'refresh', label: t.t('perfil.trashConflicts') },
    // Idioma, feriados and the rest live only there.
    { onClick: () => onNavigate('ajustes'), icon: 'gear', label: t.t('ajustes.title') },
  ];

  const chevron = (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--muted)"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );

  return (
    <main
      style={{
        flex: 1,
        minWidth: 0,
        boxSizing: 'border-box',
        padding: '28px 32px 32px',
        display: 'flex',
        flexWrap: 'wrap',
        gap: 28,
        alignItems: 'flex-start',
        alignContent: 'flex-start',
        fontFamily: 'Manrope, system-ui, sans-serif',
      }}
    >
      <section
        style={{
          flex: '999 1 560px',
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
          <h1
            style={{
              margin: 0,
              fontFamily: DISPLAY,
              fontWeight: 800,
              fontSize: 44,
              lineHeight: 1,
              letterSpacing: -1.6,
              whiteSpace: 'nowrap',
            }}
          >
            {t.t('nav.perfil')}
          </h1>
        </div>

        <div
          style={{
            padding: 22,
            borderRadius: 28,
            background: 'var(--hero-bg)',
            color: '#F6F1E7',
            display: 'flex',
            alignItems: 'center',
            gap: 20,
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 76,
              height: 76,
              borderRadius: '50%',
              background: 'var(--sol)',
              color: '#1D1B2C',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: DISPLAY,
              fontWeight: 800,
              fontSize: 28,
              flexShrink: 0,
            }}
          >
            {initialsFrom(displayName)}
          </span>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span
              style={{
                fontFamily: DISPLAY,
                fontSize: 30,
                fontWeight: 800,
                letterSpacing: -0.8,
              }}
            >
              {displayName}
            </span>
            <span style={{ fontSize: 14, fontWeight: 600, color: '#C9C3D6' }}>{subtitle}</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('editar-perfil')}
            style={{
              height: 42,
              padding: '0 16px',
              borderRadius: 21,
              border: 'none',
              background: '#2F2D45',
              color: '#F6F1E7',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 13.5,
              fontWeight: 800,
              fontFamily: 'inherit',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <SolIcon name="edit" size={16} sw={2.2} />
            {t.t('perfil.editProfile')}
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: 4,
          }}
        >
          <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 22, fontWeight: 800 }}>
            {t.t('perfil.myInstitutions')}
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('institucion', {})}
            style={{
              height: 40,
              padding: '0 16px',
              borderRadius: 20,
              border: 'none',
              background: 'var(--sol)',
              color: '#1D1B2C',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 13.5,
              fontWeight: 800,
              fontFamily: 'inherit',
              cursor: 'pointer',
            }}
          >
            <Svg size={16} sw={2.6} join={false}>
              {PATH.plus}
            </Svg>
            {t.t('perfil.addBtn')}
          </button>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))',
            gap: 12,
          }}
        >
          {institutions.map((inst) => (
            <button
              key={inst.id}
              type="button"
              onClick={() => onNavigate('institucion', { institutionId: inst.id })}
              style={{
                padding: '14px 16px',
                borderRadius: 22,
                border: 'none',
                background: 'var(--cell)',
                color: 'var(--ink)',
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                font: 'inherit',
                textAlign: 'left',
                cursor: 'pointer',
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: 42,
                  height: 46,
                  borderRadius: 12,
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  flexShrink: 0,
                }}
              >
                <span style={{ flex: 1, background: inst.color }} />
                <span style={{ flex: 1, background: inst.color, opacity: 0.55 }} />
              </span>
              <div
                style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}
              >
                <span style={{ fontSize: 15.5, fontWeight: 800 }}>{inst.name}</span>
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>
                  {institutionMeta(t, inst)}
                </span>
              </div>
              {chevron}
            </button>
          ))}

          <button
            type="button"
            onClick={() => onNavigate('institucion', {})}
            style={{
              padding: '14px 16px',
              minHeight: 74,
              borderRadius: 22,
              border: '2px dashed var(--dashed)',
              background: 'transparent',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              fontSize: 14,
              fontWeight: 800,
              fontFamily: 'inherit',
              color: 'var(--muted)',
              cursor: 'pointer',
            }}
          >
            <Svg size={18} sw={2.4} join={false}>
              {PATH.plus}
            </Svg>
            {t.t('perfil.newInstCard')}
          </button>
        </div>
      </section>

      <aside
        style={{
          flex: '1 1 300px',
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div
          style={{
            padding: 18,
            borderRadius: 24,
            background: 'var(--cell)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <span style={eyebrow}>{t.t('ajustes.appearance')}</span>
          <div style={{ display: 'flex', padding: 4, borderRadius: 18, background: 'var(--soft)' }}>
            {themes.map((item) => {
              const on = prefs.theme === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onSelectTheme(item.id)}
                  style={{
                    flex: 1,
                    height: 36,
                    borderRadius: 15,
                    border: 'none',
                    background: on ? 'var(--ink)' : 'transparent',
                    color: on ? 'var(--bg)' : 'var(--ink)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 13,
                    fontWeight: 800,
                    fontFamily: 'inherit',
                    cursor: 'pointer',
                  }}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {alertsSlot && (
          <div
            style={{
              padding: 18,
              borderRadius: 24,
              background: 'var(--cell)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <span style={eyebrow}>{t.t('ajustes.alertsSection')}</span>
            {alertsSlot}
          </div>
        )}

        <div
          style={{
            padding: 18,
            borderRadius: 24,
            background: 'var(--cell)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <span style={eyebrow}>{t.t('ajustes.dataSection')}</span>
          {dataRows.map((row) => (
            <button
              key={row.icon}
              type="button"
              onClick={row.onClick}
              style={{
                minHeight: 28,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                border: 'none',
                background: 'transparent',
                padding: 0,
                color: 'var(--ink)',
                fontSize: 14,
                fontWeight: 700,
                fontFamily: 'inherit',
                textAlign: 'left',
                cursor: 'pointer',
              }}
            >
              <SolIcon name={row.icon} size={19} sw={2} />
              <span style={{ flex: 1 }}>{row.label}</span>
              {chevron}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onOpenGestureDemo?.()}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              border: 'none',
              background: 'transparent',
              padding: 0,
              color: 'var(--ink)',
              fontSize: 14,
              fontWeight: 700,
              fontFamily: 'inherit',
              textAlign: 'left',
              cursor: 'pointer',
            }}
          >
            <SolIcon name="info" size={19} sw={2} />
            <span style={{ flex: 1 }}>{t.t('perfil.gestureDemo')}</span>
            {chevron}
          </button>
          <a
            href={TERMS_URL}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              color: 'var(--ink)',
              fontSize: 14,
              fontWeight: 700,
              textDecoration: 'none',
            }}
          >
            <SolIcon name="doc" size={19} sw={2} />
            <span style={{ flex: 1 }}>{t.t('sobre.terms')}</span>
            {chevron}
          </a>
          <a
            href={PRIVACY_POLICY_URL}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              color: 'var(--ink)',
              fontSize: 14,
              fontWeight: 700,
              textDecoration: 'none',
            }}
          >
            <SolIcon name="shield" size={19} sw={2} />
            <span style={{ flex: 1 }}>{t.t('sobre.privacy')}</span>
            {chevron}
          </a>
        </div>

        <div
          style={{
            padding: 18,
            borderRadius: 24,
            background: 'var(--cell)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <span style={eyebrow}>{t.t('ajustes.accountSection')}</span>
          <span style={{ fontSize: 14, fontWeight: 700 }}>
            {authEmail || prefs.email.trim() || t.t('sync.localOnly')}
          </span>
          {authEmail && (
            <button
              type="button"
              onClick={() => onNavigate('cambiar-clave')}
              style={{
                minHeight: 28,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                border: 'none',
                background: 'transparent',
                padding: 0,
                color: 'var(--ink)',
                fontSize: 14,
                fontWeight: 700,
                fontFamily: 'inherit',
                textAlign: 'left',
                cursor: 'pointer',
              }}
            >
              <SolIcon name="key" size={19} sw={2} />
              <span style={{ flex: 1 }}>
                {t.t(googleOnly ? 'cuenta.createPassword' : 'cuenta.changePassword')}
              </span>
              {chevron}
            </button>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={() => (authEmail ? setLogoutOpen(true) : onNavigate('entrar'))}
              style={{
                flex: 1,
                height: 40,
                borderRadius: 20,
                border: 'none',
                background: authEmail ? 'var(--bad-bg)' : 'var(--soft)',
                color: authEmail ? 'var(--bad-ink)' : 'var(--ink)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 13,
                fontWeight: 800,
                fontFamily: 'inherit',
                cursor: 'pointer',
              }}
            >
              {authEmail ? t.t('logout.confirm') : t.t('ajustes.enterAccount')}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('borrar-cuenta')}
              style={{
                flex: 1,
                height: 40,
                borderRadius: 20,
                border: '1.5px solid var(--line)',
                background: 'transparent',
                color: 'var(--muted)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 13,
                fontWeight: 800,
                fontFamily: 'inherit',
                cursor: 'pointer',
              }}
            >
              {t.t('deleteAcc.title')}
            </button>
          </div>
        </div>
      </aside>

      {csvSheet}
      <div className="sol-csv-toast">{csvFeedback}</div>
      {logoutOpen && (
        <LogoutSheet
          dragLabels={sheetDragLabels(t)}
          pendingChanges={pendingChanges}
          title={t.t('logout.title')}
          text={t.t('logout.text', {
            email: authEmail || prefs.email.trim() || t.t('sync.localOnly'),
          })}
          pendingText={t.t('logout.pending', { count: pendingChanges })}
          confirmLabel={t.t('logout.confirm')}
          cancelLabel={t.t('common.cancel')}
          busyLabel={t.t('logout.busy')}
          busyNote={t.t('logout.busyNote')}
          onConfirm={async () => {
            await onConfirmLogout();
            setLogoutOpen(false);
          }}
          onClose={() => setLogoutOpen(false)}
        />
      )}
    </main>
  );
}
