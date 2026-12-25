import { type CSSProperties, type ReactNode } from 'react';
import type { Period } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { DISPLAY } from '../ui/sol';
import type { TeamMember, TeamShift } from './equiposClient';
import { memberColor, memberLabel, shiftsForMonth } from './equiposModel';
import { TeamSun } from './TeamSun';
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
