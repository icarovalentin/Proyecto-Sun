import { COUNTRIES, formatNumber, parseMoney, type Cobro } from '@sun/core';
import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { useSun } from '../data/SunContext';
import { ValidationException } from '../data/store';
import {
  ComprobanteCard,
  ComprobantePicker,
  useCobroPhoto,
  type PickedPhoto,
} from '../finanzas/ComprobantePhoto';
import { batchBreakdown, shortDayLower } from '../finanzas/finanzasModel';
import {
  PartialChoiceField,
  PartialProgress,
  PaymentsList,
  type PartialChoice,
} from '../finanzas/PagosParciales';
import { PARTIAL_PAYMENTS_ENABLED } from '../features';
import { LoteDesktop, summarizeBatchRates, type BatchComparison } from '../finanzas/LoteDesktop';
import { useInforme } from '../pdf/useInforme';
import type { AppRoute } from '../routes';
import { monthName } from '../ui/names';
import { MiniSplit } from '../ui/parts';
import { pickerDateLabel, SolDateField } from '../ui/pickerFields';
import { circleBtn, DISPLAY, eyebrow, PATH, Svg } from '../ui/sol';
import { useDesktop } from '../ui/useDesktop';
import {
  DISPLAY as DISPLAY_STYLE,
  Rich,
  SolBtn,
  SolDialog,
  SolField,
  SolLink,
  SolNote,
  SolSheet,
  sheetDragLabels,
} from '../components/Overlays';
import { useDirtyForm } from '../pwa/swUpdate';

export interface LoteScreenProps {
  batchKey?: string | null;
  /** V2-3: defaults to the feature flag; tests turn it on. */
  partialPayments?: boolean;
  onNavigate: (
    route: AppRoute,
    opts?: { editId?: string; guardiaId?: string; batchKey?: string; returnTo?: AppRoute },
  ) => void;
}

function cleanShortDate(text: string): string {
  return text.replace(/\.$/, '').trim();
}

/**
 * Full-screen Solsticio Detalle del lote (ALote.dc.html).
 * Displays batch total, diurna/nocturna breakdown bar, locked banner (R12),
 * shift list, PDF/Share actions, and "Marcar cobrado" / "Desmarcar cobro".
 */
