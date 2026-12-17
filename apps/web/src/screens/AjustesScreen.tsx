import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { COUNTRIES } from '@sun/core';
import { LogoutSheet } from '../components/Overlays';
import { useSun } from '../data/SunContext';
import { ValidationException } from '../data/store';
import type { AppRoute } from '../routes';
import type { ThemeMode } from '../theme';
import { DISPLAY, PATH, Svg, circleBtn, eyebrow } from '../ui/sol';

export interface AjustesScreenProps {
  onNavigate: (route: AppRoute) => void;
}

/**
 * Solsticio Ajustes, ported 1:1 from docs/visual-reference/html/10-ajustes.html.
 * Until sync/auth land (F2/F3) the data rows are the JSON backup actions and the
 * account card states offline mode; the layout and styles stay the reference's.
 */
export function AjustesScreen({ onNavigate }: AjustesScreenProps) {
  const { store, state, auth, sync } = useSun();
  const { t, prefs, today, pendingChanges } = state;
  // Same wording as the sidebar: the cloud row only says "on this device" when it really is.
  const cloudStatus =
    sync.status === 'syncing'
      ? t.t('sync.syncing')
      : pendingChanges > 0
        ? t.t('sync.pending', { count: pendingChanges })
        : auth.user && sync.status === 'synced'
          ? t.t('sync.cloudSynced')
          : t.t('sync.localOnly');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [logoutOpen, setLogoutOpen] = useState(false);

  const themes: ReadonlyArray<{ id: ThemeMode; label: string }> = [
    { id: 'claro', label: t.t('ajustes.themeClaro') },
    { id: 'oscuro', label: t.t('ajustes.themeOscuro') },
    { id: 'auto', label: t.t('ajustes.themeAuto') },
  ];

  const handleExportJson = async () => {
    const json = await store.exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sun-backup-${today}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    try {
      const text = await file.text();
      const imported = await store.importBackupJson(text);
      setFeedback({
        kind: 'ok',
        text: t.t('ajustes.importSuccess', {
          insts: imported.institutions,
          guardias: imported.guardias,
          cobros: imported.cobros,
        }),
      });
    } catch (err) {
      if (err instanceof ValidationException) {
        setFeedback({ kind: 'err', text: t.t('ajustes.importError') });
      } else {
        setFeedback({ kind: 'err', text: t.t('ajustes.importError') });
      }
    }
  };

  const sec: CSSProperties = {
    padding: '14px 16px 0px',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  };
  const label: CSSProperties = { ...eyebrow, paddingLeft: 4 };
  const group: CSSProperties = { borderRadius: 20, background: 'var(--cell)', overflow: 'hidden' };
  const rowBody: CSSProperties = { flex: '1 1 0%', display: 'flex', flexDirection: 'column' };
  const sub: CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--muted)' };
  const line = '1px solid var(--line-soft)';

  const switchRow = (title: string, subtitle: string, on: boolean, toggle: () => void) => (
    <div
      style={{
        minHeight: 63,
        padding: '0px 14px',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        borderBottom: line,
      }}
    >
      <span style={rowBody}>
        <b style={{ fontSize: 14.5 }}>{title}</b>
        <span style={sub}>{subtitle}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={title}
        onClick={toggle}
        style={{
          width: 52,
          height: 32,
          borderRadius: 16,
          border: 'none',
          background: on ? 'rgb(15, 157, 138)' : 'var(--track)',
          position: 'relative',
          padding: 0,
          flexShrink: 0,
        }}
      >
        <span
          style={{
            position: 'absolute',
            top: 4,
            left: on ? 24 : 4,
            width: 24,
            height: 24,
            borderRadius: '50%',
            background: 'var(--cell)',
            boxShadow: 'rgba(0, 0, 0, 0.25) 0px 1px 3px',
            transition: 'left 160ms ease',
          }}
        />
      </button>
    </div>
  );

  const actionRow = (icon: ReactNode, text: string, onClick: () => void, last: boolean) => (
    <button
      type="button"
      onClick={onClick}
      style={{
        width: '100%',
        minHeight: 54,
        padding: '0px 14px',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        border: 'none',
        borderBottom: last ? 'none' : line,
        background: 'transparent',
        font: '700 14.5px Manrope, sans-serif',
        color: 'var(--ink)',
        textAlign: 'left',
      }}
    >
      <Svg size={20}>{icon}</Svg>
      <span style={{ flex: '1 1 0%' }}>{text}</span>
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="var(--muted)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M9 6l6 6-6 6" />
      </svg>
    </button>
  );

  const countries = Object.values(COUNTRIES).filter((c) => c.enabled);

  return (
    <div
      style={{
        position: 'relative',
        minHeight: '100dvh',
        boxSizing: 'border-box',
        paddingBottom: 22,
        background: 'var(--bg)',
        color: 'var(--ink)',
        fontFamily: 'Manrope, system-ui, sans-serif',
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px 0px' }}>
        <button
          type="button"
          aria-label={t.t('nav.back')}
          onClick={() => onNavigate('perfil')}
          style={circleBtn}
        >
          <Svg size={20} sw={2.2}>
            {PATH.back}
          </Svg>
        </button>
        <h1
          style={{
            margin: 0,
            fontFamily: DISPLAY,
            fontSize: 26,
            fontWeight: 800,
            letterSpacing: -0.6,
          }}
        >
          {t.t('ajustes.title')}
        </h1>
      </header>

      <section style={{ ...sec, paddingTop: 16 }}>
        <span style={label}>{t.t('ajustes.appearance')}</span>
        <div
          role="radiogroup"
          aria-label={t.t('ajustes.appearance')}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0px, 1fr))',
            padding: 4,
            gap: 4,
            borderRadius: 20,
            background: 'var(--soft)',
          }}
        >
          {themes.map((item) => {
            const on = prefs.theme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => void store.savePrefs({ theme: item.id })}
                style={{
                  height: 44,
                  borderRadius: 16,
                  border: 'none',
                  background: on ? 'var(--ink)' : 'transparent',
                  color: on ? 'var(--bg)' : 'var(--ink)',
                  font: '800 13px Manrope, sans-serif',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </section>

      <section style={sec}>
        <span style={label}>{t.t('ajustes.countrySection')}</span>
        {countries.map((c) => (
          <div
            key={c.code}
            style={{
              padding: '12px 14px',
              borderRadius: 20,
              background: 'var(--cell)',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <span
              style={{
                width: 40,
                height: 40,
                borderRadius: 12,
                background: 'var(--ink)',
                color: 'var(--bg)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: DISPLAY,
                fontWeight: 800,
                fontSize: 14,
                flexShrink: 0,
              }}
            >
              {c.code}
            </span>
            <span style={rowBody}>
              <b style={{ fontSize: 14.5 }}>{t.t(c.nameKey)}</b>
              <span style={sub}>{t.t('ajustes.countryMetaPY')}</span>
            </span>
            <span
              style={{
                fontSize: 11,
                fontWeight: 800,
                color: 'var(--sol-ink-badge)',
                background: 'var(--sol-bg)',
                height: 24,
                padding: '0px 8px',
                borderRadius: 12,
                display: 'flex',
                alignItems: 'center',
                flexShrink: 0,
              }}
            >
              {t.t('ajustes.moreCountries')}
            </span>
          </div>
        ))}
        <button
          type="button"
          onClick={() => onNavigate('feriados')}
          style={{
            padding: '12px 14px',
            borderRadius: 20,
            border: 'none',
            background: 'var(--cell)',
            color: 'var(--ink)',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            textAlign: 'left',
            fontFamily: 'inherit',
          }}
        >
          <span
            style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              background: 'var(--soft)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Svg size={20}>
              <path d="M7 3v3M17 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" />
            </Svg>
          </span>
          <span style={rowBody}>
            <b style={{ fontSize: 14.5 }}>{t.t('holidays.screenTitle')}</b>
            <span style={sub}>{t.t('holidays.rowSub')}</span>
          </span>
          <Svg size={18}>{PATH.chevronRight}</Svg>
        </button>
      </section>

      <section style={sec}>
        <span style={label}>{t.t('ajustes.alertsSection')}</span>
        <div style={group}>
          {switchRow(
            t.t('ajustes.remShift'),
            t.t('ajustes.remShiftSub'),
            prefs.reminderBefore2h,
            () => void store.savePrefs({ reminderBefore2h: !prefs.reminderBefore2h }),
          )}
          {switchRow(
            t.t('ajustes.remDue'),
            t.t('ajustes.remDueSub'),
            prefs.reminderOverdue,
            () => void store.savePrefs({ reminderOverdue: !prefs.reminderOverdue }),
          )}
        </div>
      </section>

      <section style={sec}>
        <span style={label}>{t.t('ajustes.dataSection')}</span>
        <div style={group}>
          <div
            style={{
              minHeight: 63,
              padding: '0px 14px',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              borderBottom: line,
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: 34,
                height: 34,
                borderRadius: '50%',
                background: 'var(--ok-bg)',
                color: 'var(--ok-ink)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Svg size={17} sw={2.4}>
                {PATH.check}
              </Svg>
            </span>
            <span style={rowBody}>
              <b style={{ fontSize: 14.5 }}>{t.t('ajustes.cloudTitle')}</b>
              <span style={sub}>{cloudStatus}</span>
            </span>
          </div>
          {actionRow(
            <path d="M12 3v12M7 10l5 5 5-5M4 19h16" />,
            t.t('ajustes.exportJson'),
            () => void handleExportJson(),
            false,
          )}
          {actionRow(
            <path d="M12 15V3M7 8l5-5 5 5M4 19h16" />,
            t.t('ajustes.importJson'),
            () => fileInputRef.current?.click(),
            false,
          )}
          {actionRow(
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
            t.t('trash.rowAjustes'),
            () => onNavigate('papelera'),
            false,
          )}
          {actionRow(
            <path d="M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10" />,
            t.t('backup.title'),
            () => onNavigate('copia'),
            false,
          )}
          {actionRow(
            <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 8v5m0-8h.01" />,
            t.t('sobre.title'),
            () => onNavigate('sobre'),
            true,
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={(e) => void handleImportFile(e)}
          />
        </div>
        {feedback && (
          <span
            role={feedback.kind === 'err' ? 'alert' : 'status'}
            style={{
              padding: '12px 14px',
              borderRadius: 18,
              background: feedback.kind === 'ok' ? 'var(--ok-bg)' : 'var(--bad-bg)',
              color: feedback.kind === 'ok' ? 'var(--ok-dark)' : 'var(--bad-dark)',
              fontSize: 12.5,
              fontWeight: 700,
              lineHeight: 1.4,
            }}
          >
            {feedback.text}
          </span>
        )}
      </section>

      <section style={sec}>
        <span style={label}>{t.t('ajustes.accountSection')}</span>
        <div
          style={{
            padding: '0px 8px 0px 14px',
            minHeight: 58,
            borderRadius: 20,
            background: 'var(--cell)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          {auth.user ? (
            <>
              <span style={rowBody}>
                <b style={{ fontSize: 14.5 }}>{t.t('cuenta.signedIn')}</b>
                <span style={sub}>
                  {t.t('cuenta.signedInSub', { email: auth.user.email ?? prefs.email })}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setLogoutOpen(true)}
                style={{
                  height: 40,
                  padding: '0px 14px',
                  borderRadius: 20,
                  border: 'none',
                  background: 'var(--bad-bg)',
                  font: '800 12.5px Manrope, sans-serif',
                  color: 'var(--bad-ink)',
                  flexShrink: 0,
                }}
              >
                {t.t('logout.confirm')}
              </button>
            </>
          ) : (
            <>
              <span style={rowBody}>
                <b style={{ fontSize: 14.5 }}>{t.t('ajustes.accountOfflineTitle')}</b>
                <span style={sub}>{t.t('ajustes.accountOfflineSub')}</span>
              </span>
              <button
                type="button"
                onClick={() => onNavigate('entrar')}
                style={{
                  height: 40,
                  padding: '0px 14px',
                  borderRadius: 20,
                  border: 'none',
                  background: 'var(--soft)',
                  font: '800 12.5px Manrope, sans-serif',
                  color: 'var(--ink)',
                  flexShrink: 0,
                }}
              >
                {t.t('ajustes.enterAccount')}
              </button>
            </>
          )}
        </div>
        <div style={{ borderRadius: 20, background: 'var(--cell)', overflow: 'hidden' }}>
          {actionRow(
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
            t.t('deleteAcc.title'),
            () => onNavigate('borrar-cuenta'),
            true,
          )}
        </div>
      </section>

      {logoutOpen && auth.user && (
        <LogoutSheet
          pendingChanges={pendingChanges}
          title={t.t('logout.title')}
          text={t.t('logout.text', { email: auth.user.email ?? prefs.email })}
          pendingText={t.t('logout.pending', { count: pendingChanges })}
          confirmLabel={t.t('logout.confirm')}
          cancelLabel={t.t('common.cancel')}
          onConfirm={() => {
            setLogoutOpen(false);
            void (async () => {
              await auth.signOut();
              await store.wipeLocalData();
              onNavigate('calendario');
            })();
          }}
          onClose={() => setLogoutOpen(false)}
        />
      )}
    </div>
  );
}
