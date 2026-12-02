import type { CSSProperties, ReactNode } from 'react';

/** Shared literals copied from docs/visual-reference/html (Solsticio). */
export const DISPLAY = "'Bricolage Grotesque', sans-serif";

export const eyebrow: CSSProperties = {
  fontSize: 11,
  fontWeight: 800,
  letterSpacing: 1.2,
  color: 'var(--muted)',
};

export const circleBtn: CSSProperties = {
  width: 44,
  height: 44,
  borderRadius: '50%',
  background: 'var(--soft)',
  color: 'var(--ink)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  textDecoration: 'none',
  border: 'none',
  padding: 0,
  flexShrink: 0,
};

/** Text field as in 09-editar-institucion.html (50 px, radius 16, 1.5 px line border). */
export const field: CSSProperties = {
  height: 50,
  borderRadius: 16,
  border: '1.5px solid var(--line)',
  background: 'var(--cell)',
  color: 'var(--ink)',
  padding: '0px 16px',
  font: '700 15px Manrope, sans-serif',
  boxSizing: 'border-box',
  width: '100%',
  minWidth: 0,
};

export function Svg({
  size,
  sw = 2,
  children,
  join = true,
  style,
}: {
  size: number;
  sw?: number | string;
  join?: boolean;
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={sw}
      strokeLinecap="round"
      strokeLinejoin={join ? 'round' : undefined}
      aria-hidden="true"
      style={style}
    >
      {children}
    </svg>
  );
}

export const PATH = {
  close: <path d="M6 6l12 12M18 6 6 18" />,
  back: <path d="M15 6l-6 6 6 6" />,
  chevronRight: <path d="M9 6l6 6-6 6" />,
  chevronDown: <path d="M6 9l6 6 6-6" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  alert: (
    <>
      <path d="M12 3 2 20h20L12 3z" />
      <path d="M12 10v4M12 17h.01" />
    </>
  ),
  moon: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
};
