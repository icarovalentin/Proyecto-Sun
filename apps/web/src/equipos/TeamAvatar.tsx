import type { CSSProperties } from 'react';
import type { Translator } from '@sun/i18n';
import { DISPLAY } from '../ui/sol';
import type { TeamMember } from './equiposClient';
import { memberColor, memberLabel } from './equiposModel';
import { avatarInk, initialsOf } from './teamSunModel';

/**
 * A member's avatar: the same colored disc with initials that orbits the team sun,
 * so a person reads the same in the sun, the calendar, the swaps and the closing.
 */
export function TeamAvatar({
  memberId,
  members,
  currentUserId,
  t,
  size = 36,
  style,
}: {
  memberId: string;
  members: readonly TeamMember[];
  currentUserId: string | null;
  t: Translator;
  size?: number;
  style?: CSSProperties;
}) {
  const color = memberColor(memberId, members);
  const initials = initialsOf(memberLabel(memberId, members, currentUserId, t));
  return (
    <span
      aria-hidden="true"
      className="sol-teamavatar"
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        background: color,
        color: avatarInk(color),
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        fontFamily: DISPLAY,
        fontWeight: 800,
        fontSize: Math.round(size * 0.36),
        letterSpacing: -0.2,
        boxShadow: `0 0 0 3px var(--cell), 0 0 0 4.5px ${color}`,
        ...style,
      }}
    >
      {initials}
    </span>
  );
}

/**
 * A small sun with one ray per guardia, in the member's color. It shows a person's
 * share of the month at a glance next to their name.
 */
export function MemberRays({
  count,
  color,
  size = 30,
  max = 14,
}: {
  count: number;
  color: string;
  size?: number;
  max?: number;
}) {
  const rays = Math.min(Math.max(count, 0), max);
  const c = size / 2;
  const inner = size * 0.24;
  const outer = size * 0.47;
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      style={{ display: 'block', flexShrink: 0 }}
    >
      {rays === 0 ? (
        <circle
          cx={c}
          cy={c}
          r={outer - 2}
          fill="none"
          stroke={color}
          strokeOpacity={0.5}
          strokeWidth={1.5}
          strokeDasharray="1.5 3.5"
          strokeLinecap="round"
        />
      ) : (
        Array.from({ length: rays }, (_, i) => {
          const a = ((i / rays) * 360 - 90) * (Math.PI / 180);
          return (
            <line
              key={i}
              x1={c + inner * Math.cos(a)}
              y1={c + inner * Math.sin(a)}
              x2={c + outer * Math.cos(a)}
              y2={c + outer * Math.sin(a)}
              stroke={color}
              strokeWidth={2.2}
              strokeLinecap="round"
            />
          );
        })
      )}
      <circle cx={c} cy={c} r={size * 0.16} fill={color} />
    </svg>
  );
}

/** Two avatars with a curved arrow between them: who hands a guardia to whom. */
export function SwapPair({
  fromId,
  toId,
  members,
  currentUserId,
  t,
}: {
  fromId: string;
  toId: string;
  members: readonly TeamMember[];
  currentUserId: string | null;
  t: Translator;
}) {
  return (
    <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      <TeamAvatar
        memberId={fromId}
        members={members}
        currentUserId={currentUserId}
        t={t}
        size={32}
      />
      <svg width="34" height="20" viewBox="0 0 34 20" style={{ display: 'block' }}>
        <path
          d="M3 14 Q17 0 31 14"
          fill="none"
          stroke="var(--sol)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeDasharray="3 4"
          className="sol-teamswap-arc"
        />
        <path
          d="M26 13 L31 14 L30 9"
          fill="none"
          stroke="var(--sol)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <TeamAvatar memberId={toId} members={members} currentUserId={currentUserId} t={t} size={32} />
    </span>
  );
}
