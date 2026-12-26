import type { ReactNode } from 'react';
import type { BatchStatus } from '@sun/core';
import { IconLock, IconMoon, IconSun } from './Icons';

export interface SplitDayCellProps {
  topColor?: string | null;
  bottomColor?: string | null;
  size?: 'sm' | 'md' | 'calendar';
  showIcons?: boolean;
  topLabel?: string;
  bottomLabel?: string;
  topBackground?: string;
  bottomBackground?: string;
  topOmitted?: number;
  bottomOmitted?: number;
  dayNumber?: number;
  isToday?: boolean;
  /** False leaves today with its circle only, for calendars whose ring means "selected". */
  ringToday?: boolean;
  isHoliday?: boolean;
  isOutsideMonth?: boolean;
  locked?: boolean;
}

/**
 * Solsticio signature split day/night block (Main.dc.html, AGuardias.dc.html, ALote.dc.html).
 * Top half represents diurna (07-19); bottom half represents nocturna (19-07).
 */
export function SplitDayCell({
  topColor,
  bottomColor,
  size = 'sm',
  showIcons = false,
  topLabel,
  bottomLabel,
  topBackground,
  bottomBackground,
  topOmitted = 0,
  bottomOmitted = 0,
  dayNumber,
  isToday = false,
  ringToday = true,
  isHoliday = false,
  isOutsideMonth = false,
  locked = false,
}: SplitDayCellProps) {
  const hasTop = Boolean(topColor);
  const hasBottom = Boolean(bottomColor);
  const hasAny = hasTop || hasBottom;

  return (
    <span
      className={[
        'sol-split',
        `sol-split--${size}`,
        isToday ? 'is-today' : '',
        isToday && ringToday ? 'is-ringed' : '',
        isHoliday ? 'is-holiday' : '',
        isOutsideMonth ? 'is-out' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <span
        className="sol-split-half sol-split-half--top"
        data-has-shift={hasTop || undefined}
        style={{ background: topBackground ?? topColor ?? 'transparent' }}
      >
        {hasTop && topLabel && (
          <span className="sol-split-chip">
            <IconSun size={11} strokeWidth={2.8} style={{ color: '#B54A00' }} />
            <span>{topLabel}</span>
          </span>
        )}
        {hasTop && showIcons && (
          <span className={topLabel ? 'sol-split-icon sol-split-icon--mobile' : 'sol-split-icon'}>
            <IconSun size={size === 'calendar' ? 12 : 10} strokeWidth={2.8} />
            {topOmitted > 0 && <span>+{topOmitted}</span>}
          </span>
        )}
      </span>
      <span
        className="sol-split-mid"
        style={{ background: hasAny ? 'var(--cell)' : 'var(--line)' }}
      />
      <span
        className="sol-split-half sol-split-half--bottom"
        data-has-shift={hasBottom || undefined}
        style={{ background: bottomBackground ?? bottomColor ?? 'transparent' }}
      >
        {hasBottom && bottomLabel && (
          <span className="sol-split-chip">
            <IconMoon size={10} strokeWidth={2.8} style={{ color: '#1D1B2C' }} />
            <span>{bottomLabel}</span>
          </span>
        )}
        {hasBottom && showIcons && (
          <span
            className={bottomLabel ? 'sol-split-icon sol-split-icon--mobile' : 'sol-split-icon'}
          >
            <IconMoon size={size === 'calendar' ? 11 : 9} strokeWidth={2.8} />
            {bottomOmitted > 0 && <span>+{bottomOmitted}</span>}
          </span>
        )}
      </span>
      {dayNumber !== undefined && <span className="sol-split-num">{dayNumber}</span>}
      {locked && (
        <span className="sol-split-lock" aria-hidden="true">
          <IconLock size={9} />
        </span>
      )}
    </span>
  );
}

/**
 * 24-hour radial dial from Solsticio (AEstilo.dc.html, Main.dc.html, ARegistro.dc.html).
 * Midnight at top (0 deg), noon at bottom (180 deg).
 * Diurna (07-19): 105deg..285deg. Nocturna (19-07): 285deg..105deg.
 */
export function ClockDial({
  mode,
  accentColor = '#FF7A1A',
  trackColor = 'var(--track)',
  customGradient,
  size,
  inset,
  innerBg = 'var(--hero-bg)',
  className,
  children,
}: {
  mode: 'diurna' | 'nocturna' | 'full24';
  accentColor?: string;
  trackColor?: string;
  customGradient?: string;
  size?: number;
  inset?: number;
  innerBg?: string;
  className?: string;
  children?: ReactNode;
}) {
  const gradient =
    customGradient ??
    (mode === 'full24'
      ? `conic-gradient(${accentColor} 0deg 360deg)`
      : mode === 'diurna'
        ? `conic-gradient(${trackColor} 0deg 105deg, ${accentColor} 105deg 285deg, ${trackColor} 285deg 360deg)`
        : `conic-gradient(${accentColor} 0deg 105deg, ${trackColor} 105deg 285deg, ${accentColor} 285deg 360deg)`);

  const resolvedSize = size ?? (className ? undefined : 62);
  const resolvedInset = inset ?? (className ? undefined : 8);

  return (
    <span
      className={className ? `sol-dial ${className}` : 'sol-dial'}
      style={resolvedSize !== undefined ? { width: resolvedSize, height: resolvedSize } : undefined}
    >
      <span className="sol-dial-ring" style={{ background: gradient }} />
      <span
        className="sol-dial-core"
        style={
          resolvedInset !== undefined
            ? { inset: resolvedInset, background: innerBg }
            : { background: innerBg }
        }
      >
        {children}
      </span>
    </span>
  );
}

/** Status badge for batches matching AEstilo.dc.html & AFinanzas.dc.html. */
export function StatusPill({ status, label }: { status: BatchStatus; label: string }) {
  return (
    <span className={`sol-pill sol-pill--${status}`}>
      {status === 'cobrado' && <IconLock size={11} />}
      {label}
    </span>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <span className="sol-eyebrow">{children}</span>;
}

export function IconCircleButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className="sol-circle-btn" aria-label={label} onClick={onClick}>
      {children}
    </button>
  );
}
