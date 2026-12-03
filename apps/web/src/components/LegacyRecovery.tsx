import { useEffect, useState } from 'react';
import { SolBtn, SolSheet } from './Overlays';
import { readLegacyBackups, type LegacyBackup } from '../data/legacyRecovery';
import { useSun } from '../data/SunContext';
import { useDirtyForm } from '../pwa/swUpdate';

export function LegacyRecovery({
  onClose,
  showEmpty = false,
}: {
  onClose: () => void;
  showEmpty?: boolean;
}) {
  const { state, store, auth } = useSun();
  const [backups, setBackups] = useState<LegacyBackup[] | null>(null);
  const [selected, setSelected] = useState<{ backup: LegacyBackup; identity: string } | null>(null);
  const [failure, setFailure] = useState(false);
  const [busy, setBusy] = useState(false);
  const t = state.t;
  const identity = auth.user?.id ?? 'guest';
  useDirtyForm(busy || selected?.identity === identity);

  useEffect(() => {
    let active = true;
    setSelected(null);
    setBackups(null);
    setFailure(false);
    if (auth.loading || !state.ready)
      return () => {
        active = false;
      };
    void readLegacyBackups(undefined, identity !== 'guest').then(
      (result) => {
        if (active) setBackups(result);
      },
      () => {
        if (active) setFailure(true);
      },
    );
    return () => {
      active = false;
    };
  }, [identity, auth.loading, state.ready]);

  const download = (item: LegacyBackup) => {
    const url = URL.createObjectURL(new Blob([item.json], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `sun-anterior-${item.source}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const restore = async () => {
    if (!selected || selected.identity !== identity) return;
    setBusy(true);
    setFailure(false);
    try {
      await store.importBackupJson(selected.backup.json);
      onClose();
    } catch {
      setFailure(true);
    } finally {
      setBusy(false);
    }
  };

  if (auth.loading || !state.ready || (backups === null && !failure)) return null;
  if (!failure && backups?.length === 0 && !showEmpty) return null;
  const selectedBackup = selected?.identity === identity ? selected.backup : null;
  const preview = selectedBackup
    ? (JSON.parse(selectedBackup.json) as {
        profile: { displayName?: string | null } | null;
        institutions: { name?: string }[];
        guardias: unknown[];
        cobros: unknown[];
      })
    : null;

  return (
    <SolSheet manageFocus onClose={busy ? undefined : onClose} label={t.t('legacy.title')}>
      <h2>{t.t('legacy.title')}</h2>
      <p>{t.t('legacy.explanation')}</p>
      <p>
        {auth.user
          ? t.t('legacy.account', { email: auth.user.email ?? auth.user.id })
          : t.t('legacy.guest')}
      </p>
      {backups?.map((item) => (
        <div key={item.source} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <strong>
            {t.t(
              item.source === 'indexeddb'
                ? 'legacy.web'
                : item.source === 'sqlite'
                  ? 'legacy.android'
                  : item.source === 'guest'
                    ? 'legacy.guestSource'
                    : 'legacy.guestAndroid',
            )}
          </strong>
          <SolBtn kind="outline" onClick={() => setSelected({ backup: item, identity })}>
            {t.t('legacy.choose')}
          </SolBtn>
          <SolBtn kind="outline" onClick={() => download(item)}>
            {t.t('legacy.download')}
          </SolBtn>
        </div>
      ))}
      {backups?.length === 0 && <p>{t.t('legacy.empty')}</p>}
      {selectedBackup && (
        <>
          <strong>
            {t.t(
              selectedBackup.source === 'indexeddb'
                ? 'legacy.web'
                : selectedBackup.source === 'sqlite'
                  ? 'legacy.android'
                  : selectedBackup.source === 'guest'
                    ? 'legacy.guestSource'
                    : 'legacy.guestAndroid',
            )}
          </strong>
          {preview && (
            <p>
              {preview.profile?.displayName ?? '—'} ·{' '}
              {preview.institutions
                .map((item) => item.name)
                .filter(Boolean)
                .join(', ')}
              <br />
              {t.t('legacy.counts', {
                insts: preview.institutions.length,
                guardias: preview.guardias.length,
                cobros: preview.cobros.length,
              })}
            </p>
          )}
          <p>{t.t('legacy.confirm')}</p>
          <SolBtn kind="ink" onClick={() => void restore()} disabled={busy}>
            {t.t('legacy.restore')}
          </SolBtn>
        </>
      )}
      {(failure || backups?.some((item) => item.nativeUnavailable)) && (
        <p role="alert">{t.t('legacy.error')}</p>
      )}
      <SolBtn kind="outline" onClick={onClose} disabled={busy}>
        {t.t('legacy.later')}
      </SolBtn>
    </SolSheet>
  );
}
