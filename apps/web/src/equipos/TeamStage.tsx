import { useMemo, type CSSProperties, type ReactNode } from 'react';
import type { Period } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { capitalize } from '../calendar/calendarModel';
import { DISPLAY } from '../ui/sol';
import type { TeamMember, TeamRole, TeamShift } from './equiposClient';
import { memberColor, memberLabel, shiftsForMonth } from './equiposModel';
import { TeamSun, type TeamSunCenter } from './TeamSun';
import { avatarInk, initialsOf, type TeamSunMember } from './teamSunModel';

/** Fixed star positions (percent of the stage) so the sky never jumps between renders. */
const STARS: ReadonlyArray<[number, number, number, number]> = [
  [8, 14, 1.6, 0],
  [18, 72, 1.2, 1.1],
  [27, 30, 2, 2.3],
  [41, 88, 1.3, 0.6],
  [63, 10, 1.4, 1.7],
  [74, 64, 2, 0.3],
  [86, 26, 1.2, 2.8],
  [92, 82, 1.6, 1.4],
  [52, 50, 1, 3.1],
  [12, 46, 1, 2],
];

export function TeamStage({
  children,
  minHeight,
  style,
  label,
}: {
  children: ReactNode;
  minHeight?: number;
  style?: CSSProperties;
  label?: string;
}) {
  return (
    <section
      className="sol-teamstage"
      aria-label={label}
      style={{
        position: 'relative',
        overflow: 'hidden',
        borderRadius: 32,
        background: 'var(--hero-bg)',
        color: '#F4EFE6',
        minHeight,
        flexShrink: 0,
        ...style,
      }}
    >
      <span aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
        {STARS.map(([x, y, r, delay]) => (
          <span
            key={`${x}-${y}`}
            className="sol-teamstage-star"
            style={{
              position: 'absolute',
              left: `${x}%`,
              top: `${y}%`,
              width: r * 2,
              height: r * 2,
              borderRadius: '50%',
              background: '#F4EFE6',
              animationDelay: `${delay}s`,
            }}
          />
        ))}
      </span>
      <div style={{ position: 'relative' }}>{children}</div>
    </section>
  );
}

const SAMPLE: TeamSunMember[] = [
  { id: 's1', initials: 'MR', color: '#0F9D8A', count: 6, onDuty: true },
  { id: 's2', initials: 'JA', color: '#D6336C', count: 4 },
  { id: 's3', initials: 'CB', color: '#2F6FED', count: 5 },
  { id: 's4', initials: 'LG', color: '#FF7A1A', count: 3 },
];

/** The locked teaser: a sample team orbiting a locked sun. */
export function TeamSunTeaser({
  size = 270,
  style,
}: {
  size?: number;
  /** Replaces the phone margins (the desktop layout puts it in its own column). */
  style?: CSSProperties;
}) {
  return (
    <TeamStage minHeight={300} style={style ?? { margin: '16px 16px 0px' }}>
      <div
        aria-hidden="true"
        style={{ display: 'flex', justifyContent: 'center', padding: '16px 0px 14px' }}
      >
        <TeamSun members={SAMPLE} center={{ kind: 'lock' }} size={size} />
      </div>
    </TeamStage>
  );
}

const SEED: TeamSunMember[] = [
  { id: 'e1', initials: '+', color: 'rgba(244, 239, 230, 0.4)', count: 0, ink: '#1D1B2C' },
  { id: 'e2', initials: '+', color: 'rgba(244, 239, 230, 0.4)', count: 0, ink: '#1D1B2C' },
  { id: 'e3', initials: '+', color: 'rgba(244, 239, 230, 0.4)', count: 0, ink: '#1D1B2C' },
];

/** No team yet: an empty sun waiting for its first colleagues. */
export function TeamSunSeed({
  title,
  body,
  children,
}: {
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <TeamStage>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
        <div aria-hidden="true" style={{ padding: '18px 0px 0px' }}>
          <TeamSun members={SEED} center={{ kind: 'mark' }} size={220} />
        </div>
        <div
          style={{
            padding: '6px 22px 22px',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            width: '100%',
            boxSizing: 'border-box',
          }}
        >
          <h2
            style={{
              margin: 0,
              fontFamily: DISPLAY,
              fontSize: 24,
              fontWeight: 800,
              letterSpacing: -0.6,
              textAlign: 'center',
            }}
          >
            {title}
          </h2>
          <p
            style={{
              margin: 0,
              fontSize: 14,
              fontWeight: 600,
              lineHeight: 1.5,
              textAlign: 'center',
              color: 'rgba(244, 239, 230, 0.78)',
            }}
          >
            {body}
          </p>
          {children}
        </div>
      </div>
    </TeamStage>
  );
}

/** Builds the sun members for a month: active members, plus anyone who still has guardias. */
export function teamSunMembers({
  members,
  shifts,
  period,
  currentUserId,
  t,
  nowMs,
}: {
  members: readonly TeamMember[];
  shifts: readonly TeamShift[];
  period: Period;
  currentUserId: string | null;
  t: Translator;
  nowMs: number;
}): TeamSunMember[] {
  const month = shiftsForMonth(shifts, period);
  const counts = new Map<string, number>();
  for (const sh of month) counts.set(sh.memberId, (counts.get(sh.memberId) ?? 0) + 1);
  const onDuty = new Set(
    shifts
      .filter((sh) => Date.parse(sh.startsAt) <= nowMs && nowMs < Date.parse(sh.endsAt))
      .map((sh) => sh.memberId),
  );
  return members
    .filter((m) => !m.removedAt || (counts.get(m.id) ?? 0) > 0)
    .map((m) => {
      const color = memberColor(m.id, members);
      return {
        id: m.id,
        initials: initialsOf(memberLabel(m.id, members, currentUserId, t)),
        color,
        ink: avatarInk(color),
        count: counts.get(m.id) ?? 0,
        onDuty: onDuty.has(m.id),
      };
    });
}

