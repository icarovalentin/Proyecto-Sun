import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Rich, SolIcon } from '../components/Overlays';
import { useSun } from '../data/SunContext';
import { unseenGuardiaConflict } from '../ui/conflictNotice';
import { shortName } from '../ui/names';
import {
  cobroConflicts,
  markCobroConflictSeen,
  unseenCobroConflict,
  type CobroConflict,
} from './cobroConflict';

const NOTICE_MS = 10_000;

const toastStyle: CSSProperties = {
  position: 'fixed',
  left: 14,
  right: 14,
  bottom: 'calc(116px + env(safe-area-inset-bottom, 0px))',
  maxWidth: 480,
  marginInline: 'auto',
  minHeight: 52,
  padding: '8px 8px 8px 16px',
  borderRadius: 20,
  background: 'var(--ink)',
  color: 'var(--bg)',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  boxSizing: 'border-box',
  boxShadow: '0 10px 30px rgba(29, 27, 44, 0.25)',
  zIndex: 40,
};

const buttonStyle: CSSProperties = {
  height: 34,
  padding: '0px 14px',
  borderRadius: 17,
  border: 'none',
  background: 'var(--sol)',
  color: '#1D1B2C',
  font: '800 13px Manrope, sans-serif',
  flexShrink: 0,
};

/**
 * F3-4 (approved drawing of 24/12): a sync set aside a payment of this device because the other
 * device marked the same batch later. Shown once per account; "Ver" opens the Papelera.
 */
export function CobroConflictToast({
  owner,
  waitForGuardiaNotice = false,
  onView,
}: {
  /** Same key as the guardia notice: database and account. */
  owner: string;
  /** On the calendar the guardia notice takes this spot; this one waits until it has been seen. */
  waitForGuardiaNotice?: boolean;
  onView: (conflict: CobroConflict) => void;
}) {
  const { state } = useSun();
  const { t, institutions, cobros, conflicts } = state;
  const all = useMemo(() => cobroConflicts(conflicts, cobros), [conflicts, cobros]);
  const [notice, setNotice] = useState<CobroConflict | null>(null);

  const blocked = waitForGuardiaNotice && unseenGuardiaConflict(conflicts, owner) !== null;

  useEffect(() => {
    if (blocked) return;
    const next = unseenCobroConflict(all, owner);
    if (!next) return;
    setNotice((current) => (current?.seq === next.seq ? current : next));
  }, [all, owner, blocked]);

  useEffect(() => {
    if (!notice) return;
    markCobroConflictSeen(owner, notice.seq);
    const id = setTimeout(
      () => setNotice((current) => (current === notice ? null : current)),
      NOTICE_MS,
    );
    return () => clearTimeout(id);
  }, [notice, owner]);

  // Gone once the person resolved it elsewhere.
  if (!notice || !all.some((c) => c.seq === notice.seq)) return null;

  const inst = institutions.find((i) => i.id === notice.lost.institutionId);
  return (
    <div role="status" aria-live="polite" style={toastStyle}>
      <SolIcon name="refresh" size={18} sw={2.4} color="#7FD8B4" style={{ flexShrink: 0 }} />
      <span style={{ flex: '1 1 0%', fontSize: 13, fontWeight: 700, lineHeight: 1.35 }}>
        <Rich
          text={t.t('cobroConflict.toastRich', {
            inst: shortName(inst?.name ?? notice.lost.institutionId),
            month: t.date(`${notice.lost.period}-01`, { month: 'long' }),
          })}
        />
      </span>
      <button
        type="button"
        style={buttonStyle}
        onClick={() => {
          setNotice(null);
          onView(notice);
        }}
      >
        {t.t('cobroConflict.view')}
      </button>
    </div>
  );
}
