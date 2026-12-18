import { useId, useMemo, type CSSProperties } from 'react';
import { DISPLAY } from '../ui/sol';
import {
  SUN_CENTER,
  SUN_VIEW,
  avatarInk,
  layoutTeamSun,
  polar,
  type TeamSunMember,
} from './teamSunModel';

export type TeamSunCenter =
  { kind: 'mark' } | { kind: 'lock' } | { kind: 'count'; value: number; label: string };

export interface TeamSunProps {
  members: readonly TeamSunMember[];
  center: TeamSunCenter;
  /** Rendered size in px (the drawing is square). */
  size?: number;
  /** Accessible summary; the drawing is decorative without it. */
  label?: string;
  /** Background behind the core, so the corona reads on the hero card. */
  coreFill?: string;
  /** Slow orbit of the corona; off for static previews. */
  spin?: boolean;
  style?: CSSProperties;
}

const CRESCENT = 'M7.5 13.5 Q15 25 22.5 13.5 Q15 20 7.5 13.5 Z';

/**
 * The signature drawing of Equipos: the team's month as one sun. Members own
 * an arc of the corona with one ray per guardia, and their avatars orbit it.
 * Motion is CSS only and stops under prefers-reduced-motion.
 */
export function TeamSun({
  members,
  center,
  size = 260,
  label,
  coreFill = 'var(--hero-bg)',
  spin = true,
  style,
}: TeamSunProps) {
  const layout = useMemo(() => layoutTeamSun(members), [members]);
  const glowId = `sol-teamsun-glow-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const c = SUN_CENTER;

  return (
    <svg
      className="sol-teamsun"
      width={size}
      height={size}
      viewBox={`0 0 ${SUN_VIEW} ${SUN_VIEW}`}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ display: 'block', overflow: 'visible', ...style }}
    >
      <defs>
        <radialGradient id={glowId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FF7A1A" stopOpacity="0.55" />
          <stop offset="60%" stopColor="#FF7A1A" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#FF7A1A" stopOpacity="0" />
        </radialGradient>
      </defs>

      <circle className="sol-teamsun-glow" cx={c} cy={c} r={92} fill={`url(#${glowId})`} />
      <circle
        cx={c}
        cy={c}
        r={128}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.16}
        strokeWidth={1.2}
        strokeDasharray="2 7"
        strokeLinecap="round"
      />

      <g className={spin ? 'sol-teamsun-corona sol-teamsun-spin' : 'sol-teamsun-corona'}>
        {layout.rays.map((ray) => {
          const a = polar(ray.angle, ray.inner);
          const b = polar(ray.angle, ray.outer);
          return (
            <line
              key={ray.key}
              className="sol-teamsun-ray"
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={ray.color}
              strokeWidth={ray.ghost ? 2.5 : 5.5}
              strokeLinecap="round"
              strokeDasharray={ray.ghost ? '1 5' : undefined}
              strokeOpacity={ray.ghost ? 0.7 : 1}
              style={{ animationDelay: `${Math.min(ray.order * 28, 900)}ms` }}
            />
          );
        })}

        {layout.avatars.map(({ member, x, y }) => (
          <g key={member.id}>
            {member.onDuty && (
              <circle
                className="sol-teamsun-halo"
                cx={x}
                cy={y}
                r={20}
                fill="none"
                stroke={member.color}
                strokeWidth={3}
                style={{ transformOrigin: `${x}px ${y}px` }}
              />
            )}
            <g
              className={spin ? 'sol-teamsun-upright sol-teamsun-spin-rev' : 'sol-teamsun-upright'}
              style={{ transformOrigin: `${x}px ${y}px` }}
            >
              <circle cx={x} cy={y} r={19} fill={member.color} stroke={coreFill} strokeWidth={4} />
              <text
                x={x}
                y={y}
                dy="0.35em"
                textAnchor="middle"
                fontFamily={DISPLAY}
                fontWeight={800}
                fontSize={12.5}
                fill={member.ink ?? avatarInk(member.color)}
              >
                {member.initials}
              </text>
            </g>
          </g>
        ))}
      </g>

      <circle cx={c} cy={c} r={44} fill={coreFill} />
      <circle
        className="sol-teamsun-core"
        cx={c}
        cy={c}
        r={44}
        fill="none"
        stroke="#FF7A1A"
        strokeWidth={2}
        strokeOpacity={0.55}
      />
      {center.kind === 'mark' && (
        <g transform={`translate(${c - 27} ${c - 27}) scale(1.8)`}>
          <path d={CRESCENT} fill="#FF7A1A" />
        </g>
      )}
      {center.kind === 'lock' && (
        <g transform={`translate(${c - 22} ${c - 22})`}>
          <rect width={44} height={44} rx={15} fill="#FF7A1A" />
          <g
            transform="translate(10 10)"
            fill="none"
            stroke="#1D1B2C"
            strokeWidth={2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V8a4 4 0 0 1 8 0v3" />
          </g>
        </g>
      )}
      {center.kind === 'count' && (
        <>
          <text
            x={c}
            y={c - 2}
            textAnchor="middle"
            fontFamily={DISPLAY}
            fontWeight={800}
            fontSize={34}
            letterSpacing={-1}
            fill="#FF7A1A"
          >
            {center.value}
          </text>
          <text
            x={c}
            y={c + 18}
            textAnchor="middle"
            fontFamily="Manrope, sans-serif"
            fontWeight={800}
            fontSize={10}
            letterSpacing={1.2}
            fill="currentColor"
            fillOpacity={0.7}
          >
            {center.label.toUpperCase()}
          </text>
        </>
      )}
    </svg>
  );
}
