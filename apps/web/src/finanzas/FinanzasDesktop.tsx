import type { ReactNode } from 'react';
import type { Batch, Institution } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { SolEmptyState } from '../components/Overlays';
import { abbrevName, compactMoney } from '../ui/names';
import { StatusChip } from '../ui/parts';
import { DISPLAY, eyebrow, PATH, Svg } from '../ui/sol';
import type { FinancePeriodSummary, OverdueSummary, PeriodFilter } from './finanzasModel';

export interface FinanzasDesktopProps {
  t: Translator;
  activeLens: 'finanzas' | 'guardias';
  periodFilter: PeriodFilter;
  periodMenu: ReactNode;
  kpi: FinancePeriodSummary;
  periodStats: { count: number; hours: number; lotesCount: number; overdueCount: number };
  overdue: OverdueSummary;
  batches: Batch[];
  visibleBatches: Batch[];
  upcomingBatches: Batch[];
  institutionsById: Map<string, Institution>;
  formatBatchMeta: (b: Batch) => string;
  monthOnlyLabel: (period: string) => string;
  statusPillLabel: (status: Batch['status']) => string;
  onSwitchLens: (lens: 'finanzas' | 'guardias') => void;
  onOpenLote: (batchKey: string) => void;
  onMarkPaid: (b: Batch) => void;
  onDownloadPdf: (b: Batch) => void;
  onStartGuardia: () => void;
  guardiasContent: ReactNode;
  onRecalculacao?: () => void;
}

const CIRCUMFERENCE = 2 * Math.PI * 64;

