import type { Period } from '@sun/core';
import type { SunState } from '../data/store';
import {
  buildMonthGrid,
  calendarBandBackground,
  capitalize,
  monthSummary,
} from '../calendar/calendarModel';
import { defaultFinancePeriod, summarizeFinancePeriod } from '../finanzas/finanzasModel';
import type { SwipeTab } from '../navigation/screenSwipe';

export type PreviewData = {
  state: SunState;
  calendarPeriod: Period;
  institutionFilter: string | null;
};

/** Read-only projection: never mounts a route, subscribes, writes or initiates requests. */
export function ScreenSwipePreview({
  tab,
  label,
  data,
  unavailableLabel,
}: {
  tab: SwipeTab;
  label: string;
  data?: PreviewData;
  unavailableLabel?: string;
}) {
  const state = data?.state;
  if (!state?.ready || !data || tab === 'equipos' || tab === 'resumen' || tab === 'perfil') {
    return (
      <div className="sol-screen-preview-art" data-preview={tab} data-availability="placeholder">
        <strong>{label}</strong>
        {unavailableLabel && <small>{unavailableLabel}</small>}
        <div className="sol-screen-preview-teams">
          <div>
            <span />
            <span />
            <span />
          </div>
          <span />
          <span />
        </div>
      </div>
    );
  }
  if (tab === 'calendario') {
    const institutionsById = new Map(state.institutions.map((item) => [item.id, item]));
    const cells = buildMonthGrid({
      period: data.calendarPeriod,
      guardias: state.guardias,
      institutionsById,
      cobros: state.cobros,
      today: state.today,
      holidays: state.ratingContext.holidays,
      filterInstitutionId: data.institutionFilter,
    });
    const summary = monthSummary(data.calendarPeriod, state.guardias, data.institutionFilter);
    return (
      <div className="sol-screen-preview-art" data-preview={tab} data-availability="loaded">
        <strong>
          {capitalize(
            state.t.date(`${data.calendarPeriod}-01`, { month: 'long', year: 'numeric' }),
          )}
        </strong>
        <div>
          {state.t.t('cal.summaryCounts', { count: summary.count, hours: summary.hours })}{' '}
          {state.t.money(summary.total)}
        </div>
        <div className="sol-screen-preview-calendar">
          {cells.map((cell) =>
            cell.isOutsideMonth ? (
              <span key={cell.date} className="is-outside" />
            ) : (
              <span key={cell.date}>
                <small>{cell.dayNumber}</small>
                {cell.topInstitutions.length > 0 && (
                  <i style={{ background: calendarBandBackground(cell.topInstitutions) }} />
                )}
                {cell.bottomInstitutions.length > 0 && (
                  <i
                    style={{
                      background: calendarBandBackground(cell.bottomInstitutions, 'nocturna'),
                    }}
                  />
                )}
              </span>
            ),
          )}
        </div>
      </div>
    );
  }
  const period = defaultFinancePeriod(state.batches, state.today, 'finanzas');
  const summary = summarizeFinancePeriod(state.batches, period);
  return (
    <div className="sol-screen-preview-art" data-preview={tab} data-availability="loaded">
      <strong>{label}</strong>
      <div className="sol-screen-preview-finance">
        <div>{period}</div>
        <div>
          {state.t.t('fin.generado')} {state.t.money(summary.total)}
        </div>
        <div>
          {state.t.money(summary.collected)} / {state.t.money(summary.pending)}
        </div>
      </div>
    </div>
  );
}
