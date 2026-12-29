import { useState } from 'react';
import type { Translator } from '@sun/i18n';
import { SolBanner, SolBtn, SolDialog, SolIcon } from '../components/Overlays';
import { slotPlace, slotText, type BusySlot, type OngoingClash } from './clashes';

const SHOWN = 3;

/**
 * What the person can do when a team and their own calendar clash: taking a personal guardia over a
 * team one, taking a team one over a personal one, or already having both.
 */
type WayOut = 'clash.wayTeam' | 'clash.wayPersonal' | 'clash.wayTeamMine';

function ClashList({
  t,
  slots,
  way,
}: {
  t: Translator;
  slots: readonly BusySlot[];
  way?: WayOut | undefined;
}) {
  const other = way === 'clash.wayTeam' ? 'team' : 'personal';
  const wayApplies = way && slots.some((s) => s.kind === other);
  return (
    <>
      {slots.slice(0, SHOWN).map((s) => (
        <span key={s.id} style={{ display: 'block' }}>
          {slotText(t, s)}
        </span>
      ))}
      {slots.length > SHOWN && (
        <span style={{ display: 'block' }}>
          {t.t('clash.more', { count: slots.length - SHOWN })}
        </span>
      )}
      {wayApplies && <span style={{ display: 'block', marginTop: 6 }}>{t.t(way)}</span>}
    </>
  );
}

/** First warning: it shows while choosing. Only the person sees it, never the team's admin. */
export function ClashBanner({
  t,
  slots,
  way,
  margin = '0px',
}: {
  t: Translator;
  slots: readonly BusySlot[];
  way?: WayOut;
  margin?: string;
}) {
  if (slots.length === 0) return null;
  return (
    <SolBanner kind="bad" icon="alert" margin={margin} title={t.t('clash.title')}>
      <ClashList t={t} slots={slots} way={way} />
    </SolBanner>
  );
}

/**
 * Shown instead of saving. With `onAccept` (a guardia at another institution) the person may go on,
 * after this warning and a second one; without it there is no way to save.
 */
export function ClashDialog({
  t,
  slots,
  way,
  onAccept,
  onClose,
}: {
  t: Translator;
  slots: readonly BusySlot[];
  way?: WayOut;
  onAccept?: (() => void) | undefined;
  onClose: () => void;
}) {
  const [warned, setWarned] = useState(false);
  const back = (
    <SolBtn kind={warned ? 'ghost' : 'ink'} h={54} onClick={onClose}>
      {t.t('clash.back')}
    </SolBtn>
  );
  if (warned && onAccept) {
    // The buttons change places: a double tap on "go on" lands on "go back".
    return (
      <SolDialog
        key="second"
        icon="alert"
        kind="bad"
        onClose={onClose}
        title={t.t('clash.secondTitle')}
        text={
          <>
            {t.t('clash.secondBody')}
            <ClashList t={t} slots={slots} />
          </>
        }
        actions={
          <>
            <SolBtn kind="bad" h={54} onClick={onAccept}>
              {t.t('clash.accept')}
            </SolBtn>
            {back}
          </>
        }
      />
    );
  }
  return (
    <SolDialog
      key="first"
      icon="alert"
      kind="bad"
      onClose={onClose}
      title={t.t('clash.confirmTitle')}
      text={<ClashList t={t} slots={slots} way={way} />}
      actions={
        <>
          {back}
          {onAccept && (
            <SolBtn kind="ghost" h={54} onClick={() => setWarned(true)}>
              {t.t('clash.goOn')}
            </SolBtn>
          )}
        </>
      }
    />
  );
}

/** Stays above the calendar until the day passes or the clash is solved. It cannot be closed. */
export function ClashPinned({
  t,
  clashes,
  onOpen,
}: {
  t: Translator;
  clashes: readonly OngoingClash[];
  onOpen: (clash: OngoingClash) => void;
}) {
  const [index, setIndex] = useState(0);
  const at = index % Math.max(1, clashes.length);
  const clash = clashes[at];
  if (!clash) return null;
  const [a, b] = clash.slots;
  return (
    <section className="sol-clash-pin" aria-label={t.t('clash.pinTitle')}>
      <button type="button" className="sol-clash-pin-open" onClick={() => onOpen(clash)}>
        <SolIcon name="alert" size={18} sw={2.4} />
        <span>
          <strong>{t.t('clash.pinPlaces', { a: slotPlace(t, a), b: slotPlace(t, b) })}</strong>
          <span>
            {t.t('clash.pinWhen', {
              date: t.date(clash.date).replace(/[.,]/g, ''),
              start: clash.start,
              end: clash.end,
            })}
          </span>
        </span>
      </button>
      {clashes.length > 1 && (
        <button
          type="button"
          className="sol-clash-pin-next"
          aria-label={t.t('clash.pinNext', { at: at + 1, count: clashes.length })}
          onClick={() => setIndex(at + 1)}
        >
          {at + 1}/{clashes.length}
          <SolIcon name="fwd" size={14} sw={2.4} />
        </button>
      )}
    </section>
  );
}
