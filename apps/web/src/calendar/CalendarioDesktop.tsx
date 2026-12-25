import type { ComponentProps, HTMLAttributes, ReactNode, Ref } from 'react';
import type { Amount, Batch, Institution, IsoDate, Period } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { MonthPicker } from './MonthPicker';
import {
  calendarBandBackground,
  calendarWeeks,
  type CalendarCell,
  type NextGuardiaInfo,
} from './calendarModel';
import { IconMoon, IconSun } from '../components/Icons';

/**
 * Desktop calendar, ported 1:1 from docs/visual-reference/html/15-escritorio.html
 * (AEscritorio.dc.html): same markup, inline styles and measures; colors use the theme tokens.
 * Since EX-31 the legend sits under the month and the day squares take the height of the window.
 */
const DISPLAY = "'Bricolage Grotesque', sans-serif";

/** On short windows the day number rises to stay in its half, and the pill leaves it room. */
const NUMBER_TOP = 'clamp(2px, calc(var(--cal-cell-h, 128px) / 4 - 13px), 7px)';
const NUMBER_GAP = 'clamp(0px, calc((118px - var(--cal-cell-h, 128px)) * 99), 36px)';

const pill = {
  height: 20,
  padding: '0px 7px',
  borderRadius: 10,
  background: 'var(--cell)',
  color: 'var(--ink)',
  fontSize: 11,
  fontWeight: 800,
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  minWidth: 0,
  maxWidth: '100%',
} as const;

export interface CalendarioDesktopProps {
  t: Translator;
  monthName: string;
  yearLabel: string;
  summary: {
    count: number;
    hours: number;
    total: Amount;
    rateWarning?: {
      hasWarning: boolean;
      maxRatio: number;
      tipoDia: string;
      rate: Amount;
      baseRate: Amount;
    };
  };
  weekdays: string[];
  cells: CalendarCell[];
  institutions: Institution[];
  filterInstitutionId: string | null;
  onFilter: (id: string | null) => void;
  onToday: () => void;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onSelectPeriod: (period: Period) => void;
  period: Period;
  onCell: (cell: CalendarCell) => void;
  gridRef: Ref<HTMLDivElement>;
  monthSwipe: HTMLAttributes<HTMLDivElement>;
  paintToggle?: ReactNode;
  paintGridProps?: HTMLAttributes<HTMLDivElement>;
  paintedDates?: readonly IsoDate[];
  paintMode?: boolean;
  gridDescribedBy?: string;
  cellProps: (cell: CalendarCell) => ComponentProps<'button'>;
  nextShift: NextGuardiaInfo | null;
  nextEyebrow: string;
  restAlert?: ReactNode;
  onNextShift: () => void;
  finance: { periodLabel: string; total: Amount; collected: Amount; pending: Amount; pct: number };
  openBatches: { batch: Batch; label: string; meta: string; overdue: boolean; color: string }[];
  onBatch: (b: Batch) => void;
  emptyNext: { title: string; sub: string; onClick: () => void };
  noDebts: string;
  children?: ReactNode;
}

