import { useState } from 'react';
import { clearGuestDataAfterConfirmation } from '../data/guestMigration';
import { useSun } from '../data/SunContext';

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
  const t = state.t;

  const exportJson = async () => {
    if (busy) return;
    setBusy(true);
    setFailure(false);
    try {
      const json = backup ?? (await store.exportBackupJson());
      downloadBackup(json);
      setExportReady(json);
    } catch {
      setFailure(true);
    } finally {
      setBusy(false);
    }
  };

  const confirmExport = async () => {
    if (!exportReady || busy) return;
    setBusy(true);
    setFailure(false);
    try {
      await clearGuestDataAfterConfirmation(store);
      setExportReady(null);
      onDone();
    } catch {
      setFailure(true);
    } finally {
      setBusy(false);
    }
  };

  const migrate = async () => {
    if (!backup || busy) return;
    setBusy(true);
    setFailure(false);
    try {
      await store.importBackupJson(backup);
      await clearGuestDataAfterConfirmation(store);
      onDone();
    } catch {
      setFailure(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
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
          style={{
            margin: '0 0 24px',
            fontSize: 14.5,
            fontWeight: 600,
            color: 'var(--ink-2)',
            lineHeight: 1.5,
          }}
        >
          {t.t(exportReady ? 'onb.guestMigrateExportConfirmSub' : 'onb.guestMigrateSub')}
        </p>
        {(failure || loadError) && (
          <p role="alert" style={{ color: 'var(--danger, #b42318)', fontWeight: 700 }}>
            {t.t('onb.guestMigrateError')}
          </p>
        )}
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
                onClick={() => setExportReady(null)}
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
            </>
          )}
        </div>
      </div>
    </div>
  );
}
