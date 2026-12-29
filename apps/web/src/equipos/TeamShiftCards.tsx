import { crossesMidnight, type HHMM } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { IconMoon, IconSun } from '../components/Icons';
import { DISPLAY, SolIcon } from '../components/Overlays';
import { clashesWith, rangeOfShift, type BusySlot } from './clashes';
import { teamColor, type CalendarTeamShift } from './calendarTeamShifts';

/** My team guardias of one day, with the same card as the day's own guardias. Opens Equipos. */
export function TeamShiftCards({
  t,
  shifts,
  taken,
  onOpen,
}: {
  t: Translator;
  shifts: readonly CalendarTeamShift[];
  /** My personal guardias: the card says when one is at the same time. */
  taken: readonly BusySlot[];
  onOpen: () => void;
}) {
  return shifts.map((s) => {
    const clash = clashesWith([rangeOfShift(s)], taken)[0];
    return (
      <button
        key={s.id}
        type="button"
        data-team-shift={s.id}
        onClick={onOpen}
        style={{
          width: '100%',
          padding: '12px 14px',
          borderRadius: 20,
          border: 'none',
          background: 'var(--cell)',
          color: 'var(--ink)',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          textAlign: 'left',
          fontFamily: 'inherit',
          boxSizing: 'border-box',
        }}
      >
        <span
          style={{
            width: 34,
            height: 42,
            borderRadius: 9,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            border: '1.5px solid var(--line)',
            boxSizing: 'border-box',
            flexShrink: 0,
          }}
        >
          <span
            style={{
              flex: '1 1 0%',
              background: s.jornada === 'diurna' ? teamColor(s.teamColor) : undefined,
            }}
          />
          <span style={{ height: 1.5, background: 'var(--cell)' }} />
          <span
            style={{
              flex: '1 1 0%',
              background: s.jornada === 'nocturna' ? teamColor(s.teamColor) : undefined,
            }}
          />
        </span>
        <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <span style={{ fontSize: 14.5, fontWeight: 800, overflowWrap: 'anywhere' }}>
            {s.teamName}
          </span>
          <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
            {s.jornada === 'diurna' ? (
              <IconSun size={12} strokeWidth={2.4} />
            ) : (
              <IconMoon size={12} strokeWidth={2.4} />
            )}{' '}
            {`${t.t('nav.equipos')} · ${s.role} · ${s.start}–${s.end}`}
            {crossesMidnight(s.start as HHMM, s.end as HHMM) ? ` · ${t.t('guardia.nextDay')}` : ''}
          </span>
          {clash && (
            <span style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--bad-ink)' }}>
              {t.t('clash.tag', { place: clash.place })}. {t.t('clash.wayTeamMine')}
            </span>
          )}
        </span>
        <b style={{ ...DISPLAY, fontSize: 15, flexShrink: 0 }}>{t.money(s.amount)}</b>
        <SolIcon name="fwd" size={18} sw={2} color="var(--muted)" />
      </button>
    );
  });
}
