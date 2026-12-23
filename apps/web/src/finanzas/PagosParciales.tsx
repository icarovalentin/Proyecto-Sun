import type { Batch } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { DISPLAY, eyebrow, PATH, Svg } from '../ui/sol';
import { shortDayLower } from './finanzasModel';

/** V2-3 (approved drawing "Pagamentos parciais"): what came in, what is left, the payments. */

export type PartialChoice = 'partial' | 'close';

/** Bar and line "Cobrado ₲ X · Falta ₲ Y" in the lote card, replacing the day/night split. */
export function PartialProgress({ t, batch }: { t: Translator; batch: Batch }) {
  const left = Math.max(0, batch.total - batch.paidSoFar);
  const pct = batch.total > 0 ? Math.min(100, (batch.paidSoFar / batch.total) * 100) : 0;
  return (
    <>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={batch.total}
        aria-valuenow={batch.paidSoFar}
        aria-label={t.t('lote.partialBadge')}
        style={{
          display: 'flex',
          height: 10,
          borderRadius: 5,
          overflow: 'hidden',
          marginTop: 2,
          background: 'var(--soft)',
        }}
      >
        <span style={{ width: `${pct}%`, background: 'var(--ok)' }} />
      </div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: 12.5,
          fontWeight: 800,
        }}
      >
        <span style={{ color: 'var(--ok-ink)' }}>
          {t.t('lote.partialPaid', { amount: t.money(batch.paidSoFar) })}
        </span>
        <span style={{ color: 'var(--amb-ink)' }}>
          {t.t('lote.partialLeft', { amount: t.money(left) })}
        </span>
      </div>
    </>
  );
}

/** "PAGOS RECIBIDOS" with each payment and, while open, "Registrar otro pago". */
export function PaymentsList({
  t,
  batch,
  inset = 16,
  onAdd,
}: {
  t: Translator;
  batch: Batch;
  inset?: number;
  /** Shown while the lote is still open. */
  onAdd?: () => void;
}) {
  if (!batch.pagos.length) return null;
  const open = batch.status !== 'cobrado';
  return (
    <>
      <h2 style={{ margin: `16px ${inset + 4}px 8px`, ...eyebrow }}>
        {t.t('lote.paymentsHeading')}
      </h2>
      <div
        style={{
          margin: `0px ${inset}px`,
          borderRadius: 22,
          background: 'var(--cell)',
          overflow: 'hidden',
        }}
      >
        {batch.pagos.map((p, idx) => (
          <div
            key={p.id}
            style={{
              minHeight: 54,
              padding: '0px 14px',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              borderBottom:
                idx < batch.pagos.length - 1 || (open && onAdd)
                  ? '1px solid var(--line-soft)'
                  : 'none',
            }}
          >
            <span style={{ width: 52, fontSize: 12.5, fontWeight: 800, flexShrink: 0 }}>
              {shortDayLower(p.paidOn, t.locale)}
            </span>
            <span
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: 13,
                fontWeight: 600,
                color: 'var(--ink-2)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {p.note || t.t('lote.paymentRow', { n: idx + 1 })}
            </span>
            <b style={{ fontFamily: DISPLAY, fontSize: 14.5 }}>{t.money(p.amount)}</b>
          </div>
        ))}
        {open && onAdd && (
          <button
            type="button"
            onClick={onAdd}
            style={{
              width: '100%',
              height: 54,
              border: 'none',
              background: 'transparent',
              color: 'var(--ink)',
              font: '800 14px Manrope, sans-serif',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              cursor: 'pointer',
            }}
          >
            <Svg size={16} sw={2.6}>
              {PATH.plus}
            </Svg>
            {t.t('lote.addPayment')}
          </button>
        )}
      </div>
      {open && (
        <section
          style={{
            margin: `12px ${inset}px 0px`,
            padding: '12px 14px',
            borderRadius: 18,
            background: 'var(--soft)',
            fontSize: 12.5,
            fontWeight: 600,
            lineHeight: 1.45,
            color: 'var(--ink-2)',
          }}
        >
          {t.t('lote.partialNote')}
        </section>
      )}
    </>
  );
}

/** In the cobro sheet, when the amount is less than what is left: partial, or close short. */
export function PartialChoiceField({
  t,
  left,
  amount,
  value,
  onChange,
}: {
  t: Translator;
  /** What is left on the lote before this payment. */
  left: number;
  amount: number;
  value: PartialChoice;
  onChange: (choice: PartialChoice) => void;
}) {
  const option = (choice: PartialChoice, title: string, sub: string) => {
    const on = value === choice;
    return (
      <label
        style={{
          padding: '12px 14px',
          borderRadius: 18,
          background: 'var(--cell)',
          border: on ? '2px solid var(--ink)' : '1.5px solid var(--line)',
          display: 'flex',
          gap: 10,
          alignItems: 'flex-start',
          cursor: 'pointer',
        }}
      >
        <input
          type="radio"
          name="cobro-partial"
          checked={on}
          onChange={() => onChange(choice)}
          style={{ width: 20, height: 20, margin: '1px 0px 0px', accentColor: 'var(--ink)' }}
        />
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <b style={{ fontSize: 14 }}>{title}</b>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>{sub}</span>
        </span>
      </label>
    );
  };
  return (
    <fieldset
      style={{
        border: 'none',
        margin: 0,
        padding: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <legend
        style={{
          padding: 0,
          marginBottom: 10,
          fontSize: 12.5,
          fontWeight: 600,
          color: 'var(--muted)',
        }}
      >
        {t.t('cobro.lessThanTotal', { total: t.money(left) })}
      </legend>
      {option(
        'partial',
        t.t('cobro.partialOption'),
        t.t('cobro.partialOptionSub', { left: t.money(Math.max(0, left - amount)) }),
      )}
      {option('close', t.t('cobro.closeOption'), t.t('cobro.closeOptionSub'))}
    </fieldset>
  );
}
