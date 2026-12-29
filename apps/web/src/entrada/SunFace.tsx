import { memo } from 'react';

const RAYS = Array.from({ length: 12 }, (_, i) => i * 30);

/**
 * Sun's mark as a character, centred on 0,0 of its SVG: rays, the orange face of the day and the
 * paper face of the night. `--day` (0 to 1) blends them and `.ent-smile` follows the finger.
 */
export const SunFace = memo(function SunFace() {
  return (
    <g className="ent-face">
      <g className="ent-rays">
        {RAYS.map((deg) => (
          <g key={deg} transform={`rotate(${deg})`}>
            <rect className="ent-ray" x="-4" y="-88" width="8" height="24" rx="4" />
          </g>
        ))}
      </g>
      <circle r="52" fill="#F6F1E7" />
      <circle className="ent-day" r="52" fill="#FF7A1A" />
      <g className="ent-smile">
        <path d="M-28 -5.6 Q0 37.4 28 -5.6 Q0 18.7 -28 -5.6 Z" fill="#FF7A1A" />
        <path className="ent-day" d="M-28 -5.6 Q0 37.4 28 -5.6 Q0 18.7 -28 -5.6 Z" fill="#1D1B2C" />
      </g>
    </g>
  );
});

const STARS = [
  [8, 12, 3],
  [22, 30, 2],
  [15, 55, 2],
  [36, 9, 2],
  [61, 14, 3],
  [79, 27, 2],
  [91, 10, 2],
  [87, 48, 3],
  [70, 62, 2],
  [6, 78, 2],
  [94, 74, 2],
  [48, 70, 2],
] as const;

/** Both skies, one over the other: only opacity changes, which slow phones move well. */
export const Sky = memo(function Sky() {
  return (
    <div className="ent-sky" aria-hidden="true">
      <div className="ent-stars">
        {STARS.map(([x, y, size], i) => (
          <i
            key={x}
            style={{
              left: `${x}%`,
              top: `${y}%`,
              width: size,
              height: size,
              animationDelay: `${(i % 4) * -1.1}s`,
            }}
          />
        ))}
      </div>
      <div className="ent-sky-day" />
    </div>
  );
});
