import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { SolBtn, SolIcon, SolLink, SolNote, SolSheet } from './Overlays';
import { DISPLAY, eyebrow } from '../ui/sol';
import { readLegacyBackups, type LegacyBackup } from '../data/legacyRecovery';
import { useSun } from '../data/SunContext';
import { useDirtyForm } from '../pwa/swUpdate';

/** Refs 57 (`57-datos-anteriores.html`) and 57b (`57b-datos-anteriores-revisar.html`). */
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
    void readLegacyBackups().then(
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

  const sourceName = (item: LegacyBackup) =>
    t.t(item.source === 'indexeddb' ? 'legacy.web' : 'legacy.android');

  return (
    <SolSheet manageFocus gap={12} onClose={busy ? undefined : onClose} label={t.t('legacy.title')}>
      <h2
        style={{
          margin: 0,
          fontFamily: DISPLAY,
          fontSize: 28,
          fontWeight: 800,
          letterSpacing: -0.8,
          lineHeight: 1.1,
        }}
      >
        {t.t('legacy.title')}
      </h2>
      <p style={textStyle}>{t.t('legacy.explanation')}</p>
      {!selectedBackup && (
        <SolNote icon="user" margin="0px">
          {auth.user
            ? t.t('legacy.account', { email: auth.user.email ?? auth.user.id })
            : t.t('legacy.guest')}
        </SolNote>
      )}
      {!selectedBackup && backups && backups.length > 0 && (
        <div style={cardStyle}>
          {backups.map((item, index) => (
            <div
              key={item.source}
              style={{
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                borderBottom: index === backups.length - 1 ? 'none' : '1px solid var(--line-soft)',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span aria-hidden="true" style={tileStyle}>
                  <SolIcon name={item.source === 'indexeddb' ? 'cloud' : 'phone'} sw={2} />
                </span>
                <strong style={{ fontSize: 14.5, fontWeight: 800 }}>{sourceName(item)}</strong>
              </span>
              <span style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setSelected({ backup: item, identity })}
                  style={{
                    ...smallBtn,
                    border: 'none',
                    background: 'var(--ink)',
                    color: 'var(--bg)',
                  }}
                >
                  <SolIcon name="eye" size={16} />
                  {t.t('legacy.choose')}
                </button>
                <button
                  type="button"
                  aria-label={t.t('legacy.download')}
                  onClick={() => download(item)}
                  style={{
                    ...smallBtn,
                    border: '1.5px solid var(--line)',
                    background: 'transparent',
                    color: 'var(--ink)',
                  }}
                >
                  <SolIcon name="download" size={16} />
                  {t.t('legacy.downloadShort')}
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
      {backups?.length === 0 && <p style={textStyle}>{t.t('legacy.empty')}</p>}
      {selectedBackup && (
        <>
          <div
            style={{ ...cardStyle, padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}
          >
            <span style={eyebrow}>{sourceName(selectedBackup).toLocaleUpperCase()}</span>
            {preview && (
              <>
                <span style={{ fontSize: 15, fontWeight: 800, overflowWrap: 'anywhere' }}>
                  {[
                    preview.profile?.displayName ?? '—',
                    preview.institutions
                      .map((item) => item.name)
                      .filter(Boolean)
                      .join(', '),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>
                  {t.t('legacy.counts', {
                    insts: preview.institutions.length,
                    guardias: preview.guardias.length,
                    cobros: preview.cobros.length,
                  })}
                </span>
              </>
            )}
          </div>
          <SolNote icon="info" margin="0px">
            {t.t('legacy.confirm')}
          </SolNote>
          <SolBtn kind="ink" icon="check" h={56} onClick={() => void restore()} disabled={busy}>
            {t.t('legacy.restore')}
          </SolBtn>
          {!busy && (backups?.length ?? 0) > 1 && (
            <SolLink onClick={() => setSelected(null)}>{t.t('legacy.other')}</SolLink>
          )}
        </>
      )}
      {(failure || backups?.some((item) => item.nativeUnavailable)) && (
        <p role="alert" style={{ ...textStyle, color: 'var(--bad-ink)', fontWeight: 700 }}>
          {t.t('legacy.error')}
        </p>
      )}
      {!busy && <SolLink onClick={onClose}>{t.t('legacy.later')}</SolLink>}
    </SolSheet>
  );
}

const textStyle: CSSProperties = {
  margin: 0,
  fontSize: 13.5,
  fontWeight: 600,
  lineHeight: 1.5,
  color: 'var(--ink-2)',
};

const cardStyle: CSSProperties = {
  borderRadius: 22,
  background: 'var(--cell)',
  overflow: 'hidden',
};

const tileStyle: CSSProperties = {
  width: 40,
  height: 40,
  borderRadius: 14,
  background: 'var(--soft)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
};

const smallBtn: CSSProperties = {
  flex: 1,
  minHeight: 44,
  padding: '6px 10px',
  borderRadius: 16,
  font: '800 13px Manrope, sans-serif',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 6,
};