/** The active team's header: name, role, the month's sun and who is on duty now. */
export function TeamHeroCard({
  t,
  teamName,
  role,
  period,
  members,
  shifts,
  currentUserId,
  nowMs,
  sunSize = 250,
}: {
  t: Translator;
  teamName: string;
  role: TeamRole;
  period: Period;
  members: readonly TeamMember[];
  shifts: readonly TeamShift[];
  currentUserId: string | null;
  nowMs: number;
  /** 250 on the phone; the desktop column shows it larger (approved desktop layout). */
  sunSize?: number;
}) {
  const sunMembers = useMemo(
    () => teamSunMembers({ members, shifts, period, currentUserId, t, nowMs }),
    [members, shifts, period, currentUserId, t, nowMs],
  );
  const total = sunMembers.reduce((sum, m) => sum + m.count, 0);
  const monthName = capitalize(t.date(`${period}-01`, { month: 'long' }));
  const onDuty = sunMembers.filter((m) => m.onDuty);
  const onDutyNames = onDuty.map((m) => memberLabel(m.id, members, currentUserId, t)).join(', ');
  const center: TeamSunCenter = { kind: 'count', value: total, label: t.t('equipos.sunGuardias') };
  const summary = t.t('equipos.sunLabel', {
    month: monthName,
    total,
    members: sunMembers
      .map((m) =>
        t.t('equipos.sunMemberCount', {
          name: memberLabel(m.id, members, currentUserId, t),
          count: m.count,
        }),
      )
      .join(', '),
  });

  return (
    <TeamStage label={teamName}>
      <div style={{ padding: '18px 20px 0px', display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ flex: '1 1 0%', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <span
            style={{
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: 1.2,
              color: 'var(--sol-soft)',
            }}
          >
            {t.t('equipos.sunEyebrow', { month: monthName.toUpperCase() })}
          </span>
          <strong
            style={{
              fontFamily: DISPLAY,
              fontSize: 24,
              fontWeight: 800,
              letterSpacing: -0.6,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {teamName}
          </strong>
        </div>
        <span
          style={{
            height: 26,
            padding: '0px 10px',
            borderRadius: 13,
            background: role === 'admin' ? '#FF7A1A' : 'rgba(244, 239, 230, 0.14)',
            color: role === 'admin' ? '#1D1B2C' : '#F4EFE6',
            fontSize: 11.5,
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            flexShrink: 0,
          }}
        >
          {t.t(role === 'admin' ? 'equipos.roleAdmin' : 'equipos.roleMember')}
        </span>
      </div>

      <div style={{ display: 'flex', justifyContent: 'center', padding: '6px 0px 4px' }}>
        <TeamSun members={sunMembers} center={center} size={sunSize} label={summary} />
      </div>

      <div
        role="status"
        style={{
          margin: '0px 16px',
          minHeight: 40,
          padding: '8px 14px',
          borderRadius: 20,
          background: onDuty.length > 0 ? 'rgba(15, 157, 138, 0.22)' : 'rgba(244, 239, 230, 0.08)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          fontSize: 13,
          fontWeight: 700,
          boxSizing: 'border-box',
        }}
      >
        <span
          aria-hidden="true"
          className={onDuty.length > 0 ? 'sol-teamstage-live' : undefined}
          style={{
            width: 10,
            height: 10,
            borderRadius: '50%',
            background: onDuty.length > 0 ? '#2BD4B8' : 'rgba(244, 239, 230, 0.4)',
            flexShrink: 0,
          }}
        />
        <span>
          {onDuty.length > 0
            ? t.t('equipos.onDutyNow', { name: onDutyNames })
            : t.t('equipos.nobodyOnDuty')}
        </span>
      </div>

      <ul
        aria-label={t.t('equipos.sunLegend')}
        style={{
          listStyle: 'none',
          margin: 0,
          padding: '12px 16px 18px',
          display: 'flex',
          flexWrap: 'wrap',
          gap: 6,
        }}
      >
        {sunMembers.map((m) => (
          <li
            key={m.id}
            style={{
              height: 30,
              padding: '0px 10px 0px 6px',
              borderRadius: 15,
              background: 'rgba(244, 239, 230, 0.08)',
              display: 'flex',
              alignItems: 'center',
              gap: 7,
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            <span
              aria-hidden="true"
              style={{ width: 18, height: 18, borderRadius: '50%', background: m.color }}
            />
            <span>{memberLabel(m.id, members, currentUserId, t)}</span>
            <b style={{ color: 'var(--sol-soft)' }}>{m.count}</b>
          </li>
        ))}
      </ul>
    </TeamStage>
  );
}

/** Invitation landing: the team's sun with a new seat lighting up for you. */
export function InviteStage({ youLabel }: { youLabel: string }) {
  const members: TeamSunMember[] = [
    ...SAMPLE.slice(0, 3).map((m) => ({ ...m, onDuty: false })),
    { id: 'you', initials: initialsOf(youLabel), color: '#FF7A1A', count: 0, onDuty: true },
  ];
  return (
    <div aria-hidden="true" style={{ display: 'flex', justifyContent: 'center' }}>
      <TeamSun members={members} center={{ kind: 'mark' }} size={200} />
    </div>
  );
}

export type { TeamSunMember };
