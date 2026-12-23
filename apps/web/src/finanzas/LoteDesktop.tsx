import type { ReactNode } from 'react';
import type { Batch, Guardia } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { StatusChip } from '../ui/parts';
import { DISPLAY, eyebrow, PATH, Svg } from '../ui/sol';
import type { BatchBreakdown } from './finanzasModel';

export interface RateSummaryLine {
  key: string;
  label: string;
  amount: number;
}

export interface BatchComparison {
  prevMonthUpper: string;
  prevMonthLower: string;
  prevTotal: number;
  diff: number;
  pct: number;
}

export interface LoteDesktopProps {
  t: Translator;
  batch: Batch;
  instName: string;
  instColor: string;
  monthLabel: string;
  statusLabel: string;
  whenSubtitle: string;
  breakdown: BatchBreakdown;
  rateLines: RateSummaryLine[];
  ratesSummary: string;
  comparison: BatchComparison | null;
  pdfBusy: boolean;
  shiftRows: ReactNode;
  /** V2-3: partial payments of the lote, above its guardias. */
  partialSlot?: ReactNode;
  /** V12-1: the receipt card of a paid lote, under the actions. */
  photoSlot?: ReactNode;
  onBack: () => void;
  onTogglePaid: () => void;
  onDownloadPdf: () => void;
  onShare: () => void;
}

/**
 * Computes grouped totals by jornada/dayType and unique hourly rates for the Lote desktop sidebar.
 */
export function summarizeBatchRates(
  guardias: readonly Guardia[],
  t: Translator,
): { rateLines: RateSummaryLine[]; ratesSummary: string } {
  const map = new Map<
    string,
    { jornada: Guardia['jornada']; tipoDia: Guardia['tipoDia']; hours: number; amount: number }
  >();
  const uniqueRates = new Set<number>();

  for (const g of guardias) {
    if (g.rate > 0) uniqueRates.add(g.rate);
    const key = `${g.jornada}:${g.tipoDia}`;
    const existing = map.get(key);
    if (existing) {
      existing.hours += g.hours;
      existing.amount += g.amount;
    } else {
      map.set(key, {
        jornada: g.jornada,
        tipoDia: g.tipoDia,
        hours: g.hours,
        amount: g.amount,
      });
    }
  }

  const rateLines: RateSummaryLine[] = [...map.entries()].map(([key, item]) => {
    const dayType =
      item.tipoDia === 'semana'
        ? t.t('fin.dayWorkday')
        : t.t(`tipoDia.${item.tipoDia}`).toLowerCase();
    return {
      key,
      label: t.t('lote.rateLine', {
        jornada: t.t(`jornada.${item.jornada}`),
        dayType,
        hours: item.hours,
      }),
      amount: item.amount,
    };
  });

  const sortedRates = [...uniqueRates].sort((a, b) => a - b).map((r) => t.money(r));
  const ratesSummary = sortedRates.length
    ? t.t('lote.ratesPerHour', { rates: sortedRates.join(' / ') })
    : '—';

  return { rateLines, ratesSummary };
}

