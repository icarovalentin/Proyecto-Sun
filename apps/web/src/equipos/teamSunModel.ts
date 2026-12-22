/**
 * "Sol del equipo": the team's month drawn as one sun. Each member owns an arc
 * of the corona; inside it there is one ray per guardia, and the member's
 * avatar orbits at the middle of that arc. Pure geometry, so it is testable.
 */
export const SUN_VIEW = 300;
export const SUN_CENTER = SUN_VIEW / 2;
const RAY_INNER = 52;
const RAY_MIN = 16;
const RAY_MAX = 58;
const MAX_RAYS_PER_MEMBER = 14;
const GAP_DEG = 8;
export const ORBIT_RADIUS = 128;

export interface TeamSunMember {
  id: string;
  initials: string;
  color: string;
  /** Guardias in the period shown. */
  count: number;
  /** On duty right now. */
  onDuty?: boolean;
  /** Text color on the avatar (dark ink on light member colors). */
  ink?: string;
}

export interface TeamSunRay {
  key: string;
  memberId: string;
  color: string;
  /** Degrees, 0 = up, clockwise. */
  angle: number;
  inner: number;
  outer: number;
  /** True for the dashed placeholder of a member with no guardias. */
  ghost: boolean;
  /** Order used to stagger the entrance animation. */
  order: number;
}

export interface TeamSunAvatar {
  member: TeamSunMember;
  angle: number;
  x: number;
  y: number;
}

export interface TeamSunLayout {
  rays: TeamSunRay[];
  avatars: TeamSunAvatar[];
  total: number;
}

export function polar(angleDeg: number, radius: number): { x: number; y: number } {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: Math.round((SUN_CENTER + radius * Math.cos(rad)) * 100) / 100,
    y: Math.round((SUN_CENTER + radius * Math.sin(rad)) * 100) / 100,
  };
}

export function layoutTeamSun(members: readonly TeamSunMember[]): TeamSunLayout {
  const n = members.length;
  const total = members.reduce((sum, m) => sum + Math.max(0, m.count), 0);
  if (n === 0) return { rays: [], avatars: [], total };
  const arc = 360 / n;
  const usable = Math.max(arc - (n > 1 ? GAP_DEG : 0), 6);
  const maxCount = Math.max(1, ...members.map((m) => m.count));
  const rays: TeamSunRay[] = [];
  const avatars: TeamSunAvatar[] = [];
  let order = 0;

  members.forEach((member, mi) => {
    const mid = mi * arc;
    const start = mid - usable / 2;
    const count = Math.max(0, Math.floor(member.count));
    const shown = count === 0 ? 2 : Math.min(count, MAX_RAYS_PER_MEMBER);
    const strength = count / maxCount;
    for (let i = 0; i < shown; i++) {
      const angle = shown === 1 ? mid : start + (usable * (i + 0.5)) / shown;
      // A gentle crown: rays near the middle of the arc reach a bit further.
      const centered = shown === 1 ? 1 : 1 - Math.abs(i - (shown - 1) / 2) / shown;
      const length =
        count === 0
          ? RAY_MIN * 0.7
          : RAY_MIN + (RAY_MAX - RAY_MIN) * (0.45 * strength + 0.55 * strength * centered);
      rays.push({
        key: `${member.id}-${i}`,
        memberId: member.id,
        color: member.color,
        angle: Math.round(angle * 100) / 100,
        inner: RAY_INNER,
        outer: Math.round((RAY_INNER + length) * 100) / 100,
        ghost: count === 0,
        order: order++,
      });
    }
    const p = polar(mid, ORBIT_RADIUS);
    avatars.push({ member, angle: mid, x: p.x, y: p.y });
  });

  return { rays, avatars, total };
}

/** Up to two initials from a display label ("Ana Ruiz" → "AR", "Vos" → "VO"). */
export function initialsOf(label: string): string {
  const words = label
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '·';
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return (words[0]![0]! + words[words.length - 1]![0]!).toUpperCase();
}

/** Dark ink reads better than white on the orange member color. */
export function avatarInk(color: string): string {
  return color.toUpperCase() === '#FF7A1A' ? '#1D1B2C' : '#FFFFFF';
}
