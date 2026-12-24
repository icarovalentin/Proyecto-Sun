import { useState, type CSSProperties, type ReactNode } from 'react';
import { COUNTRIES, type Cobro } from '@sun/core';
import { DISPLAY, SolBanner } from '../components/Overlays';
import { capitalize } from '../calendar/calendarModel';
import { useSun } from '../data/SunContext';
import { shortName } from '../ui/names';
import { eyebrow } from '../ui/sol';
import type { CobroConflict } from './cobroConflict';

type CobroField = 'paidOn' | 'amount' | 'note';

/** What differs between the payment that stayed and the one set aside. */
export function cobroChanges(kept: Cobro, lost: Cobro): CobroField[] {
  const fields: CobroField[] = [];
  if (kept.paidOn !== lost.paidOn) fields.push('paidOn');
  if (kept.amountReceived !== lost.amountReceived) fields.push('amount');
  if (kept.note.trim() !== lost.note.trim()) fields.push('note');
  return fields;
}

const versionBox: CSSProperties = {
  borderRadius: 16,
  background: 'var(--bg)',
  padding: 12,
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
};

const SLOT = '\u2063';

const muted: CSSProperties = { fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' };

/**
 * F3-4 (approved drawing of 24/12): the same batch was marked as paid on two devices offline. Both
 * payments side by side, the differences in amber; "Usar este cobro" swaps them, "Descartar"
 * drops the card. A batch keeps exactly one payment either way.
 */
export function CobroConflictCard({ conflict }: { conflict: CobroConflict }) {
  const { store, state } = useSun();
  const { t, institutions, batches } = state;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const timeZone = COUNTRIES[t.country].timeZone;
  const changed = cobroChanges(conflict.kept, conflict.lost);
  const inst = institutions.find((i) => i.id === conflict.lost.institutionId);
  const batch = batches.find(
    (b) => b.institutionId === conflict.lost.institutionId && b.period === conflict.lost.period,
  );
  const title = `${shortName(inst?.name ?? conflict.lost.institutionId)} · ${capitalize(
    t.date(`${conflict.lost.period}-01`, { month: 'long' }),
  )}`;

  const mark = (text: string, isChanged: boolean): ReactNode =>
    isChanged ? (
      <span
        data-changed="true"
        style={{
          padding: '0px 4px',
          borderRadius: 6,
          background: 'var(--amb-bg)',
          color: 'var(--amb-ink)',
          fontWeight: 800,
        }}
      >
        {text}
      </span>
    ) : (
      text
    );

  const paidLine = (cobro: Cobro): ReactNode => {
    const date = t.date(cobro.paidOn, { day: 'numeric', month: 'short' }).replace(/[.,]/g, '');
    const amount = cobro.amountReceived ?? batch?.total ?? null;
    // The words come from the catalog; only the date and the amount get the amber mark.
    const [beforeDate, afterDate = ''] = t.t('cobroConflict.paidOn', { date: SLOT }).split(SLOT);
    const received =
      amount === null
        ? t.t('cobroConflict.receivedTotal')
        : t.t('cobroConflict.received', { amount: SLOT });
    const [beforeAmount, afterAmount = ''] = received.split(SLOT);
    return (
      <span style={muted}>
        {beforeDate}
        {mark(date, changed.includes('paidOn'))}
        {afterDate} · {beforeAmount}
        {amount !== null && mark(t.money(amount), changed.includes('amount'))}
        {afterAmount}
      </span>
    );
  };

  const sourceLine = (cobro: Cobro, source: string): ReactNode => {
    const when = new Date(cobro.updatedAt);
    const time = Number.isNaN(when.getTime())
      ? null
      : `${t.date(cobro.updatedAt.slice(0, 10), { day: 'numeric', month: 'short' }).replace(/[.,]/g, '')} ${new Intl.DateTimeFormat(t.locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(when)}`;
    const where =
      time === null
        ? t.t('trash.versionSourceNoTime', { source })
        : t.t('trash.versionSource', { source, time });
    const note = cobro.note.trim();
    return (
      <span style={muted}>
        {note && (
          <>
            {mark(t.t('cobroConflict.note', { note }), changed.includes('note'))}
            {' · '}
          </>
        )}
        {where}
      </span>
    );
  };

  const version = (heading: string, cobro: Cobro, source: string): ReactNode => (
    <div style={versionBox}>
      <span style={{ ...eyebrow, marginBottom: 2 }}>{heading}</span>
      <b style={{ ...DISPLAY, fontSize: 15 }}>{title}</b>
      {paidLine(cobro)}
      {sourceLine(cobro, source)}
    </div>
  );

  const act = async (keepLost: boolean) => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await store.resolveConflict(conflict.seq, keepLost);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const button: CSSProperties = {
    flex: 1,
    height: 42,
    borderRadius: 16,
    font: '800 13.5px Manrope, sans-serif',
  };

  return (
    <section aria-labelledby={`cobro-conflict-${conflict.seq}`} style={{ margin: '0px 16px' }}>
      <SolBanner kind="amb" icon="refresh" margin="14px 0px 0px" title={t.t('cobroConflict.title')}>
        <span id={`cobro-conflict-${conflict.seq}`}>{t.t('cobroConflict.body')}</span>
      </SolBanner>
      <div
        style={{
          marginTop: 10,
          borderRadius: 22,
          background: 'var(--cell)',
          padding: 14,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        {version(t.t('cobroConflict.keptHeading'), conflict.kept, t.t('sync.serverSource'))}
        {version(t.t('cobroConflict.lostHeading'), conflict.lost, t.t('sync.deviceSource'))}
        {changed.length > 0 && (
          <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>
            {t.t('cobroConflict.diffHint')}
          </span>
        )}
        {failed && (
          <span role="alert" style={{ fontSize: 13, color: 'var(--ink)' }}>
            {t.t('cobroConflict.failed')}
          </span>
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            disabled={busy}
            onClick={() => void act(true)}
            style={{ ...button, border: 'none', background: 'var(--ink)', color: 'var(--bg)' }}
          >
            {t.t('cobroConflict.use')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void act(false)}
            style={{
              ...button,
              border: '1.5px solid var(--line)',
              background: 'transparent',
              color: 'var(--ink)',
            }}
          >
            {t.t('cobroConflict.discard')}
          </button>
        </div>
      </div>
    </section>
  );
}
