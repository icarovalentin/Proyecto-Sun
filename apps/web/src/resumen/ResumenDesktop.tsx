import type { ReactNode } from 'react';
import type { Amount } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { SolEmptyState } from '../components/Overlays';
import { compactMoney } from '../ui/names';
import { DISPLAY, eyebrow } from '../ui/sol';
import { ResumenStatisticsCard } from './ResumenStatisticsCard';
import { RevenueGoalCard } from './RevenueGoalCard';
import type { RevenueGoalSnapshot, ResumenSnapshot } from './resumenModel';

export interface ResumenDesktopProps {
  t: Translator;
  subtitle: string;
  scopeSelector: ReactNode;
  sunFigure: ReactNode;
  rateWarnings?: ReactNode;
  emptyArt: ReactNode;
  hasGuardias: boolean;
  snap: ResumenSnapshot;
  monthsCount: number;
  avgPerMonth: Amount;
  dayCount: number;
  nightCount: number;
  barDayWidth: number;
  bestMonth: { name: string; count: number; total: Amount } | null;
  aging: { onTime: Amount; days1to30: Amount; over30: Amount };
  revenueGoal?: RevenueGoalSnapshot;
  billingAlerts?: ReactNode;
  onSaveGoal?: (goal: Amount) => Promise<void> | void;
  onRemoveGoal?: () => Promise<void> | void;
  onEmptyAction: () => void;
}

