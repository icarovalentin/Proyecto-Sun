import type { BatchStatus } from '@sun/core';
import { PATH, Svg } from './sol';

/** Batch status chip (04-guardias-finanzas.html): 24 px, radius 12, 11 px / 800. */
export function StatusChip({
  status,
  label,
  big = false,
}: {
  status: BatchStatus;
  label: string;
  big?: boolean;
}) {
  const tone =
    status === 'atrasado'
      ? { bg: 'var(--bad-bg)', ink: 'var(--bad-ink)' }
      : status === 'cobrado'
        ? { bg: 'var(--ok-bg)', ink: 'var(--ok-ink)' }
        : { bg: 'var(--sol-bg)', ink: 'var(--sol-ink-badge)' };
  return (
    <span
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 5,
        height: big ? 28 : 24,
        padding: big ? '0px 12px' : '0px 10px',
        borderRadius: big ? 14 : 12,
        background: tone.bg,
        color: tone.ink,
        fontSize: big ? 12 : 11,
        fontWeight: 800,
        flexShrink: 0,
      }}
    >
      {status === 'cobrado' && (
        <Svg size={11} sw={2.8}>
          {PATH.lock}
        </Svg>
      )}
      {label}
    </span>
  );
}

/** Split square in miniature (05-guardias-lista.html): 30×36, radius 8, top = día, bottom = noche. */
export function MiniSplit({
  top,
  bottom,
  width = 30,
  height = 36,
  radius = 8,
}: {
  top: string | null;
  bottom: string | null;
  width?: number;
  height?: number;
  radius?: number;
}) {
  return (
    <span
      aria-hidden="true"
      style={{
        width,
        height,
        borderRadius: radius,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        border: '1.5px solid var(--line)',
        boxSizing: 'border-box',
        flexShrink: 0,
      }}
    >
      <span style={{ flex: 1, background: top ?? 'transparent' }} />
      <span style={{ height: 1.5, background: top || bottom ? 'var(--cell)' : 'var(--line)' }} />
      <span style={{ flex: 1, background: bottom ?? 'transparent' }} />
    </span>
  );
}
