import { Capacitor } from '@capacitor/core';
import { useState } from 'react';
import { clearGuestDataAfterConfirmation } from '../data/guestMigration';
import { useSun } from '../data/SunContext';
import { useManagedOverlayFocus } from './Overlays';

const buttonStyle = {
  minHeight: 48,
  padding: '10px 20px',
  borderRadius: 24,
  font: '700 14px Manrope, sans-serif',
  cursor: 'pointer',
} as const;

function downloadBackup(json: string) {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `sun-backup-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function GuestMigrationScreen({
  backup,
  loadError = false,
  onRetry,
  onCreateAccount,
  onSignIn,
  onDone,
}: {
  backup: string | null;
  loadError?: boolean;
  onRetry?: () => void;
  onCreateAccount: () => void;
  onSignIn: () => void;
  onDone: () => void;
}) {
  const { state, store, auth } = useSun();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(false);
  const [exportReady, setExportReady] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const t = state.t;
  const nativePlatform = Capacitor.isNativePlatform();
  const { overlayRef, onKeyDown } = useManagedOverlayFocus<HTMLDivElement>(true, 'container');

  const exportJson = async () => {
    if (busy || nativePlatform) return;
    setBusy(true);
    setFailure(false);
    setAnnouncement('');
    try {
      const json = backup ?? (await store.exportBackupJson());
      downloadBackup(json);
      setExportReady(json);
      setAnnouncement(t.t('onb.guestMigrateExportReadyStatus'));
    } catch {
      setFailure(true);
    } finally {
      setBusy(false);
    }
  };

  const confirmExport = async () => {
    if (!exportReady || busy || nativePlatform) return;
    setBusy(true);
    setFailure(false);
    setAnnouncement(t.t('onb.guestMigrateErasingStatus'));
    try {
      await clearGuestDataAfterConfirmation(store);
      setExportReady(null);
      setAnnouncement(t.t('onb.guestMigrateExportSuccessStatus'));
      // Yield to event loop to allow screen readers to announce success before dialog closes
      await Promise.resolve();
      onDone();
    } catch {
      setFailure(true);
    } finally {
      setBusy(false);
    }
  };

  const cancelExport = () => {
    if (busy) return;
    setExportReady(null);
    setFailure(false);
    setAnnouncement(t.t('onb.guestMigrateExportBackStatus'));
  };

  const migrate = async () => {
    if (!backup || busy) return;
    setBusy(true);
    setFailure(false);
    setAnnouncement(t.t('onb.guestMigrateStartedStatus'));
    try {
      await store.importBackupJson(backup);
      await clearGuestDataAfterConfirmation(store);
      setAnnouncement(t.t('onb.guestMigrateSuccessStatus'));
      // Yield to event loop to allow screen readers to announce success before dialog closes
      await Promise.resolve();
      onDone();
    } catch {
      setFailure(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      ref={overlayRef}
      onKeyDown={onKeyDown}
      tabIndex={-1}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100,
        background: 'var(--bg)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        overflowY: 'auto',
        padding: '24px 24px calc(24px + env(safe-area-inset-bottom, 0px))',
        boxSizing: 'border-box',
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="guest-migrate-title"
      aria-describedby="guest-migrate-description"
    >
      <div style={{ maxWidth: 420, width: '100%', textAlign: 'center' }}>
        <h1
          id="guest-migrate-title"
          style={{
            margin: '0 0 12px',
            fontSize: 22,
            fontWeight: 800,
            fontFamily: 'Bricolage Grotesque, sans-serif',
            letterSpacing: -0.5,
          }}
        >
          {t.t(exportReady ? 'onb.guestMigrateExportConfirmTitle' : 'onb.guestMigrateTitle')}
        </h1>
        <p
          id="guest-migrate-description"
          style={{
            margin: '0 0 24px',
            fontSize: 14.5,
            fontWeight: 600,
            color: 'var(--ink-2)',
            lineHeight: 1.5,
          }}
        >
          {t.t(
            nativePlatform
              ? 'onb.guestMigrateNativeSub'
              : exportReady
                ? 'onb.guestMigrateExportConfirmSub'
                : 'onb.guestMigrateSub',
          )}
        </p>
        <p
          className={failure || loadError ? undefined : 'sol-visually-hidden'}
          role={failure || loadError ? 'alert' : 'status'}
          aria-live={failure || loadError ? 'assertive' : 'polite'}
          style={
            failure || loadError
              ? {
                  padding: '10px 14px',
                  borderRadius: 14,
                  background: 'var(--bad-bg)',
                  color: 'var(--bad-ink)',
                  fontWeight: 700,
                }
              : undefined
          }
        >
          {failure || loadError ? t.t('onb.guestMigrateError') : announcement}
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {loadError && !backup ? (
            <button
              type="button"
              onClick={onRetry}
              style={{
                ...buttonStyle,
                border: 'none',
                background: 'var(--ink)',
                color: 'var(--bg)',
              }}
            >
              {t.t('onb.guestMigrateRetry')}
            </button>
          ) : exportReady ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void confirmExport()}
                style={{
                  ...buttonStyle,
                  border: 'none',
                  background: 'var(--ink)',
                  color: 'var(--bg)',
                }}
              >
                {t.t('onb.guestMigrateExportConfirm')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={cancelExport}
                style={{
                  ...buttonStyle,
                  border: '1.5px solid var(--line)',
                  background: 'transparent',
                  color: 'var(--ink)',
                }}
              >
                {t.t('onb.guestMigrateExportBack')}
              </button>
            </>
          ) : (
            <>
              {auth.user ? (
                <button
                  type="button"
                  disabled={busy || !backup}
                  onClick={() => void migrate()}
                  style={{
                    ...buttonStyle,
                    border: 'none',
                    background: 'var(--ink)',
                    color: 'var(--bg)',
                  }}
                >
                  {t.t('onb.guestMigrateNow')}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onCreateAccount}
                    style={{
                      ...buttonStyle,
                      border: 'none',
                      background: 'var(--ink)',
                      color: 'var(--bg)',
                    }}
                  >
                    {t.t('onb.guestMigratePrimary')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onSignIn}
                    style={{
                      ...buttonStyle,
                      border: '1.5px solid var(--line)',
                      background: 'transparent',
                      color: 'var(--ink)',
                    }}
                  >
                    {t.t('onb.guestMigrateSignIn')}
                  </button>
                </>
              )}
              {!nativePlatform && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void exportJson()}
                  style={{
                    ...buttonStyle,
                    border: '1.5px solid var(--line)',
                    background: 'transparent',
                    color: 'var(--ink)',
                  }}
                >
                  {t.t('onb.guestMigrateExport')}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
