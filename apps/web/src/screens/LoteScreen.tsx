import { useMemo, useState } from 'react';
import { capitalize } from '../calendar/calendarModel';
import { IconBack, IconCheck, IconDoc, IconLock, IconShare } from '../components/Icons';
import { useSun } from '../data/SunContext';
import { batchBreakdown, shortDayLower } from '../finanzas/finanzasModel';
import type { AppRoute } from '../routes';

export interface LoteScreenProps {
  batchKey?: string | null;
  onNavigate: (route: AppRoute, opts?: { editId?: string; batchKey?: string }) => void;
}

function cleanShortDate(text: string): string {
  return text.replace(/\.$/, '').trim();
}

/**
 * Full-screen Solsticio Detalle del lote (ALote.dc.html).
 * Displays batch total, diurna/nocturna breakdown bar, locked banner (R12),
 * shift list, PDF/Share actions, and "Marcar cobrado" / "Desmarcar cobro".
 */
export function LoteScreen({ batchKey, onNavigate }: LoteScreenProps) {
  const { store, state } = useSun();
  const { t, today, institutions, batches } = state;

  const [shareToast, setShareToast] = useState(false);

  const batch = useMemo(
    () => batches.find((b) => b.key === batchKey) ?? batches[0] ?? null,
    [batches, batchKey],
  );

  const inst = useMemo(
    () => (batch ? institutions.find((i) => i.id === batch.institutionId) : undefined),
    [batch, institutions],
  );

  if (!batch) {
    return (
      <div className="sol-lote-page">
        <header className="sol-lote-header">
          <button
            type="button"
            className="sol-circle-btn"
            aria-label={t.t('nav.back')}
            onClick={() => onNavigate('finanzas')}
          >
            <IconBack size={20} />
          </button>
          <h1 className="sol-lote-title">{t.t('lote.title')}</h1>
          <span className="sol-reg-spacer" />
        </header>
        <section className="sol-card" style={{ marginTop: 14 }}>
          <p className="sol-muted" style={{ marginTop: 0 }}>
            {t.t('lote.notFound')}
          </p>
        </section>
      </div>
    );
  }

  const instName = inst?.name ?? batch.institutionId;
  const instColor = inst?.color ?? '#0F9D8A';
  const monthLabel = capitalize(t.date(`${batch.period}-01`, { month: 'long' }));
  const isPaid = batch.status === 'cobrado';
  const breakdown = batchBreakdown(batch);

  const statusLabel =
    batch.status === 'cobrado'
      ? t.t('fin.statusCobrado')
      : batch.status === 'atrasado'
        ? t.t('fin.statusVencido')
        : t.t('fin.statusPendiente');

  const whenSubtitle = (() => {
    if (isPaid && batch.cobro) {
      return t.t('lote.paidTodayNote', {
        date: cleanShortDate(t.date(batch.cobro.paidOn, { day: 'numeric', month: 'short' })),
      });
    }
    const dueStr = cleanShortDate(t.date(batch.dueDate, { day: 'numeric', month: 'short' }));
    if (batch.status === 'atrasado') {
      return t.t('lote.overdueDays', { date: dueStr, days: batch.daysOverdue });
    }
    if (batch.daysUntilDue === 0) return t.t('lote.dueTodayNote');
    return t.t('lote.dueInDays', { date: dueStr, days: batch.daysUntilDue });
  })();

  const handleTogglePaid = async () => {
    if (isPaid && batch.cobro) {
      await store.unmarkBatchPaid(batch.cobro);
    } else {
      await store.markBatchPaid(batch.institutionId, batch.period, { paidOn: today });
    }
  };

  const handleShare = async () => {
    const lines = [
      `${instName} · ${monthLabel} — ${t.money(batch.total)} (${statusLabel})`,
      `${batch.count} guardias · ${batch.hours} h`,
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
      }
    } catch {
      // Clipboard or share cancellation is non-fatal
    }
    setShareToast(true);
    setTimeout(() => setShareToast(false), 2600);
  };

  const handlePdf = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  return (
    <div className="sol-lote-page">
      {/* Top Bar (ALote.dc.html lines 21-29) */}
      <header className="sol-lote-header">
        <button
          type="button"
          className="sol-circle-btn"
          aria-label={t.t('nav.back')}
          onClick={() => onNavigate('finanzas')}
        >
          <IconBack size={20} />
        </button>
        <h1 className="sol-lote-title">{t.t('lote.title')}</h1>
        <button
          type="button"
          className="sol-circle-btn"
          aria-label={t.t('lote.share')}
          onClick={() => void handleShare()}
        >
          <IconShare size={19} />
        </button>
      </header>

      {/* Summary Hero Card (ALote.dc.html lines 31-47) */}
      <section className="sol-lote-hero">
        <div className="sol-lote-hero-top">
          <span className="sol-lote-inst">
            <span
              className="sol-inst-dot"
              style={{ width: 14, height: 14, background: instColor }}
            />
            <strong>{instName}</strong>
            <span className="sol-batch-month">· {monthLabel}</span>
          </span>
          <span className={`sol-pill sol-pill--${batch.status}`}>
            {isPaid && <IconLock size={11} />}
            {statusLabel}
          </span>
        </div>

        <strong className="sol-lote-amount">{t.money(batch.total)}</strong>
        <span className="sol-lote-sub">
          {batch.count} guardias · {batch.hours} h · {whenSubtitle}
        </span>

        {/* Split proportional progress bar (ALote.dc.html lines 41-46) */}
        <div className="sol-lote-bar" aria-hidden="true">
          {breakdown.diurnaCount > 0 && (
            <span
              className="sol-lote-bar-day"
              style={{
                width: breakdown.nocturnaCount > 0 ? `${breakdown.diurnaPct}%` : '100%',
              }}
            />
          )}
          {breakdown.nocturnaCount > 0 && <span className="sol-lote-bar-night" />}
        </div>
        <div className="sol-lote-breakdown">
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
      </section>

      {/* Paid Lock Banner (R12, ALote.dc.html lines 49-54) */}
      {isPaid && (
        <section role="status" className="sol-lote-locked-banner">
          <IconLock size={18} strokeWidth={2.2} style={{ flexShrink: 0 }} />
          <span>{t.t('lote.lockedBanner')}</span>
        </section>
      )}

      {/* Shifts List (ALote.dc.html lines 56-68) */}
      <h2 className="sol-lote-section-head">{t.t('lote.guardiasHeading')}</h2>
      <div className="sol-lote-list">
        {batch.guardias.map((g) => {
          const dayType =
            g.tipoDia === 'semana'
              ? t.t('fin.dayWorkday')
              : t.t(`tipoDia.${g.tipoDia}`).toLowerCase();
          const label = `${t.t(`jornada.${g.jornada}`)} · ${dayType}`;
          const rowInner = (
            <>
              <span className="sol-lote-row-date">{shortDayLower(g.date, t.locale)}</span>
              <span className="sol-lote-row-split" aria-hidden="true">
                <span style={{ background: g.jornada === 'diurna' ? instColor : 'transparent' }} />
                <span className="sol-lote-row-mid" />
                <span
                  style={{ background: g.jornada === 'nocturna' ? instColor : 'transparent' }}
                />
              </span>
              <span className="sol-lote-row-type">{label}</span>
              <strong className="sol-lote-row-amt">{t.money(g.amount)}</strong>
            </>
          );

          return isPaid ? (
            <div key={g.id} className="sol-lote-row">
              {rowInner}
            </div>
          ) : (
            <button
              key={g.id}
              type="button"
              className="sol-lote-row sol-lote-row--btn"
              onClick={() => onNavigate('registro', { editId: g.id })}
            >
              {rowInner}
            </button>
          );
        })}
      </div>

      {/* Bottom Sticky Actions Bar (ALote.dc.html lines 70-79) */}
      <div className="sol-lote-footer">
        <button type="button" className="sol-lote-pdf-btn" onClick={handlePdf}>
          <IconDoc size={18} />
          <span>{t.t('lote.pdf')}</span>
        </button>
        <button
          type="button"
          className={`sol-lote-pay-btn ${isPaid ? 'is-paid' : ''}`}
          onClick={() => void handleTogglePaid()}
        >
          <IconCheck size={18} strokeWidth={2.6} />
          <span>{isPaid ? t.t('fin.unmarkPaid') : t.t('fin.markPaid')}</span>
        </button>
      </div>

      {shareToast && (
        <div role="status" aria-live="polite" className="sol-undo-toast">
          <span>{t.t('lote.sharedToast')}</span>
        </div>
      )}
    </div>
  );
}
