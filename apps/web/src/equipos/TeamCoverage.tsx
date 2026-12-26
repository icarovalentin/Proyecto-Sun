import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';
import type { Translator } from '@sun/i18n';
import { SolIcon } from '../components/Overlays';
import { useMonthSwipe } from '../calendar/useMonthSwipe';
import type { TeamProfession } from './equiposClient';
import { avatarInk } from './teamSunModel';
import { activeRoles, roleMarks, turnFill, type TurnCoverage } from './teamPlanning';

/** The team color and the ink that reads on it, for everything the calendar paints. */
export function coverStyle(color: string): CSSProperties {
  return { '--cover': color, '--on-cover': avatarInk(color) } as CSSProperties;
}

/** On a phone a day has room for three marks; what is missing goes first. */
const MAX_MARKS = 3;

function Half({
  coverage,
  marks,
  mine,
  past,
  quiet,
}: {
  coverage: TurnCoverage;
  marks: Map<string, string>;
  /** I work in this turn. */
  mine: boolean;
  past: boolean;
  /** Only the paint, without marks. */
  quiet: boolean;
}) {
  const fill = turnFill(coverage);
  const missing = coverage.roles.filter((r) => r.free > 0);
  const covered = coverage.roles.filter((r) => r.free === 0);
  const shown = new Set([...missing, ...covered].slice(0, MAX_MARKS).map((r) => r.role.id));
  return (
    <span
      className={`sol-cover-half is-${fill.state}${mine ? ' is-mine' : ''}${past ? ' is-past' : ''}`}
      style={{ '--fill': `${Math.round(fill.ratio * 100)}%` } as CSSProperties}
    >
      <span className="sol-cover-top">
        {fill.over > 0 ? (
          <span className="sol-cover-tag is-over">!</span>
        ) : (
          fill.extra > 0 && <span className="sol-cover-tag">+{fill.extra}</span>
        )}
        {fill.state === 'complete' && <SolIcon name="check" size={12} sw={3.4} />}
      </span>
      <span className={`sol-cover-marks${coverage.roles.length === 1 ? ' is-solo' : ''}`}>
        {(quiet || (past && fill.state === 'empty') ? [] : coverage.roles)
          .filter((r) => shown.has(r.role.id))
          .map((r) => (
            <span key={r.role.id} className={`sol-cover-mark${r.free > 0 ? ' is-missing' : ''}`}>
              {marks.get(r.role.id)}
              <span className="sol-cover-short">{r.free > 1 && r.free}</span>
              <span className="sol-cover-long">
                {` ${Math.min(r.shifts.length, r.need)}/${r.need}`}
              </span>
            </span>
          ))}
        {fill.state === 'people' && <span className="sol-cover-mark">{fill.people}</span>}
      </span>
    </span>
  );
}

/** A day of the team: each half is painted as its turn fills up, not by who is in it. */
export function TeamDayCell({
  dayNumber,
  coverage,
  marks,
  mine,
  isToday,
  isOutsideMonth,
  isHoliday,
  isPast,
  locked,
}: {
  dayNumber: number;
  coverage: readonly TurnCoverage[];
  marks: Map<string, string>;
  mine: ReadonlySet<TurnCoverage['turn']>;
  isToday: boolean;
  isOutsideMonth: boolean;
  isHoliday: boolean;
  isPast: boolean;
  locked: boolean;
}) {
  return (
    <span
      className={[
        'sol-cover',
        isToday && 'is-today',
        isOutsideMonth && 'is-out',
        isHoliday && 'is-holiday',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {coverage.map((c) => (
        <Half
          key={c.turn}
          coverage={c}
          marks={marks}
          mine={mine.has(c.turn)}
          past={isPast}
          quiet={isOutsideMonth}
        />
      ))}
      <span className="sol-cover-num">
        {dayNumber}
        {locked && !isOutsideMonth && <SolIcon name="lock" size={9} sw={2.8} />}
      </span>
    </span>
  );
}

export function CoverageLegend({
  t,
  roles,
  showMine,
}: {
  t: Translator;
  roles: readonly TeamProfession[];
  showMine: boolean;
}) {
  const active = activeRoles(roles);
  const marks = roleMarks(roles);
  return (
    <ul className="sol-cover-legend">
      {active.length > 0 && (
        <>
          <li>
            <span className="sol-cover-key is-complete">
              <SolIcon name="check" size={11} sw={3.4} />
            </span>
            {t.t('equipos.legendComplete')}
          </li>
          <li>
            <span className="sol-cover-key is-partial" />
            {t.t('equipos.legendPartial')}
          </li>
          <li>
            <span className="sol-cover-mark is-missing">{marks.get(active[0]!.id)}2</span>
            {t.t('equipos.legendMissing')}
          </li>
          <li>
            <span className="sol-cover-tag">+1</span>
            {t.t('equipos.legendExtra')}
          </li>
        </>
      )}
      {showMine && (
        <li>
          <span className="sol-cover-key is-mine" />
          {t.t('equipos.legendMine')}
        </li>
      )}
      {active.map((r) => (
        <li key={r.id}>
          <span className="sol-cover-mark is-key">{marks.get(r.id)}</span>
          {r.name}
        </li>
      ))}
    </ul>
  );
}

/** Sideways swipe over a part of the page; fields and what is inside them keep their own touch. */
export function SwipeArea({
  onSwipe,
  children,
  style,
}: {
  /** 1 is what comes next (finger to the left), -1 what came before. */
  onSwipe: (direction: -1 | 1) => void;
  children: ReactNode;
  style?: CSSProperties;
}) {
  const { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel } = useMonthSwipe(onSwipe);
  const handlers: HTMLAttributes<HTMLDivElement> = {
    onTouchStart: (event) => {
      const field = (event.target as Element).closest('input, select, textarea');
      if (!field) onTouchStart?.(event as Parameters<NonNullable<typeof onTouchStart>>[0]);
    },
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
  };
  return (
    <div {...handlers} style={{ touchAction: 'pan-y pinch-zoom', ...style }}>
      {children}
    </div>
  );
}
