import type { CSSProperties, ReactNode } from 'react';
import { COUNTRIES } from '@sun/core';
import type { Translator } from '@sun/i18n';
import { SolIcon, SolLabel, SolSheet, sheetDragLabels } from '../components/Overlays';
import { DISPLAY } from '../ui/sol';

export const eqField: CSSProperties = {
  height: 50,
  borderRadius: 16,
  border: '1.5px solid var(--line)',
  background: 'var(--cell)',
  color: 'var(--ink)',
  padding: '0px 14px',
  font: '700 16px Manrope, sans-serif',
  boxSizing: 'border-box',
  width: '100%',
  minWidth: 0,
};

export const eqCard: CSSProperties = {
  padding: 16,
  borderRadius: 24,
  background: 'var(--cell)',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

export const eqControlBtn: CSSProperties = {
  touchAction: 'manipulation',
  userSelect: 'none',
  WebkitUserSelect: 'none',
};

/** 600000 → "600.000", as amounts are written in Paraguay. */
export function groupThousands(amount: number): string {
  return String(amount).replace(/\B(?=(\d{3})+$)/g, COUNTRIES.PY.currency.thousandsSeparator);
}

export const sheetTitle: CSSProperties = {
  margin: '4px 0 0',
  fontFamily: DISPLAY,
  fontSize: 24,
  fontWeight: 800,
};

export const hint: CSSProperties = {
  margin: 0,
  fontSize: 13,
  fontWeight: 600,
  lineHeight: 1.45,
  color: 'var(--muted)',
};

export const smallBtn: CSSProperties = {
  ...eqControlBtn,
  minHeight: 40,
  padding: '0px 14px',
  borderRadius: 14,
  border: 'none',
  background: 'var(--ink)',
  color: 'var(--bg)',
  font: '800 12.5px Manrope, sans-serif',
};

export const smallGhostBtn: CSSProperties = {
  ...smallBtn,
  border: '1.5px solid var(--line)',
  background: 'transparent',
  color: 'var(--ink)',
};

export function TeamSheet({
  t,
  title,
  busy,
  onClose,
  children,
}: {
  t: Translator;
  title: string;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <SolSheet
      draggableLabels={sheetDragLabels(t)}
      compactDrag
      manageFocus
      onClose={busy ? undefined : onClose}
      label={title}
    >
      <h2 style={sheetTitle}>{title}</h2>
      {children}
    </SolSheet>
  );
}

export function Stepper({
  t,
  label,
  value,
  onChange,
  max = 20,
  muted = false,
}: {
  t: Translator;
  label: string;
  value: number;
  onChange: (next: number) => void;
  max?: number;
  /** The value comes from the usual rule, not from this place. */
  muted?: boolean;
}) {
  const step = (delta: number, sign: string, key: string) => (
    <button
      type="button"
      aria-label={t.t(key, { label })}
      disabled={value + delta < 0 || value + delta > max}
      onClick={() => onChange(value + delta)}
      style={{
        ...eqControlBtn,
        width: 44,
        height: 44,
        borderRadius: '50%',
        border: 'none',
        background: 'var(--soft)',
        color: 'var(--ink)',
        font: '800 20px Manrope, sans-serif',
      }}
    >
      {sign}
    </button>
  );
  return (
    <div role="group" aria-label={label} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      {step(-1, '−', 'equipos.less')}
      <output
        aria-live="polite"
        style={{
          minWidth: 28,
          textAlign: 'center',
          fontFamily: DISPLAY,
          fontSize: 22,
          fontWeight: 800,
          color: muted ? 'var(--muted)' : 'var(--ink)',
        }}
      >
        {value}
      </output>
      {step(1, '+', 'equipos.more')}
    </div>
  );
}

/** A whole amount in guaraníes; empty means "not set". */
export function MoneyField({
  label,
  ariaLabel,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  ariaLabel?: string;
  value: number | null;
  placeholder?: string;
  onChange: (next: number | null) => void;
}) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <SolLabel>{label}</SolLabel>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        aria-label={ariaLabel}
        value={value === null ? '' : groupThousands(value)}
        placeholder={placeholder}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, '').slice(0, 12);
          onChange(digits === '' ? null : Number(digits));
        }}
        style={{ ...eqField, padding: '0px 12px' }}
      />
    </label>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { id: T; label: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
        padding: 4,
        gap: 4,
        borderRadius: 18,
        background: 'var(--soft)',
      }}
    >
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.id)}
            style={{
              ...eqControlBtn,
              minHeight: 40,
              borderRadius: 14,
              border: 'none',
              background: on ? 'var(--ink)' : 'transparent',
              color: on ? 'var(--bg)' : 'var(--ink)',
              font: '800 12.5px Manrope, sans-serif',
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** A tappable line that opens something. */
export function MenuRow({
  icon,
  title,
  sub,
  onClick,
}: {
  icon: Parameters<typeof SolIcon>[0]['name'];
  title: string;
  sub: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        ...eqControlBtn,
        width: '100%',
        padding: '14px 16px',
        borderRadius: 22,
        border: 'none',
        background: 'var(--cell)',
        color: 'var(--ink)',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        textAlign: 'left',
        fontFamily: 'inherit',
      }}
    >
      <span
        style={{
          width: 40,
          height: 40,
          borderRadius: 14,
          background: 'var(--sol-bg)',
          color: 'var(--sol-ink)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <SolIcon name={icon} size={20} />
      </span>
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <strong style={{ fontSize: 15, fontWeight: 800 }}>{title}</strong>
        <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)', lineHeight: 1.35 }}>
          {sub}
        </span>
      </span>
      <SolIcon name="fwd" size={18} color="var(--muted)" />
    </button>
  );
}