/** Desktop layout for Guardias & Finanzas (ref 47-escritorio-finanzas.html). */
export function FinanzasDesktop({
  t,
  activeLens,
  periodFilter,
  periodMenu,
  kpi,
  periodStats,
  overdue,
  batches,
  visibleBatches,
  upcomingBatches,
  institutionsById,
  formatBatchMeta,
  monthOnlyLabel,
  statusPillLabel,
  onSwitchLens,
  onOpenLote,
  onMarkPaid,
  onDownloadPdf,
  onStartGuardia,
  guardiasContent,
  onRecalculacao,
}: FinanzasDesktopProps) {
  const donutDash = ((Math.min(100, Math.max(0, kpi.pct)) / 100) * CIRCUMFERENCE).toFixed(1);
  const heroHeading =
    periodFilter === 'all'
      ? t.t('fin.heroAll')
      : t.t('fin.heroMonth', { month: monthOnlyLabel(periodFilter).toUpperCase() });
  const overdueInstName = overdue.firstBatch
    ? (institutionsById.get(overdue.firstBatch.institutionId)?.name ??
      overdue.firstBatch.institutionId)
    : '';
  const pdfTarget = visibleBatches[0] ?? batches[0] ?? null;
  const pdfInstName = pdfTarget
    ? abbrevName(institutionsById.get(pdfTarget.institutionId)?.name ?? pdfTarget.institutionId)
    : '';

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
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <h1
              style={{
                margin: 0,
                fontFamily: DISPLAY,
                fontWeight: 800,
                fontSize: 44,
                lineHeight: 1,
                letterSpacing: -1.6,
                whiteSpace: 'nowrap',
              }}
            >
              {t.t('fin.title')}
            </h1>
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <div
              role="tablist"
              aria-label={t.t('fin.title')}
              style={{ display: 'flex', padding: 4, borderRadius: 22, background: 'var(--soft)' }}
            >
              {(['finanzas', 'guardias'] as const).map((lens) => {
                const on = activeLens === lens;
                return (
                  <button
                    key={lens}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => onSwitchLens(lens)}
                    style={{
                      height: 36,
                      padding: '0 18px',
                      borderRadius: 18,
                      border: 'none',
                      background: on ? 'var(--ink)' : 'transparent',
                      color: on ? 'var(--bg)' : 'var(--ink)',
                      display: 'flex',
                      alignItems: 'center',
                      fontSize: 13.5,
                      fontWeight: 800,
                      fontFamily: 'inherit',
                      cursor: 'pointer',
                    }}
                  >
                    {t.t(lens === 'finanzas' ? 'fin.tabFinanzas' : 'fin.tabGuardias')}
                  </button>
                );
              })}
            </div>
            {periodMenu}
            {activeLens === 'finanzas' && periodFilter !== 'all' && onRecalculacao && (
              <button
                type="button"
                onClick={onRecalculacao}
                style={{
                  height: 36,
                  padding: '0 14px',
                  borderRadius: 18,
                  border: '1.5px solid var(--line)',
                  background: 'var(--cell)',
                  font: '700 12.5px Manrope, sans-serif',
                  color: 'var(--ink)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: 'pointer',
                }}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M23 4v6h-6" />
                  <path d="M1 20v-6h6" />
                  <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                </svg>
                {t.t('recal.title')}
              </button>
            )}
          </div>
        </div>

        {activeLens === 'finanzas' ? (
          batches.length === 0 ? (
            <SolEmptyState
              art={
                <svg width="150" height="150" viewBox="0 0 150 150" aria-hidden="true">
                  <circle
                    cx="75"
                    cy="75"
                    r="56"
                    fill="none"
                    stroke="var(--soft)"
                    strokeWidth="22"
                  />
                  <circle
                    cx="75"
                    cy="75"
                    r="56"
                    fill="none"
                    stroke="var(--line)"
                    strokeWidth="22"
                    strokeDasharray="4 10"
                  />
                  <text
                    x="75"
                    y="84"
                    textAnchor="middle"
                    fontFamily="Bricolage Grotesque"
                    fontWeight="800"
                    fontSize="30"
                    fill="var(--dashed)"
                  >
                    {t.money(0)}
                  </text>
                </svg>
              }
              title={t.t('empty.finTitle')}
              body={t.t('empty.finBody')}
              action={t.t('empty.loadGuardia')}
              onAction={onStartGuardia}
            />
          ) : (
            <>
              <div
                style={{
                  padding: 22,
                  borderRadius: 26,
                  background: 'var(--cell)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 28,
                }}
              >
                <svg width="150" height="150" viewBox="0 0 150 150" aria-hidden="true">
                  <circle cx="75" cy="75" r="64" fill="none" stroke="var(--sol)" strokeWidth="22" />
                  {kpi.pct > 0 && (
                    <circle
                      cx="75"
                      cy="75"
                      r="64"
                      fill="none"
                      stroke="#0F8A5F"
                      strokeWidth="22"
                      strokeDasharray={`${donutDash} ${CIRCUMFERENCE.toFixed(1)}`}
                      transform="rotate(-90 75 75)"
                    />
                  )}
                  <text
                    x="75"
                    y="81"
                    textAnchor="middle"
                    fontFamily="Bricolage Grotesque, sans-serif"
                    fontWeight="800"
                    fontSize="30"
                    fill="var(--ink)"
                  >
                    {kpi.pct}%
                  </text>
                </svg>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={eyebrow}>{heroHeading}</span>
                  <span
                    style={{
                      fontFamily: DISPLAY,
                      fontSize: 46,
                      fontWeight: 800,
                      letterSpacing: -1.6,
                      lineHeight: 1,
                    }}
                  >
                    {t.money(kpi.total)}
                  </span>
                  <span
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      fontSize: 14,
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: '50%',
                          background: '#0F8A5F',
                        }}
                      />
                      {t.t('fin.collected')} <b>{t.money(kpi.collected)}</b>
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: '50%',
                          background: 'var(--sol)',
                        }}
                      />
                      {t.t('fin.pending')} <b>{t.money(kpi.pending)}</b>
                    </span>
                  </span>
                </div>

                <div
                  style={{
                    marginLeft: 'auto',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, 120px)',
                    gap: 10,
                  }}
                >
                  {[
                    { value: String(periodStats.count), label: t.t('res.kpiGuardias') },
                    { value: `${periodStats.hours} h`, label: t.t('res.kpiWorked') },
                    { value: String(periodStats.lotesCount), label: t.t('fin.kpiLotes') },
                    {
                      value: String(periodStats.overdueCount),
                      label: t.t('fin.kpiOverdue', { count: periodStats.overdueCount }),
                    },
                  ].map((box) => (
                    <div
                      key={box.label}
                      style={{
                        padding: 12,
                        borderRadius: 18,
                        background: 'var(--soft)',
                        display: 'flex',
                        flexDirection: 'column',
                      }}
                    >
                      <b style={{ fontFamily: DISPLAY, fontSize: 22 }}>{box.value}</b>
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>
                        {box.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {kpi.rateWarning && kpi.rateWarning.hasWarning && (
                <div
                  role="alert"
                  aria-live="polite"
                  style={{
                    margin: 12,
                    padding: '10px 12px',
                    borderRadius: 12,
                    background: 'var(--warn-bg)',
                    border: '1.5px solid var(--warn-line)',
                    color: 'var(--warn-ink)',
                    fontSize: 12.5,
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <path d="M12 8v4M12 16h.01" />
                  </svg>
                  <span>
                    {t.t('fin.rateWarning', {
                      tipoDia: t.t(`tipoDia.${kpi.rateWarning.tipoDia}`),
                      rate: t.money(kpi.rateWarning.rate),
                      baseRate: t.money(kpi.rateWarning.baseRate),
                      ratio: kpi.rateWarning.maxRatio.toFixed(1),
                    })}
                  </span>
                </div>
              )}

              {overdue.count > 0 && overdue.firstBatch && (
                <section
                  role="alert"
                  style={{
                    margin: 0,
                    padding: '12px 14px',
                    borderRadius: 20,
                    background: 'var(--bad-bg)',
                    color: 'var(--bad-dark)',
                    display: 'flex',
                    gap: 12,
                    alignItems: 'flex-start',
                  }}
                >
                  <span
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: '50%',
                      background: 'var(--bad)',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Svg size={18} sw={2.2}>
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 7v5l3 2" />
                    </Svg>
                  </span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                    <span style={{ fontSize: 12.5, lineHeight: 1.4, fontWeight: 600 }}>
                      {overdue.count === 1
                        ? t.t('fin.overdueOne', { days: overdue.maxDaysOverdue })
                        : t.t('fin.overdueMany', { count: overdue.count })}{' '}
                      <b>{t.money(overdue.total)}</b>{' '}
                      {t.t('fin.overdueFrom', {
                        inst: overdueInstName,
                        month: monthOnlyLabel(overdue.firstBatch.period).toLowerCase(),
                      })}
                    </span>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => onOpenLote(overdue.firstBatch!.key)}
                        style={{
                          height: 32,
                          padding: '0px 12px',
                          borderRadius: 16,
                          border: 'none',
                          background: 'var(--bad-dark)',
                          color: '#FFFFFF',
                          font: '800 12px Manrope, sans-serif',
                          cursor: 'pointer',
                        }}
                      >
                        {t.t('fin.claim')}
                      </button>
                    </div>
                  </div>
                </section>
              )}

              <h2
                style={{
                  margin: '6px 0 0',
                  fontFamily: DISPLAY,
                  fontSize: 22,
                  fontWeight: 800,
                }}
              >
                {t.t('fin.batchesHeading')}
              </h2>

              {visibleBatches.length === 0 ? (
                <section
                  style={{
                    padding: 18,
                    borderRadius: 22,
                    background: 'var(--cell)',
                    fontSize: 13,
                    fontWeight: 600,
                    color: 'var(--muted)',
                  }}
                >
                  {t.t('fin.emptyBatches')}
                </section>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gap: 12,
                  }}
                >
                  {visibleBatches.map((b) => {
                    const inst = institutionsById.get(b.institutionId);
                    const locked = b.status === 'cobrado';
                    return (
                      <article
                        key={b.key}
                        style={{
                          padding: '16px 16px 16px 18px',
                          borderRadius: 22,
                          background: locked ? 'var(--card-muted)' : 'var(--cell)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 10,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                          }}
                        >
                          <span
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              fontSize: 14,
                              fontWeight: 800,
                            }}
                          >
                            <span
                              style={{
                                width: 12,
                                height: 12,
                                borderRadius: '50%',
                                background: inst?.color ?? '#3E3A4D',
                                flexShrink: 0,
                              }}
                            />
                            {abbrevName(inst?.name ?? b.institutionId)}
                            <span style={{ fontWeight: 600, color: 'var(--muted)' }}>
                              · {monthOnlyLabel(b.period)}
                            </span>
                          </span>
                          <StatusChip status={b.status} label={statusPillLabel(b.status)} />
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'flex-end',
                            justifyContent: 'space-between',
                            gap: 8,
                          }}
                        >
                          <a
                            href="#/lote"
                            onClick={(e) => {
                              e.preventDefault();
                              onOpenLote(b.key);
                            }}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 2,
                              textDecoration: 'none',
                              color: 'var(--ink)',
                            }}
                          >
                            <span
                              style={{
                                fontFamily: DISPLAY,
                                fontSize: 28,
                                fontWeight: 800,
                                letterSpacing: -0.8,
                              }}
                            >
                              {t.money(b.total)}
                            </span>
                            <span
                              style={{
                                fontSize: 12.5,
                                fontWeight: 700,
                                color: 'var(--muted)',
                              }}
                            >
                              {formatBatchMeta(b)}
                            </span>
                          </a>

                          {!locked ? (
                            <button
                              type="button"
                              onClick={() => onMarkPaid(b)}
                              style={{
                                height: 40,
                                padding: '0 14px',
                                borderRadius: 20,
                                border: '1.5px solid var(--ink)',
                                background: 'transparent',
                                color: 'var(--ink)',
                                font: '800 13px Manrope, sans-serif',
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                                cursor: 'pointer',
                                flexShrink: 0,
                              }}
                            >
                              <Svg size={15} sw={2.6}>
                                {PATH.check}
                              </Svg>
                              {t.t('fin.markPaid')}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onDownloadPdf(b)}
                              style={{
                                height: 40,
                                padding: '0 14px',
                                borderRadius: 20,
                                border: '1.5px solid var(--line)',
                                background: 'transparent',
                                color: 'var(--ink)',
                                font: '800 13px Manrope, sans-serif',
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                                cursor: 'pointer',
                                flexShrink: 0,
                              }}
                            >
                              <Svg size={15} sw={2.2}>
                                <rect x="4" y="3" width="16" height="18" rx="3" />
                                <path d="M8 8h8M8 12h8M8 16h5" />
                              </Svg>
                              {t.t('lote.pdf')}
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )
        ) : (
          guardiasContent
        )}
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
          <span style={eyebrow}>{t.t('fin.upcomingTitle')}</span>
          {upcomingBatches.length === 0 ? (
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>
              {t.t('fin.upcomingEmpty')}
            </span>
          ) : (
            upcomingBatches.map((b) => {
              const inst = institutionsById.get(b.institutionId);
              const dayNum = Number(b.dueDate.slice(8, 10));
              const dueMonthShort = t
                .date(b.dueDate, { month: 'short' })
                .replace(/[.,]/g, '')
                .trim()
                .toUpperCase();
              const batchMonth = monthOnlyLabel(b.period);
              const subText =
                b.status === 'atrasado'
                  ? t.t('fin.upcomingOverdue', { month: batchMonth })
                  : b.daysUntilDue === 0
                    ? t.t('fin.upcomingDueToday', { month: batchMonth })
                    : t.t('fin.upcomingDueIn', { month: batchMonth, days: b.daysUntilDue });
              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => onOpenLote(b.key)}
                  style={{
                    display: 'flex',
                    gap: 12,
                    alignItems: 'center',
                    border: 'none',
                    background: 'transparent',
                    padding: 0,
                    color: 'inherit',
                    font: 'inherit',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <span
                    style={{
                      width: 46,
                      height: 46,
                      borderRadius: 14,
                      background: 'var(--soft)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <b style={{ fontFamily: DISPLAY, fontSize: 17, lineHeight: 1 }}>{dayNum}</b>
                    <span style={{ fontSize: 10, fontWeight: 800, color: 'var(--muted)' }}>
                      {dueMonthShort}
                    </span>
                  </span>
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 13.5,
                        fontWeight: 800,
                      }}
                    >
                      <span
                        style={{
                          width: 9,
                          height: 9,
                          borderRadius: '50%',
                          background: inst?.color ?? '#3E3A4D',
                        }}
                      />
                      {abbrevName(inst?.name ?? b.institutionId)}
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>
                      {subText}
                    </span>
                  </div>
                  <b style={{ fontFamily: DISPLAY, fontSize: 15 }}>{compactMoney(t, b.total, 2)}</b>
                </button>
              );
            })
          )}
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
          <span style={eyebrow}>{t.t('fin.pdfTitle')}</span>
          <span
            style={{
              fontSize: 13,
              fontWeight: 600,
              lineHeight: 1.45,
              color: 'var(--ink-2)',
            }}
          >
            {t.t('fin.pdfBody')}
          </span>
          {pdfTarget && (
            <button
              type="button"
              onClick={() => onDownloadPdf(pdfTarget)}
              style={{
                height: 48,
                borderRadius: 22,
                background: 'transparent',
                color: 'var(--ink)',
                border: '1.5px solid var(--ink)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                fontWeight: 800,
                fontSize: 15.5,
                fontFamily: 'inherit',
                cursor: 'pointer',
                boxSizing: 'border-box',
              }}
            >
              <Svg size={18} sw={2.4}>
                <rect x="4" y="3" width="16" height="18" rx="3" />
                <path d="M8 8h8M8 12h8M8 16h5" />
              </Svg>
              {t.t('fin.pdfBtn', { inst: pdfInstName })}
            </button>
          )}
        </div>
      </aside>
    </main>
  );
}
