import type { Translator } from '@sun/i18n';
import { SolBanner, SolBtn, SolDialog } from '../components/Overlays';
import { slotText, type BusySlot } from './clashes';

const SHOWN = 3;

function ClashList({ t, slots }: { t: Translator; slots: readonly BusySlot[] }) {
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
    </>
  );
}

/** First warning: it shows while choosing. Only the person sees it, never the team's admin. */
export function ClashBanner({
  t,
  slots,
  margin = '0px',
}: {
  t: Translator;
  slots: readonly BusySlot[];
  margin?: string;
}) {
  if (slots.length === 0) return null;
  return (
    <SolBanner kind="bad" icon="alert" margin={margin} title={t.t('clash.title')}>
      <ClashList t={t} slots={slots} />
    </SolBanner>
  );
}

/** Second warning: asks once more before saving. It informs and never blocks. */
export function ClashDialog({
  t,
  slots,
  onConfirm,
  onClose,
}: {
  t: Translator;
  slots: readonly BusySlot[];
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <SolDialog
      icon="alert"
      kind="bad"
      onClose={onClose}
      title={t.t('clash.confirmTitle')}
      text={<ClashList t={t} slots={slots} />}
      actions={
        <>
          <SolBtn kind="bad" h={54} onClick={onConfirm}>
            {t.t('clash.confirm')}
          </SolBtn>
          <SolBtn kind="ghost" h={54} onClick={onClose}>
            {t.t('clash.back')}
          </SolBtn>
        </>
      }
    />
  );
}