export function LoteScreen({
  batchKey,
  onNavigate,
  partialPayments = PARTIAL_PAYMENTS_ENABLED,
}: LoteScreenProps) {
  const { store, state } = useSun();
  const { t, today, country, institutions, batches } = state;
  const currency = COUNTRIES[country].currency;
  const desktop = useDesktop();

  const dateInput = useRef<HTMLInputElement>(null);
  const amountInput = useRef<HTMLInputElement>(null);
  const [shareToast, setShareToast] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [paySheet, setPaySheet] = useState<{
    date: string;
    amount: string;
    dateError: boolean;
    amountError: boolean;
    /** V2-3: message key when the payment cannot be saved (more than what is left, etc.). */
    amountMsg?: string;
    choice: PartialChoice;
    /** V2-3: one id per open sheet, so a retry after an unclear failure saves nothing twice. */
    requestId: string;
    photo: PickedPhoto | null;
  } | null>(null);
  const [confirmUnmark, setConfirmUnmark] = useState(false);
  /** A write in flight: a second tap waits for it instead of saving twice. */
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [unmarkFailed, setUnmarkFailed] = useState(false);
  const { status: pdfStatus, generate: generatePdf } = useInforme();

  useDirtyForm(paySheet !== null);

  const batch = useMemo(
    // A lote that is gone (its last guardia moved, say) must not open somebody else's.
    () => (batchKey ? batches.find((b) => b.key === batchKey) : batches[0]) ?? null,
    [batches, batchKey],
  );

  const inst = useMemo(
    () => (batch ? institutions.find((i) => i.id === batch.institutionId) : undefined),
    [batch, institutions],
  );
  const cobroPhoto = useCobroPhoto(batch?.cobro?.id ?? null);

  const header = (
    <header
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '16px 16px 0px',
      }}
    >
      <button
        type="button"
        aria-label={t.t('nav.back')}
        onClick={() => onNavigate('finanzas')}
        style={circleBtn}
      >
        <Svg size={20} sw={2.2}>
          {PATH.back}
        </Svg>
      </button>
      <h1 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 20, fontWeight: 800 }}>
        {t.t('lote.title')}
      </h1>
      {batch ? (
        <button
          type="button"
          aria-label={t.t('lote.share')}
          onClick={() => void handleShare()}
          style={circleBtn}
        >
          <Svg size={19} sw={2.1}>
            <path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
          </Svg>
        </button>
      ) : (
        <span style={{ width: 44 }} />
      )}
    </header>
  );

  if (!batch) {
    return (
      <div style={page}>
        {header}
        <section
          style={{
            margin: '14px 16px 0px',
            padding: 18,
            borderRadius: 28,
            background: 'var(--cell)',
            fontSize: 13,
            fontWeight: 600,
            color: 'var(--muted)',
          }}
        >
          {t.t('lote.notFound')}
        </section>
      </div>
    );
  }

  const instName = inst?.name ?? t.t('inst.deletedName');
  const instColor = inst?.color ?? '#0F9D8A';
  const monthLabel = monthName(t, batch.period, today);
  const isPaid = batch.status === 'cobrado';
  const isPartial = partialPayments && !isPaid && batch.paidSoFar > 0;
  const left = Math.max(0, batch.total - batch.paidSoFar);
  const breakdown = batchBreakdown(batch);

  const statusLabel = isPartial
    ? t.t('lote.partialBadge')
    : batch.status === 'cobrado'
      ? t.t('fin.statusCobrado')
      : batch.status === 'atrasado'
        ? t.t('fin.statusVencido')
        : t.t('fin.statusPendiente');

  const whenSubtitle = (() => {
    if (isPaid && batch.cobro) {
      const date = cleanShortDate(t.date(batch.cobro.paidOn, { day: 'numeric', month: 'short' }));
      return batch.cobro.paidOn === today
        ? t.t('lote.paidToday', { date })
        : t.t('lote.paidTodayNote', { date });
    }
    const dueStr = cleanShortDate(t.date(batch.dueDate, { day: 'numeric', month: 'short' }));
    if (batch.status === 'atrasado') {
      return t.t('lote.overdueDays', { date: dueStr, days: batch.daysOverdue });
    }
    if (batch.daysUntilDue === 0) return t.t('lote.dueTodayNote');
    return t.t('lote.dueInDays', { date: dueStr, days: batch.daysUntilDue });
  })();

  const handleTogglePaid = () => {
    if (isPaid && batch.cobro) {
      setConfirmUnmark(true);
    } else {
      setPaySheet({
        date: today,
        amount: formatNumber(isPartial ? left : batch.total, currency),
        dateError: false,
        amountError: false,
        choice: 'partial',
        requestId: store.newPaymentRequestId(),
        photo: null,
      });
    }
  };

  const runSaving = async (work: () => Promise<void>) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await work();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleUnmark = () =>
    runSaving(async () => {
      setConfirmUnmark(false);
      if (!batch.cobro) return;
      try {
        await store.unmarkBatchPaid(batch.cobro);
      } catch {
        setUnmarkFailed(true);
        setTimeout(() => setUnmarkFailed(false), 4000);
      }
    });

  /** Message for a refused or failed save: the store's reason, or a plain "try again". */
  const saveErrorKey = (err: unknown) =>
    err instanceof ValidationException ? (err.errors[0] ?? 'cobro.saveFailed') : 'cobro.saveFailed';

  const handleMarkPaid = () =>
    runSaving(async () => {
      if (!paySheet) return;
      const amount = parseMoney(paySheet.amount, currency);
      const dateError = !/^\d{4}-\d{2}-\d{2}$/.test(paySheet.date);
      const amountError = amount === null || amount <= 0;
      if (dateError || amountError) {
        setPaySheet({ ...paySheet, dateError, amountError });
        (dateError ? dateInput : amountInput).current?.focus();
        return;
      }
      if (amount === null) return;
      try {
        let cobro: Cobro | null = null;
        if (
          partialPayments &&
          (batch.paidSoFar > 0 || (amount < left && paySheet.choice === 'partial'))
        ) {
          if (amount > left) {
            setPaySheet({ ...paySheet, amountMsg: 'error.cobro.amountOverRemaining' });
            amountInput.current?.focus();
            return;
          }
          ({ cobro } = await store.addBatchPayment(
            batch.institutionId,
            batch.period,
            { paidOn: paySheet.date, amount, requestId: paySheet.requestId },
            { close: amount < left && paySheet.choice === 'close' },
          ));
        } else {
          cobro = await store.markBatchPaid(batch.institutionId, batch.period, {
            paidOn: paySheet.date,
            amountReceived: amount === batch.total ? null : amount,
          });
        }
        if (cobro && paySheet.photo) {
          // The cobro is already saved; a photo that fails here can still be added from the card,
          // so say so instead of losing it without a word.
          try {
            await store.saveCobroPhoto(cobro.id, paySheet.photo);
          } catch {
            setPhotoFailed(true);
            setTimeout(() => setPhotoFailed(false), 5000);
          }
        }
      } catch (err) {
        // E.g. another device closed this batch meanwhile, or the write failed: say so in the
        // sheet, which stays open with what was typed, instead of failing silently.
        setPaySheet({ ...paySheet, amountMsg: saveErrorKey(err) });
        return;
      }
      setPaySheet(null);
    });

  const photoCard = (inset: number) =>
    batch.cobro ? (
      <ComprobanteCard
        t={t}
        cobroId={batch.cobro.id}
        inset={inset}
        paidLabel={cleanShortDate(t.date(batch.cobro.paidOn, { day: 'numeric', month: 'short' }))}
        viewerSubtitle={`${instName} · ${monthLabel} · ${t.t('lote.paidTodayNote', {
          date: cleanShortDate(t.date(batch.cobro.paidOn, { day: 'numeric', month: 'short' })),
        })}`}
      />
    ) : null;

  const handleShare = async () => {
    const lines = [
      `${instName} · ${monthLabel} — ${t.money(batch.total)} (${statusLabel})`,
      t.t('lote.shareCounts', { count: batch.count, hours: batch.hours }),
      ...batch.guardias.map(
        (g) =>
          `- ${shortDayLower(g.date, t.locale)} · ${t.t(`jornada.${g.jornada}`)} · ${t.money(g.amount)}`,
      ),
    ].join('\n');

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title: `${instName} · ${monthLabel}`, text: lines });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(lines);
        setShareToast(true);
        setTimeout(() => setShareToast(false), 2600);
      }
    } catch {
      // The person closed the share menu, or the browser refused: nothing was copied.
    }
  };

  const handlePdf = () => {
    void generatePdf(batch.institutionId, batch.period);
  };

  const shiftRowsEl = (
    <div
      style={{
        margin: desktop ? 0 : '0px 16px',
        borderRadius: 22,
        background: 'var(--cell)',
        overflow: 'hidden',
      }}
    >
      {batch.guardias.map((g, idx) => {
        const dayType =
          g.tipoDia === 'semana'
            ? t.t('fin.dayWorkday')
            : t.t(`tipoDia.${g.tipoDia}`).toLowerCase();
        return (
          <button
            key={g.id}
            type="button"
            onClick={() =>
              onNavigate('guardia', {
                guardiaId: g.id,
                returnTo: 'lote',
                batchKey: batch.key,
              })
            }
            style={{
              minHeight: 51,
              padding: '0px 14px 0px 12px',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              width: '100%',
              border: 'none',
              borderBottom:
                idx === batch.guardias.length - 1 ? 'none' : '1px solid var(--line-soft)',
              boxSizing: 'border-box',
              background: 'transparent',
              color: 'var(--ink)',
              font: 'inherit',
              textAlign: 'left',
            }}
          >
            <span style={{ width: 46, fontSize: 12.5, fontWeight: 800, flexShrink: 0 }}>
              {shortDayLower(g.date, t.locale)}
            </span>
            <MiniSplit
              width={22}
              height={26}
              radius={6}
              top={g.jornada === 'diurna' ? instColor : null}
              bottom={g.jornada === 'nocturna' ? instColor : null}
            />
            <span style={{ flex: 1, fontSize: 13, fontWeight: 600, color: 'var(--ink-2)' }}>
              {`${t.t(`jornada.${g.jornada}`)} · ${dayType}`}
            </span>
            <b style={{ fontFamily: DISPLAY, fontSize: 14.5 }}>{t.money(g.amount)}</b>
          </button>
        );
      })}
    </div>
  );

  const sheetAmount = paySheet ? parseMoney(paySheet.amount, currency) : null;
  /** V2-3: this payment leaves the lote open (partial), so nothing gets locked yet. */
  const sheetKeepsOpen =
    partialPayments &&
    paySheet !== null &&
    sheetAmount !== null &&
    sheetAmount > 0 &&
    sheetAmount < left &&
    paySheet.choice === 'partial';
  /**
   * V2-3: the receipt photo goes with the payment that closes the lote. With partial payments
   * on, an amount that is empty, invalid, partial or past what is left closes nothing, so the
   * picker stays hidden (approved drawing "Folha de pagamento").
   */
  const sheetCloses =
    paySheet !== null &&
    (!partialPayments ||
      (sheetAmount !== null &&
        sheetAmount > 0 &&
        !(sheetAmount < left && paySheet.choice === 'partial') &&
        !(batch.paidSoFar > 0 && sheetAmount > left)));

  const overlaysEl = (
    <>
      {pdfStatus.kind !== 'idle' && (
        <div role="status" aria-live="polite" className="sol-undo-toast">
          <span>
            {pdfStatus.kind === 'busy'
              ? t.t('pdf.generating')
              : pdfStatus.kind === 'done'
                ? t.t('pdf.ready', { name: pdfStatus.name })
                : pdfStatus.kind === 'update-required'
                  ? t.t('pdf.updateRequired')
                  : t.t('pdf.error')}
          </span>
        </div>
      )}

      {shareToast && (
        <div role="status" aria-live="polite" className="sol-undo-toast">
          <span>{t.t('lote.sharedToast')}</span>
        </div>
      )}

      {unmarkFailed && (
        <div role="alert" className="sol-undo-toast">
          <span>{t.t('cobro.unmarkFailed')}</span>
        </div>
      )}

      {photoFailed && (
        <div role="alert" className="sol-undo-toast">
          <span>{t.t('photo.saveFailed')}</span>
        </div>
      )}

      {paySheet && (
        <SolSheet
          draggableLabels={sheetDragLabels(t)}
          compactDrag
          gap={12}
          onClose={() => setPaySheet(null)}
          label={t.t('cobro.sheetTitle')}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 14, height: 14, borderRadius: '50%', background: instColor }} />
            <span style={{ fontSize: 15, fontWeight: 800 }}>
              {instName}{' '}
              <span style={{ fontWeight: 600, color: 'var(--muted)' }}>· {monthLabel}</span>
            </span>
          </div>
          <h2
            style={{
              margin: 0,
              ...DISPLAY_STYLE,
              fontSize: 28,
              fontWeight: 800,
              letterSpacing: -0.8,
              lineHeight: 1.1,
            }}
          >
            {t.t('cobro.sheetTitle')}
          </h2>
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <SolDateField
                label={t.t('cobro.date')}
                inputRef={dateInput}
                error={paySheet.dateError ? t.t('error.guardia.dateInvalid') : undefined}
                value={paySheet.date}
                display={pickerDateLabel(t, paySheet.date, today)}
                onChange={(v) => setPaySheet({ ...paySheet, date: v, dateError: false })}
              />
            </div>
            <div style={{ flex: 1.2, minWidth: 0 }}>
              <SolField
                label={t.t('cobro.amount')}
                inputRef={amountInput}
                prefix={currency.symbol}
                inputMode="numeric"
                value={paySheet.amount}
                onChange={(v) =>
                  setPaySheet({ ...paySheet, amount: v, amountError: false, amountMsg: undefined })
                }
                error={
                  paySheet.amountError
                    ? t.t('error.cobro.amountInvalid')
                    : paySheet.amountMsg
                      ? t.t(paySheet.amountMsg)
                      : undefined
                }
              />
            </div>
          </div>
          {sheetAmount !== null && sheetAmount > 0 && sheetAmount < left && partialPayments ? (
            <PartialChoiceField
              t={t}
              left={left}
              amount={sheetAmount}
              value={paySheet.choice}
              onChange={(choice) => setPaySheet({ ...paySheet, choice })}
            />
          ) : (
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
              {t.t('cobro.diffHint')}
            </span>
          )}
          {sheetCloses && (
            <ComprobantePicker
              t={t}
              value={paySheet.photo}
              onChange={(photo) => setPaySheet({ ...paySheet, photo })}
            />
          )}
          {!sheetKeepsOpen && (
            <SolNote icon="lock" margin="0px">
              <Rich text={t.t('cobro.lockNote', { count: batch.count })} />
            </SolNote>
          )}
          <SolBtn kind="ink" icon="check" disabled={saving} onClick={() => void handleMarkPaid()}>
            {sheetKeepsOpen ? t.t('cobro.savePayment') : t.t('cobro.confirm')}
          </SolBtn>
          <SolLink onClick={() => setPaySheet(null)}>{t.t('common.cancel')}</SolLink>
        </SolSheet>
      )}

      {confirmUnmark && batch.cobro && (
        <SolDialog
          icon="lock"
          kind="amb"
          onClose={() => setConfirmUnmark(false)}
          title={t.t('cobro.unmarkTitle')}
          text={
            <>
              <Rich
                text={t.t('cobro.unmarkText', {
                  inst: instName,
                  month: monthLabel.toLowerCase(),
                  count: batch.count,
                  date: t
                    .date(batch.cobro.paidOn, { day: 'numeric', month: 'short' })
                    .replace(/\./g, ''),
                })}
              />
              {cobroPhoto && <> {t.t('cobro.unmarkPhotoNote')}</>}
            </>
          }
          extra={
            batch.pagos.length ? (
              // V2-3 (approved drawing): the partial payments go with the cobro, so say which.
              <div
                style={{
                  background: 'var(--amb-bg)',
                  borderRadius: 18,
                  padding: '12px 14px',
                  fontSize: 13,
                  fontWeight: 600,
                  lineHeight: 1.45,
                  color: 'var(--ink)',
                }}
              >
                <Rich text={t.t('cobro.unmarkPagosNote', { count: batch.pagos.length })} />
                <ul style={{ margin: '8px 0 0', padding: 0, listStyle: 'none' }}>
                  {batch.pagos.map((p, idx) => (
                    <li
                      key={p.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        padding: '4px 0',
                        fontWeight: 700,
                        borderTop: idx ? '1px solid var(--line)' : 'none',
                      }}
                    >
                      <span>{shortDayLower(p.paidOn, t.locale)}</span>
                      <span>{t.money(p.amount)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : undefined
          }
          actions={
            <>
              <SolBtn kind="ink" h={54} disabled={saving} onClick={() => void handleUnmark()}>
                {batch.pagos.length ? t.t('cobro.unmarkConfirmPagos') : t.t('cobro.unmarkConfirm')}
              </SolBtn>
              <SolBtn kind="ghost" h={54} onClick={() => setConfirmUnmark(false)}>
                {t.t('cobro.keepPaid')}
              </SolBtn>
            </>
          }
        />
      )}
    </>
  );

  if (desktop) {
    const [yStr, mStr] = batch.period.split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    const prevPeriod = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
    const prevBatch = batches.find(
      (b) => b.institutionId === batch.institutionId && b.period === prevPeriod,
    );
    let comparison: BatchComparison | null = null;
    if (prevBatch && prevBatch.total > 0) {
      const diff = batch.total - prevBatch.total;
      const pct = (diff / prevBatch.total) * 100;
      const prevMonthName = t.date(`${prevPeriod}-01`, { month: 'long' });
      comparison = {
        prevMonthUpper: prevMonthName.toUpperCase(),
        prevMonthLower: prevMonthName.toLowerCase(),
        prevTotal: prevBatch.total,
        diff,
        pct,
      };
    }
    const { rateLines, ratesSummary } = summarizeBatchRates(batch.guardias, t);

    return (
      <>
        <LoteDesktop
          t={t}
          batch={batch}
          instName={instName}
          instColor={instColor}
          monthLabel={monthLabel}
          statusLabel={statusLabel}
          whenSubtitle={whenSubtitle}
          breakdown={breakdown}
          rateLines={rateLines}
          ratesSummary={ratesSummary}
          comparison={comparison}
          pdfBusy={pdfStatus.kind === 'busy'}
          shiftRows={shiftRowsEl}
          partialSlot={
            partialPayments && batch.pagos.length ? (
              <>
                {isPartial && <PartialProgress t={t} batch={batch} />}
                <PaymentsList t={t} batch={batch} inset={0} onAdd={handleTogglePaid} />
              </>
            ) : null
          }
          photoSlot={isPaid ? photoCard(0) : null}
          onBack={() => onNavigate('finanzas')}
          onTogglePaid={handleTogglePaid}
          onDownloadPdf={handlePdf}
          onShare={() => void handleShare()}
        />
        {overlaysEl}
      </>
    );
  }

  return (
    <div style={page}>
      {header}

      <section
        style={{
          margin: '14px 16px 0px',
          padding: 18,
          borderRadius: 28,
          background: 'var(--cell)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
        >
          <span
            style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 800 }}
          >
            <span
              style={{
                width: 14,
                height: 14,
                borderRadius: '50%',
                background: instColor,
                flexShrink: 0,
              }}
            />
            {instName}
            <span style={{ fontWeight: 600, color: 'var(--muted)' }}>{`· ${monthLabel}`}</span>
          </span>
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              height: 26,
              padding: '0px 10px',
              borderRadius: 13,
              background: isPartial
                ? 'var(--amb-bg)'
                : batch.status === 'cobrado'
                  ? 'var(--ok-bg)'
                  : batch.status === 'atrasado'
                    ? 'var(--bad-bg)'
                    : 'var(--sol-bg)',
              color: isPartial
                ? 'var(--amb-ink)'
                : batch.status === 'cobrado'
                  ? 'var(--ok-ink)'
                  : batch.status === 'atrasado'
                    ? 'var(--bad-ink)'
                    : 'var(--sol-ink-badge)',
              fontSize: 11.5,
              fontWeight: 800,
              flexShrink: 0,
            }}
          >
            {isPaid && (
              <Svg size={11} sw={2.8}>
                {PATH.lock}
              </Svg>
            )}
            {statusLabel}
          </span>
        </div>
        <span
          style={{
            fontFamily: DISPLAY,
            fontSize: 42,
            fontWeight: 800,
            letterSpacing: -1.4,
            lineHeight: 1,
          }}
        >
          {t.money(batch.total)}
        </span>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted)' }}>
          {t.t('lote.counts', { count: batch.count, hours: batch.hours })} {whenSubtitle}
        </span>
        {isPartial ? (
          <PartialProgress t={t} batch={batch} />
        ) : (
          <>
            <div
              aria-hidden="true"
              style={{
                display: 'flex',
                height: 10,
                borderRadius: 5,
                overflow: 'hidden',
                gap: 3,
                marginTop: 2,
              }}
            >
              {breakdown.diurnaCount > 0 && (
                <span
                  style={{
                    width: breakdown.nocturnaCount > 0 ? `${breakdown.diurnaPct}%` : '100%',
                    background: '#FFB27A',
                  }}
                />
              )}
              {breakdown.nocturnaCount > 0 && (
                <span style={{ flex: 1, background: 'var(--ink)' }} />
              )}
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: 12,
                fontWeight: 700,
                color: 'var(--ink-2)',
              }}
            >
              <span>
                {t.t('lote.diurnasCount', {
                  count: breakdown.diurnaCount,
                  amount: t.money(breakdown.diurnaAmount),
                })}
              </span>
              <span>
                {t.t('lote.nocturnasCount', {
                  count: breakdown.nocturnaCount,
                  amount: t.money(breakdown.nocturnaAmount),
                })}
              </span>
            </div>
          </>
        )}
      </section>

      {isPaid && (
        <section
          role="status"
          style={{
            margin: '10px 16px 0px',
            padding: '12px 14px',
            borderRadius: 18,
            background: 'var(--ok-bg)',
            color: 'var(--ok-dark)',
            display: 'flex',
            gap: 10,
            alignItems: 'center',
            fontSize: 12.5,
            fontWeight: 700,
            lineHeight: 1.4,
          }}
        >
          <Svg size={18} sw={2.2} style={{ flexShrink: 0 }}>
            {PATH.lock}
          </Svg>
          {t.t('lote.lockedBanner')}
        </section>
      )}

      {partialPayments && <PaymentsList t={t} batch={batch} onAdd={handleTogglePaid} />}
      {isPaid && batch.cobro && photoCard(16)}

      <h2 style={{ margin: '16px 20px 8px', ...eyebrow }}>{t.t('lote.guardiasHeading')}</h2>
      {shiftRowsEl}

      <div
        style={{
          position: 'sticky',
          bottom: 22,
          margin: 'auto 16px 22px',
          paddingTop: 24,
          display: 'flex',
          gap: 10,
        }}
      >
        <button
          type="button"
          onClick={handlePdf}
          disabled={pdfStatus.kind === 'busy'}
          style={{
            height: 56,
            padding: '0px 16px',
            borderRadius: 22,
            border: '1.5px solid var(--ink)',
            background: 'var(--bg)',
            color: 'var(--ink)',
            font: '800 14px Manrope, sans-serif',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Svg size={18}>
            <rect x="4" y="3" width="16" height="18" rx="3" />
            <path d="M8 8h8M8 12h8M8 16h5" />
          </Svg>
          {t.t('lote.pdf')}
        </button>
        <button
          type="button"
          onClick={handleTogglePaid}
          style={{
            flex: 1,
            height: 56,
            borderRadius: 22,
            border: isPaid ? '1.5px solid var(--line)' : 'none',
            background: isPaid ? 'var(--bg)' : 'var(--ink)',
            color: isPaid ? 'var(--ink)' : 'var(--bg)',
            font: '800 15px Manrope, sans-serif',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
          }}
        >
          <Svg size={18} sw={2.6}>
            {PATH.check}
          </Svg>
          {isPaid ? t.t('fin.unmarkPaid') : t.t('fin.markPaid')}
        </button>
      </div>

      {overlaysEl}
    </div>
  );
}

const page: CSSProperties = {
  minHeight: '100dvh',
  boxSizing: 'border-box',
  background: 'var(--bg)',
  color: 'var(--ink)',
  fontFamily: 'Manrope, system-ui, sans-serif',
  display: 'flex',
  flexDirection: 'column',
};