/** Desktop layout for Resumen (ref 48-escritorio-resumen.html). */
export function ResumenDesktop({
  t,
  subtitle,
  scopeSelector,
  sunFigure,
  rateWarnings,
  emptyArt,
  hasGuardias,
  snap,
  monthsCount,
  avgPerMonth,
  dayCount,
  nightCount,
  barDayWidth,
  bestMonth,
  aging,
  revenueGoal,
  billingAlerts,
  onSaveGoal,
  onRemoveGoal,
  onEmptyAction,
}: ResumenDesktopProps) {
  const nf = new Intl.NumberFormat(t.locale);
  const collectedPct = snap.generated > 0 ? Math.round((snap.collected / snap.generated) * 100) : 0;
  const nightPct = snap.hoursWorked > 0 ? 100 - snap.dayPct : 0;
  const maxInstAmount = snap.byInstitution.reduce((max, i) => Math.max(max, i.amount), 0);

  let bestPayId: string | null = null;
  if (snap.byInstitution.length > 1) {
    let bestAvg = -1;
    for (const item of snap.byInstitution) {
      const avg = item.count > 0 ? item.amount / item.count : 0;
      if (avg > bestAvg) {
        bestAvg = avg;
        bestPayId = item.institutionId;
      }
    }
  }

  return (
    <main
      style={{
        flex: 1,
        minWidth: 0,
        boxSizing: 'border-box',
        padding: '28px 32px 32px',
        display: 'flex',
        flexWrap: 'wrap',
        gap: 28,
        alignItems: 'flex-start',
        alignContent: 'flex-start',
        fontFamily: 'Manrope, system-ui, sans-serif',
      }}
    >
      <section
        style={{
          flex: '999 1 560px',
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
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
              {t.t('nav.resumen')}
            </h1>
            <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--muted)' }}>{subtitle}</span>
          </div>
          {scopeSelector}
        </div>

        {!hasGuardias ? (
          <SolEmptyState
            paddingTop={48}
            art={emptyArt}
            title={t.t('empty.resTitle')}
            body={t.t('empty.resBody')}
            action={t.t('empty.loadGuardia')}
            onAction={onEmptyAction}
          />
        ) : (
          <>
            {rateWarnings}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'stretch' }}>
              <div
                style={{
                  flex: '1.25 1 300px',
                  minWidth: 0,
                  padding: 12,
                  borderRadius: 26,
                  background: 'var(--cell)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  zoom: 1.12,
                }}
              >
                {sunFigure}
              </div>

              <div
                style={{
                  flex: '1 1 270px',
                  minWidth: 0,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gridAutoRows: '1fr',
                  gap: 12,
                }}
              >
                {[
                  {
                    label: t.t('fin.heroAll'),
                    val: compactMoney(t, snap.generated),
                    sub: t.t('res.inMonths', { count: Math.max(1, monthsCount) }),
                  },
                  {
                    label: t.t('fin.statusCobrado').toUpperCase(),
                    val: compactMoney(t, snap.collected),
                    sub: t.t('res.pctOfGenerated', { pct: collectedPct }),
                  },
                  {
                    label: t.t('res.kpiGuardias').toUpperCase(),
                    val: nf.format(snap.guardiasCount),
                    sub: t.t('res.workedHours', { hours: nf.format(snap.hoursWorked) }),
                  },
                  {
                    label: t.t('res.avgTitle'),
                    val: compactMoney(t, avgPerMonth),
                    sub: t.t('res.perMonth'),
                  },
                ].map((card) => (
                  <div
                    key={card.label}
                    style={{
                      padding: 16,
                      borderRadius: 22,
                      background: 'var(--cell)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'center',
                      gap: 2,
                    }}
                  >
                    <span style={eyebrow}>{card.label}</span>
                    <b style={{ fontFamily: DISPLAY, fontSize: 25, letterSpacing: -0.8 }}>
                      {card.val}
                    </b>
                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>
                      {card.sub}
                    </span>
                  </div>
                ))}
              </div>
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
              <span style={eyebrow}>{t.t('res.byInstitution')}</span>
              {snap.byInstitution.length === 0 ? (
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>
                  {t.t('res.emptyInsts')}
                </span>
              ) : (
                snap.byInstitution.map((item) => {
                  const barPct =
                    maxInstAmount > 0 ? Math.round((item.amount / maxInstAmount) * 100) : 0;
                  const perShift = item.count > 0 ? Math.round(item.amount / item.count) : 0;
                  const isBestPay = item.institutionId === bestPayId;
                  return (
                    <div
                      key={item.institutionId}
                      style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: 14,
                          fontWeight: 800,
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span
                            style={{
                              width: 10,
                              height: 10,
                              borderRadius: '50%',
                              background: item.color,
                            }}
                          />
                          {item.name}
                        </span>
                        <span style={{ fontFamily: DISPLAY }}>{compactMoney(t, item.amount)}</span>
                      </div>
                      <span
                        style={{
                          height: 12,
                          borderRadius: 6,
                          background: 'var(--soft)',
                          overflow: 'hidden',
                          display: 'flex',
                        }}
                      >
                        <span
                          style={{
                            width: `${barPct}%`,
                            background: item.color,
                            borderRadius: 6,
                          }}
                        />
                      </span>
                      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>
                        {t.t('pdf.guardiasCount', { count: item.count })} ·{' '}
                        {t.t('res.perGuardia', { amount: t.money(perShift) })}
                        {isBestPay ? ` · ${t.t('res.bestPaying')}` : ''}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
            <ResumenStatisticsCard t={t} snap={snap} desktop />
          </>
        )}
      </section>

      <aside
        style={{
          flex: '1 1 300px',
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        {billingAlerts}
        {hasGuardias && revenueGoal && onSaveGoal && onRemoveGoal && (
          <RevenueGoalCard
            t={t}
            snapshot={revenueGoal}
            avgPerMonth={avgPerMonth}
            desktop
            onSave={onSaveGoal}
            onRemove={onRemoveGoal}
          />
        )}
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
          <span style={eyebrow}>{t.t('pdf.dayNight')}</span>
          <span
            style={{
              display: 'flex',
              height: 26,
              borderRadius: 13,
              overflow: 'hidden',
              gap: 3,
            }}
          >
            <span style={{ width: `${barDayWidth}%`, background: '#FFB27A' }} />
            <span style={{ flex: 1, background: 'var(--hero-bg)' }} />
          </span>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 13,
              fontWeight: 700,
              color: 'var(--ink-2)',
            }}
          >
            <span>{t.t('res.diurnasPct', { count: dayCount, pct: snap.dayPct })}</span>
            <span>{t.t('res.nocturnasPct', { count: nightCount, pct: nightPct })}</span>
          </div>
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
          <span style={eyebrow}>{t.t('res.bestMonthTitle')}</span>
          {bestMonth ? (
            <>
              <b style={{ fontFamily: DISPLAY, fontSize: 30, letterSpacing: -0.8 }}>
                {bestMonth.name}
              </b>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>
                {t.t('res.bestMonthSub', {
                  count: bestMonth.count,
                  amount: t.money(bestMonth.total),
                })}
              </span>
            </>
          ) : (
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>
              {t.t('res.bestMonthEmpty')}
            </span>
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
          <span style={eyebrow}>{t.t('res.agingTitle')}</span>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 13.5,
              fontWeight: 700,
            }}
          >
            <span>{t.t('res.agingOnTime')}</span>
            <b>{t.money(aging.onTime)}</b>
          </div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 13.5,
              fontWeight: 700,
            }}
          >
            <span>{t.t('res.aging1to30')}</span>
            <b>{t.money(aging.days1to30)}</b>
          </div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 13.5,
              fontWeight: 700,
            }}
          >
            <span>{t.t('res.agingOver30')}</span>
            <b>{t.money(aging.over30)}</b>
          </div>
        </div>
      </aside>
    </main>
  );
}