/** Desktop layout for Detalle del lote (ref 51-escritorio-lote.html). */
export function LoteDesktop({
  t,
  batch,
  instName,
  instColor,
  monthLabel,
  statusLabel,
  whenSubtitle,
  breakdown,
  rateLines,
  ratesSummary,
  comparison,
  pdfBusy,
  shiftRows,
  partialSlot,
  photoSlot,
  onBack,
  onTogglePaid,
  onDownloadPdf,
  onShare,
}: LoteDesktopProps) {
  const isPaid = batch.status === 'cobrado';
  const year = batch.period.slice(0, 4);

  return (
    <main
      style={{
        flex: 1,
        minWidth: 0,
        boxSizing: 'border-box',
        padding: '28px 32px 32px',
        display: 'flex',
        gap: 28,
        alignItems: 'flex-start',
        fontFamily: 'Manrope, system-ui, sans-serif',
      }}
    >
      <section
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <button
          type="button"
          onClick={onBack}
          style={{
            alignSelf: 'flex-start',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 13.5,
            fontWeight: 800,
            fontFamily: 'inherit',
            color: 'var(--muted)',
            border: 'none',
            background: 'transparent',
            padding: 0,
            cursor: 'pointer',
          }}
        >
          <Svg size={16} sw={2.4}>
            <path d="M15 6l-6 6 6 6" />
          </Svg>
          {t.t('fin.title')}
        </button>

        <div
          style={{
            padding: 24,
            borderRadius: 28,
            background: 'var(--cell)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                fontSize: 17,
                fontWeight: 800,
              }}
            >
              <span
                style={{
                  width: 16,
                  height: 16,
                  borderRadius: '50%',
                  background: instColor,
                }}
              />
              {instName}{' '}
              <span style={{ fontWeight: 600, color: 'var(--muted)' }}>
                · {monthLabel} {year}
              </span>
            </span>
            <StatusChip status={batch.status} label={statusLabel} />
          </div>

          <span
            style={{
              fontFamily: DISPLAY,
              fontSize: 56,
              fontWeight: 800,
              letterSpacing: -2,
              lineHeight: 1,
            }}
          >
            {t.money(batch.total)}
          </span>
          <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--muted)' }}>
            {t.t('lote.counts', { count: batch.count, hours: batch.hours })} {whenSubtitle}
          </span>

          <div
            aria-hidden="true"
            style={{ display: 'flex', height: 12, borderRadius: 6, overflow: 'hidden', gap: 3 }}
          >
            {breakdown.diurnaCount > 0 && (
              <span
                style={{
                  width: breakdown.nocturnaCount > 0 ? `${breakdown.diurnaPct}%` : '100%',
                  background: '#FFB27A',
                }}
              />
            )}
            {breakdown.nocturnaCount > 0 && <span style={{ flex: 1, background: 'var(--ink)' }} />}
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 13,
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
        </div>

        {partialSlot}
        <h2 style={{ margin: '6px 0 0', ...eyebrow }}>{t.t('lote.guardiasHeading')}</h2>
        {shiftRows}
      </section>

      <aside style={{ flex: '0 0 320px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div
          style={{
            padding: 18,
            borderRadius: 24,
            background: 'var(--cell)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <span style={eyebrow}>{t.t('lote.actionsTitle')}</span>
          <button
            type="button"
            onClick={onTogglePaid}
            style={{
              height: 52,
              borderRadius: 22,
              background: isPaid ? 'transparent' : 'var(--ink)',
              color: isPaid ? 'var(--ink)' : 'var(--bg)',
              border: isPaid ? '1.5px solid var(--ink)' : 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              fontWeight: 800,
              fontSize: 16,
              fontFamily: 'inherit',
              cursor: 'pointer',
              boxSizing: 'border-box',
            }}
          >
            <Svg size={18} sw={2.4}>
              {PATH.check}
            </Svg>
            {isPaid ? t.t('fin.unmarkPaid') : t.t('fin.markPaid')}
          </button>

          <button
            type="button"
            onClick={onDownloadPdf}
            disabled={pdfBusy}
            style={{
              height: 52,
              borderRadius: 22,
              background: 'transparent',
              color: 'var(--ink)',
              border: '1.5px solid var(--ink)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              fontWeight: 800,
              fontSize: 16,
              fontFamily: 'inherit',
              cursor: pdfBusy ? 'default' : 'pointer',
              opacity: pdfBusy ? 0.6 : 1,
              boxSizing: 'border-box',
            }}
          >
            <Svg size={18} sw={2.4}>
              <rect x="4" y="3" width="16" height="18" rx="3" />
              <path d="M8 8h8M8 12h8M8 16h5" />
            </Svg>
            {t.t('lote.downloadPdf')}
          </button>

          <button
            type="button"
            onClick={onShare}
            style={{
              height: 52,
              borderRadius: 22,
              background: 'transparent',
              color: 'var(--ink)',
              border: '1.5px solid var(--line)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              fontWeight: 800,
              fontSize: 16,
              fontFamily: 'inherit',
              cursor: 'pointer',
              boxSizing: 'border-box',
            }}
          >
            <Svg size={18} sw={2.4}>
              <path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
            </Svg>
            {t.t('lote.share')}
          </button>
        </div>

        <div
          style={{
            padding: 18,
            borderRadius: 24,
            background: 'var(--cell)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <span style={eyebrow}>{t.t('lote.byRateTitle')}</span>
          {rateLines.map((line) => (
            <div
              key={line.key}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: 13.5,
                fontWeight: 700,
              }}
            >
              <span>{line.label}</span>
              <b>{t.money(line.amount)}</b>
            </div>
          ))}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 13.5,
              fontWeight: 700,
            }}
          >
            <span>{t.t('lote.ratesTitle')}</span>
            <b>{ratesSummary}</b>
          </div>
        </div>

        {comparison && (
          <div
            style={{
              padding: 18,
              borderRadius: 24,
              background: 'var(--cell)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <span style={eyebrow}>
              {t.t('lote.comparedWith', { month: comparison.prevMonthUpper })}
            </span>
            <b
              style={{
                fontFamily: DISPLAY,
                fontSize: 28,
                color: comparison.diff >= 0 ? 'var(--ok-ink)' : 'var(--bad-ink)',
              }}
            >
              {comparison.diff > 0 ? '+ ' : comparison.diff < 0 ? '- ' : ''}
              {Math.abs(comparison.pct).toFixed(1).replace('.', ',')} %
            </b>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>
              {comparison.diff > 0
                ? t.t('lote.moreThanPrev', {
                    diff: t.money(comparison.diff),
                    month: comparison.prevMonthLower,
                    prev: t.money(comparison.prevTotal),
                  })
                : comparison.diff < 0
                  ? t.t('lote.lessThanPrev', {
                      diff: t.money(Math.abs(comparison.diff)),
                      month: comparison.prevMonthLower,
                      prev: t.money(comparison.prevTotal),
                    })
                  : t.t('lote.equalPrev', {
                      month: comparison.prevMonthLower,
                      prev: t.money(comparison.prevTotal),
                    })}
            </span>
          </div>
        )}
        {photoSlot}
      </aside>
    </main>
  );
}
