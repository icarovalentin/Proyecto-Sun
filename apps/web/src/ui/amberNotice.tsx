import type { CSSProperties, ReactNode } from 'react';

/**
 * Soft amber notice of the Solsticio design (refs 25, 28 and 39): 20 px radius, #FFF1D2
 * background, #6B4400 text and the 34 px Mostaza circle with the "i". Used for warnings that
 * don't block anything, like a rate far above the base rate.
 */
export function SolAmberNotice({
  children,
  style,
}: {
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <div
      role="alert"
      aria-live="polite"
      style={{
        padding: '12px 14px',
        borderRadius: 20,
        background: 'var(--amb-bg)',
        color: 'var(--amb-ink)',
        display: 'flex',
        gap: 12,
        alignItems: 'center',
        fontSize: 13,
        fontWeight: 700,
        lineHeight: 1.35,
        ...style,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 34,
          height: 34,
          borderRadius: '50%',
          background: 'var(--amb-icon)',
          color: 'var(--on-tone)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 8h.01" />
        </svg>
      </span>
      <span style={{ minWidth: 0 }}>{children}</span>
    </div>
  );
}