export function CalendarioDesktop(p: CalendarioDesktopProps) {
  const { t } = p;
  const next = p.nextShift;
  const ring = (color: string, jornada: 'diurna' | 'nocturna') =>
    jornada === 'nocturna'
      ? `conic-gradient(${color} 0deg 105deg, rgba(255,255,255,0.12) 105deg 285deg, ${color} 285deg 360deg)`
      : `conic-gradient(rgba(255,255,255,0.12) 0deg 105deg, ${color} 105deg 285deg, rgba(255,255,255,0.12) 285deg 360deg)`;
  const deg = Math.round(p.finance.pct * 3.6);

  return (
    <main
      style={{
        flex: '999 1 640px',
        minWidth: 0,
        boxSizing: 'border-box',
        padding: '28px 32px 32px',
        display: 'flex',
        flexWrap: 'wrap',
        gap: 28,
        alignContent: 'flex-start',
      }}
    >
      <section
        data-cal-layout=""
        style={{
          flex: '999 1 560px',
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div
          className="sol-cal-desktop-top"
          data-cal-top=""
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
              className="sol-cal-desktop-title"
              style={{
                margin: 0,
                fontFamily: DISPLAY,
                fontWeight: 800,
                fontSize: 46,
                lineHeight: 1,
                letterSpacing: -1.6,
              }}
            >
              <MonthPicker
                month={p.monthName}
                period={p.period}
                year={p.yearLabel}
                t={t}
                onSelect={p.onSelectPeriod}
              />{' '}
              <span className="sol-cal-year">{p.yearLabel}</span>
            </h1>
            <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--muted)' }}>
              {t.t('cal.summaryCounts', { count: p.summary.count, hours: p.summary.hours })}{' '}
              <b style={{ color: 'var(--ink)' }}>{t.money(p.summary.total)}</b>{' '}
              {t.t('cal.projected')}
            </span>
          </div>
          <div
            className="sol-cal-desktop-nav"
            style={{ display: 'flex', gap: 8, alignItems: 'center' }}
          >
            <button
              type="button"
              onClick={p.onToday}
              style={{
                height: 40,
                padding: '0 16px',
                borderRadius: 20,
                border: '1.5px solid var(--line)',
                background: 'transparent',
                font: '700 13px var(--font-body)',
                color: 'var(--ink)',
              }}
            >
              {t.t('cal.hoy')}
            </button>
            {(
              [
                ['prev', t.t('cal.prevMonth'), p.onPrevMonth, 'M15 6l-6 6 6 6'],
                ['next', t.t('cal.nextMonth'), p.onNextMonth, 'M9 6l6 6-6 6'],
              ] as const
            ).map(([key, label, onClick, path]) => (
              <button
                key={key}
                type="button"
                aria-label={label}
                title={label}
                onClick={onClick}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: '50%',
                  border: 'none',
                  background: 'var(--soft)',
                  color: 'var(--ink)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d={path} />
                </svg>
              </button>
            ))}
          </div>
        </div>

        <div
          aria-hidden="true"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(7, minmax(0px, 1fr))',
            gap: 6,
            fontSize: 11.5,
            fontWeight: 800,
            color: 'var(--muted)',
            letterSpacing: 0.8,
            padding: '0px 4px',
          }}
        >
          {p.weekdays.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>

        <div
          ref={p.gridRef}
          {...p.monthSwipe}
          {...p.paintGridProps}
          className="sol-cal-desktop-grid"
          role="grid"
          tabIndex={-1}
          data-guest-migration-focus="calendario"
          aria-label={`${p.monthName} ${p.yearLabel}`}
          aria-multiselectable={p.paintMode || undefined}
          aria-describedby={p.gridDescribedBy}
          style={{
            ...p.monthSwipe.style,
            ...p.paintGridProps?.style,
            display: 'grid',
            gap: 6,
          }}
        >
          {calendarWeeks(p.cells).map((week) => (
            <div
              key={week[0]!.date}
              role="row"
              style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}
            >
              {week.map((c) => {
                // Days of the previous and next month stay as blank squares (EX-16).
                if (c.isOutsideMonth) {
                  return (
                    <div
                      key={c.date}
                      role="gridcell"
                      aria-hidden="true"
                      data-blank-day=""
                      style={{ height: 'var(--cal-cell-h, 128px)' }}
                    />
                  );
                }
                const hasD = c.topInstitutions.length > 0;
                const hasN = c.bottomInstitutions.length > 0;
                const holiday = !c.isOutsideMonth && Boolean(c.holidayName);
                const isPainted = Boolean(p.paintedDates?.includes(c.date));
                const extraCellProps = p.cellProps(c);
                return (
                  <button
                    key={c.date}
                    type="button"
                    onClick={() => p.onCell(c)}
                    {...extraCellProps}
                    aria-selected={p.paintMode ? isPainted : extraCellProps['aria-selected']}
                    aria-pressed={p.paintMode ? isPainted : extraCellProps['aria-pressed']}
                    style={{
                      position: 'relative',
                      height: 'var(--cal-cell-h, 128px)',
                      borderRadius: 16,
                      overflow: 'hidden',
                      display: 'flex',
                      flexDirection: 'column',
                      boxSizing: 'border-box',
                      border: isPainted
                        ? '2.5px solid var(--ink)'
                        : c.isToday
                          ? '2px solid var(--ink)'
                          : '1.5px solid var(--line)',
                      boxShadow: isPainted ? 'inset 0 0 0 2px var(--sol)' : undefined,
                      background: 'var(--cell)',
                      padding: 0,
                      font: 'inherit',
                      textAlign: 'left',
                      width: '100%',
                    }}
                  >
                    <div
                      style={{
                        flex: 1,
                        width: '100%',
                        background: calendarBandBackground(c.topInstitutions),
                        display: 'flex',
                        alignItems: 'flex-end',
                        justifyContent: 'flex-end',
                        padding: `0px 8px 6px ${NUMBER_GAP}`,
                        boxSizing: 'border-box',
                      }}
                    >
                      {hasD && (
                        <span className="sol-cal-shift-pill" style={pill}>
                          <svg
                            width="11"
                            height="11"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.8"
                            strokeLinecap="round"
                            aria-hidden="true"
                          >
                            <circle cx="12" cy="12" r="4" />
                            <path d="M12 2v2M12 20v2M2 12h2M20 12h2" />
                          </svg>
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {c.topLabel ?? c.topInstitutions[0]?.name}
                          </span>
                          {c.topInstitutions.length > 1 && (
                            <span style={{ flexShrink: 0 }}>+{c.topInstitutions.length - 1}</span>
                          )}
                        </span>
                      )}
                    </div>
                    <div
                      style={{
                        height: 2,
                        width: '100%',
                        background: hasD || hasN ? 'var(--cell)' : 'var(--line)',
                      }}
                    />
                    <div
                      style={{
                        flex: 1,
                        width: '100%',
                        background: calendarBandBackground(c.bottomInstitutions, 'nocturna'),
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'flex-end',
                        padding: '0px 8px 0px 0px',
                        boxSizing: 'border-box',
                      }}
                    >
                      {hasN && (
                        <span className="sol-cal-shift-pill" style={pill}>
                          <svg
                            width="10"
                            height="10"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
                          </svg>
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {c.bottomLabel ?? c.bottomInstitutions[0]?.name}
                          </span>
                          {c.bottomInstitutions.length > 1 && (
                            <span style={{ flexShrink: 0 }}>
                              +{c.bottomInstitutions.length - 1}
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                    <span
                      style={{
                        position: 'absolute',
                        top: NUMBER_TOP,
                        left: 7,
                        minWidth: 26,
                        height: 26,
                        padding: '0px 6px',
                        boxSizing: 'border-box',
                        borderRadius: 13,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 14,
                        fontWeight: c.isToday || holiday ? 800 : 700,
                        color: c.isToday ? 'var(--bg)' : holiday ? 'var(--sol-ink)' : 'var(--ink)',
                        background: c.isToday ? 'var(--ink)' : 'var(--cell)',
                      }}
                    >
                      {c.dayNumber}
                    </span>
                    {c.locked && (
                      <span
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          bottom: 6,
                          left: 8,
                          color: 'var(--ink)',
                          background: 'var(--cell)',
                          width: 18,
                          height: 18,
                          borderRadius: '50%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <svg
                          width="11"
                          height="11"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <rect x="5" y="11" width="14" height="10" rx="2" />
                          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                        </svg>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div
          data-cal-below=""
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 16,
            fontSize: 12,
            fontWeight: 700,
            color: 'var(--muted)',
          }}
        >
          {[true, false].map((top) => (
            <span key={String(top)} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {top ? <IconSun size={13} /> : <IconMoon size={13} />}
              <span
                style={{
                  width: 14,
                  height: 16,
                  borderRadius: 4,
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 1.5,
                  border: '1.5px solid var(--muted)',
                  boxSizing: 'border-box',
                }}
              >
                <span style={{ flex: 1, background: top ? 'var(--muted)' : undefined }} />
                <span style={{ flex: 1, background: top ? undefined : 'var(--muted)' }} />
              </span>
              {top
                ? t.t('cal.legendDay', { times: '07–19' })
                : t.t('cal.legendNight', { times: '19–07' })}
            </span>
          ))}
          {p.institutions.map((inst) => {
            const active = p.filterInstitutionId === inst.id;
            const dimmed = p.filterInstitutionId !== null && !active;
            return (
              <button
                key={inst.id}
                type="button"
                aria-pressed={active}
                onClick={() => p.onFilter(active ? null : inst.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: 0,
                  border: 'none',
                  background: 'transparent',
                  font: 'inherit',
                  color: active ? 'var(--ink)' : 'inherit',
                  opacity: dimmed ? 0.45 : 1,
                }}
              >
                <span
                  style={{ width: 9, height: 9, borderRadius: '50%', background: inst.color }}
                />
                {inst.name}
              </button>
            );
          })}
          <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <b style={{ color: 'var(--sol-ink)' }}>8</b>
            {t.t('cal.legendHoliday')}
          </span>
          {p.paintToggle}
        </div>
        {p.summary.rateWarning && p.summary.rateWarning.hasWarning && (
          <div
            data-cal-notices=""
            role="alert"
            aria-live="polite"
            style={{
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
              {t.t('cal.rateWarning', {
                tipoDia: t.t(`tipoDia.${p.summary.rateWarning.tipoDia}`),
                rate: t.money(p.summary.rateWarning.rate),
                baseRate: t.money(p.summary.rateWarning.baseRate),
                ratio: p.summary.rateWarning.maxRatio.toFixed(1),
              })}
            </span>
          </div>
        )}
        {p.children}
      </section>

      <section
        className="sol-cal-desktop-rail"
        style={{
          flex: '1 1 300px',
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        {next ? (
          <button
            type="button"
            onClick={p.onNextShift}
            style={{
              padding: 18,
              borderRadius: 26,
              background: 'var(--hero-bg)',
              color: '#F6F1E7',
              display: 'flex',
              alignItems: 'center',
              gap: 16,
              border: 'none',
              font: 'inherit',
              textAlign: 'left',
            }}
          >
            <div style={{ position: 'relative', width: 88, height: 88, flexShrink: 0 }}>
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: '50%',
                  background: ring(next.institution?.color ?? '#FF7A1A', next.guardia.jornada),
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  inset: 10,
                  borderRadius: '50%',
                  background: 'var(--hero-bg)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontFamily: DISPLAY,
                  fontSize: 19,
                  fontWeight: 800,
                }}
              >
                {t.t('guardia.hours', { hours: next.guardia.hours })}
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
              <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.3, color: '#FFB27A' }}>
                {p.nextEyebrow}
              </span>
              <span style={{ fontFamily: DISPLAY, fontSize: 21, fontWeight: 700 }}>
                {`${t.t(`jornada.${next.guardia.jornada}`)} ${next.guardia.start.slice(0, 2)} → ${next.guardia.end.slice(0, 2)}`}
              </span>
              <span
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 13,
                  fontWeight: 600,
                  color: '#D9D3E6',
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: next.institution?.color ?? '#FF7A1A',
                  }}
                />
                {next.institution?.name ?? ''}
              </span>
              <span style={{ fontFamily: DISPLAY, fontSize: 19, fontWeight: 800 }}>
                {t.money(next.guardia.amount)}
              </span>
            </div>
          </button>
        ) : (
          <button
            type="button"
            onClick={p.emptyNext.onClick}
            style={{
              padding: 18,
              borderRadius: 26,
              background: 'var(--hero-bg)',
              color: '#F6F1E7',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: 4,
              border: 'none',
              font: 'inherit',
              textAlign: 'left',
            }}
          >
            <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.3, color: '#FFB27A' }}>
              {p.emptyNext.title}
            </span>
            <span style={{ fontSize: 13, fontWeight: 600, color: '#D9D3E6' }}>
              {p.emptyNext.sub}
            </span>
          </button>
        )}

        {p.restAlert}

        <div
          style={{
            padding: '18px 16px',
            borderRadius: 26,
            background: 'var(--cell)',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div style={{ position: 'relative', width: 80, height: 80, flexShrink: 0 }}>
            <div
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: '50%',
                background:
                  p.finance.total > 0
                    ? `conic-gradient(var(--ok) 0deg ${deg}deg, #FF7A1A ${deg}deg 360deg)`
                    : 'conic-gradient(var(--track) 0deg 360deg)',
              }}
            />
            <div
              style={{
                position: 'absolute',
                inset: 12,
                borderRadius: '50%',
                background: 'var(--cell)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: DISPLAY,
                fontSize: 18,
                fontWeight: 800,
              }}
            >
              {p.finance.pct}%
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, flex: 1 }}>
            <span
              style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.2, color: 'var(--muted)' }}
            >
              {p.finance.periodLabel}
            </span>
            <span style={{ fontFamily: DISPLAY, fontSize: 22, fontWeight: 800 }}>
              {t.money(p.finance.total)}
            </span>
            {(
              [
                ['var(--ok)', t.t('cal.cobrado'), p.finance.collected],
                ['#FF7A1A', t.t('cal.pendiente'), p.finance.pending],
              ] as const
            ).map(([color, label, amount]) => (
              <span
                key={label}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  columnGap: 4,
                  fontSize: 12.5,
                  fontWeight: 700,
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: color }} />
                  {label}
                </span>
                {t.money(amount)}
              </span>
            ))}
          </div>
        </div>

        <div
          style={{
            padding: 16,
            borderRadius: 26,
            background: 'var(--cell)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <h2
            style={{
              margin: '0px 0px 4px 4px',
              fontFamily: DISPLAY,
              fontSize: 18,
              fontWeight: 800,
            }}
          >
            {t.t('cal.porCobrar')}
          </h2>
          {p.openBatches.length === 0 && (
            <span
              style={{ margin: '0 4px', fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}
            >
              {p.noDebts}
            </span>
          )}
          {p.openBatches.map((o) => (
            <a
              key={o.batch.key}
              href="#/lote"
              onClick={(e) => {
                e.preventDefault();
                p.onBatch(o.batch);
              }}
              style={{
                minHeight: 56,
                padding: '8px 10px',
                borderRadius: 16,
                background: 'var(--bg)',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                textDecoration: 'none',
                color: 'var(--ink)',
                boxSizing: 'border-box',
              }}
            >
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: '50%',
                  background: o.color,
                  flexShrink: 0,
                }}
              />
              <span style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <b style={{ fontSize: 13.5 }}>{o.label}</b>
                <span
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: o.overdue ? 'var(--bad-ink)' : 'var(--muted)',
                  }}
                >
                  {o.meta}
                </span>
              </span>
              <b style={{ fontFamily: DISPLAY, fontSize: 15 }}>{t.money(o.batch.total)}</b>
            </a>
          ))}
        </div>
      </section>
    </main>
  );
}
