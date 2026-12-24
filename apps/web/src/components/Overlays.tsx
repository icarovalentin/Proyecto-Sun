import {
  useId,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import type { Translator } from '@sun/i18n';
import { useSheetBack } from '../navigation/sheetBack';
import { SOL_PATHS, type SolIconName } from './solPaths';
import { KEYBOARD_STEP, keyboardScrollDelta, VISIBLE_MARGIN } from '../ui/keyboardScroll';

/**
 * Pieces of docs/visual-reference/tools/sol.py ported 1:1 (svg, btn, link, note, banner, field,
 * sheet, dialog, toast) so screens 16–51 can copy the reference markup exactly. Colors use the
 * CSS variables of styles.css; the amber tones have their own variables (--amb-*).
 */

export function SolIcon({
  name,
  size = 20,
  sw = 2.2,
  color = 'currentColor',
  style,
}: {
  name: SolIconName;
  size?: number;
  sw?: number;
  color?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={sw}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style}
      dangerouslySetInnerHTML={{ __html: SOL_PATHS[name] }}
    />
  );
}

export const DISPLAY: CSSProperties = { fontFamily: "'Bricolage Grotesque', sans-serif" };

export type BtnKind = 'ink' | 'sun' | 'ghost' | 'outline' | 'bad' | 'badsoft' | 'soft';

const BTN: Record<BtnKind, CSSProperties> = {
  ink: { background: 'var(--ink)', color: 'var(--bg)', border: 'none' },
  sun: { background: 'var(--sol)', color: 'var(--on-sol)', border: 'none' },
  ghost: { background: 'transparent', color: 'var(--ink)', border: '1.5px solid var(--line)' },
  outline: { background: 'transparent', color: 'var(--ink)', border: '1.5px solid var(--ink)' },
  bad: { background: 'var(--bad-dark)', color: 'var(--on-bad)', border: 'none' },
  badsoft: { background: 'var(--bad-bg)', color: 'var(--bad-ink)', border: 'none' },
  soft: { background: 'var(--soft)', color: 'var(--ink)', border: 'none' },
};

export function SolBtn({
  children,
  kind = 'ink',
  icon,
  h = 58,
  onClick,
  disabled,
  style,
  type = 'button',
}: {
  children: ReactNode;
  kind?: BtnKind;
  icon?: SolIconName;
  h?: number;
  onClick?: () => void;
  disabled?: boolean;
  style?: CSSProperties;
  type?: 'button' | 'submit';
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      data-sol-btn={kind}
      style={{
        height: h,
        // Never squeezed by a short sheet (the keyboard leaves little room): the sheet scrolls.
        minHeight: h,
        borderRadius: 22,
        ...BTN[kind],
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        textDecoration: 'none',
        fontWeight: 800,
        fontSize: 16,
        fontFamily: 'inherit',
        boxSizing: 'border-box',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.6 : 1,
        width: '100%',
        ...style,
      }}
    >
      {icon && <SolIcon name={icon} size={18} sw={2.4} />}
      {children}
    </button>
  );
}

export function SolLink({
  children,
  onClick,
  color = 'var(--ink)',
}: {
  children: ReactNode;
  onClick?: () => void;
  color?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        alignSelf: 'center',
        minHeight: 44,
        display: 'flex',
        alignItems: 'center',
        fontSize: 14,
        fontWeight: 700,
        color,
        background: 'none',
        border: 'none',
        textDecoration: 'underline',
        fontFamily: 'inherit',
        cursor: 'pointer',
      }}
    >
      {children}
    </button>
  );
}

export function SolNote({
  children,
  icon = 'cloud',
  margin = '18px 22px 0px',
  bg = 'var(--soft)',
  color = 'var(--ink-2)',
  icol = 'var(--ink)',
}: {
  children: ReactNode;
  icon?: SolIconName;
  margin?: string;
  bg?: string;
  color?: string;
  icol?: string;
}) {
  return (
    <section
      style={{
        margin,
        padding: '12px 14px',
        borderRadius: 18,
        background: bg,
        display: 'flex',
        gap: 10,
        alignItems: 'flex-start',
        fontSize: 12.5,
        fontWeight: 600,
        lineHeight: 1.45,
        color,
      }}
    >
      <SolIcon name={icon} size={18} sw={2} color={icol} style={{ flexShrink: 0, marginTop: 1 }} />
      <span>{children}</span>
    </section>
  );
}

export type BannerKind = 'bad' | 'amb' | 'ok' | 'info';

const BANNER: Record<BannerKind, [string, string, string, string]> = {
  bad: ['var(--bad-bg)', 'var(--bad-dark)', 'var(--bad)', 'var(--bad-dark)'],
  amb: ['var(--amb-bg)', 'var(--amb-ink)', 'var(--amb-icon)', 'var(--amb-ink)'],
  ok: ['var(--ok-bg)', 'var(--ok-ink)', 'var(--ok-icon)', 'var(--ok-ink)'],
  info: ['var(--soft)', 'var(--ink)', 'var(--ink)', 'var(--ink)'],
};

export function SolBanner({
  kind,
  title,
  children,
  icon = 'alert',
  margin = '14px 16px 0px',
  action,
  onAction,
  action2,
  onAction2,
}: {
  kind: BannerKind;
  title?: ReactNode;
  children: ReactNode;
  icon?: SolIconName;
  margin?: string;
  action?: string;
  onAction?: () => void;
  action2?: string;
  onAction2?: () => void;
}) {
  const [bg, fg, ic, abg] = BANNER[kind];
  return (
    <section
      role="alert"
      style={{
        margin,
        padding: '12px 14px',
        borderRadius: 20,
        background: bg,
        color: fg,
        display: 'flex',
        gap: 12,
        alignItems: 'flex-start',
      }}
    >
      <span
        style={{
          width: 34,
          height: 34,
          borderRadius: '50%',
          background: ic,
          color: 'var(--on-tone)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <SolIcon name={icon} size={18} />
      </span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
        {title && <strong style={{ fontSize: 14, fontWeight: 800 }}>{title}</strong>}
        <span style={{ fontSize: 12.5, lineHeight: 1.4, fontWeight: 600 }}>{children}</span>
        {(action || action2) && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {action && (
              <button
                type="button"
                onClick={onAction}
                style={{
                  height: 32,
                  padding: '0px 12px',
                  borderRadius: 16,
                  border: 'none',
                  background: abg,
                  color: 'var(--on-tone)',
                  font: '800 12px Manrope, sans-serif',
                }}
              >
                {action}
              </button>
            )}
            {action2 && (
              <button
                type="button"
                onClick={onAction2}
                style={{
                  height: 32,
                  padding: '0px 12px',
                  borderRadius: 16,
                  border: `1.5px solid ${fg}`,
                  background: 'transparent',
                  color: fg,
                  font: '800 12px Manrope, sans-serif',
                }}
              >
                {action2}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export function SolLabel({ children }: { children: ReactNode }) {
  return (
    <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.2, color: 'var(--muted)' }}>
      {children}
    </span>
  );
}

/** sol.py field(): label + 52 px input box. */
export function SolField({
  label,
  value,
  onChange,
  placeholder,
  prefix,
  suffix,
  error,
  hint,
  focused,
  type = 'text',
  inputMode,
  autoComplete,
  inputRef,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  prefix?: string;
  suffix?: ReactNode;
  error?: string;
  hint?: string;
  focused?: boolean;
  type?: string;
  inputMode?: 'text' | 'numeric' | 'email' | 'tel';
  autoComplete?: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const descriptionId = useId();
  const [isFocused, setIsFocused] = useState(false);
  const border = error
    ? '1.5px solid var(--bad)'
    : focused || isFocused
      ? '2px solid var(--ink)'
      : '1.5px solid var(--line)';
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <SolLabel>{label}</SolLabel>
      <span
        style={{
          height: 52,
          borderRadius: 16,
          // Ref 17: focus is the 2 px ink border alone, with no second ring around it.
          border,
          background: 'var(--cell)',
          padding: '0px 14px',
          font: '700 15px Manrope, sans-serif',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          boxSizing: 'border-box',
        }}
      >
        {prefix && <span style={{ color: 'var(--muted)', fontWeight: 800 }}>{prefix}</span>}
        <input
          type={type}
          ref={inputRef}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? descriptionId : undefined}
          value={value}
          placeholder={placeholder}
          inputMode={inputMode}
          autoComplete={autoComplete}
          aria-label={label}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          onChange={(e) => onChange(e.target.value)}
          style={{
            flex: '1 1 0%',
            minWidth: 0,
            border: 'none',
            outline: 'none',
            background: 'transparent',
            font: 'inherit',
            color: 'var(--ink)',
            padding: 0,
          }}
        />
        {suffix && (
          <span
            style={{
              marginLeft: 'auto',
              color: 'var(--muted)',
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            {suffix}
          </span>
        )}
      </span>
      {error ? (
        <span
          id={descriptionId}
          role="alert"
          style={{ fontSize: 12, fontWeight: 700, color: 'var(--bad-ink)' }}
        >
          {error}
        </span>
      ) : hint ? (
        <span id={descriptionId} style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>
          {hint}
        </span>
      ) : null}
    </label>
  );
}

function Backdrop({ onClose }: { onClose?: (event: MouseEvent<HTMLDivElement>) => void }) {
  return (
    <div
      aria-hidden="true"
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'var(--scrim)', zIndex: 80 }}
    />
  );
}

const managedOverlays: HTMLElement[] = [];
const lastOverlayItem = <T,>(items: readonly T[]) => items[items.length - 1];
let bodyScrollLocks = 0;
let bodyScrollPrevious = '';

function overlayControls(overlay: HTMLElement) {
  return Array.from(
    overlay.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]',
    ),
  ).filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0);
}

export function useManagedOverlayFocus<T extends HTMLElement = HTMLElement>(
  enabled: boolean,
  initialFocus: 'container' | 'last-control',
  onClose?: () => void,
) {
  const overlayRef = useRef<T>(null);

  useLayoutEffect(() => {
    const overlay = overlayRef.current;
    if (!enabled || !overlay) return;
    const previous = document.activeElement;
    managedOverlays.push(overlay);
    const initial =
      initialFocus === 'last-control' ? lastOverlayItem(overlayControls(overlay)) : overlay;
    (initial ?? overlay).focus({ preventScroll: true });
    const containFocus = (event: FocusEvent) => {
      if (
        lastOverlayItem(managedOverlays) === overlay &&
        event.target instanceof Node &&
        !overlay.contains(event.target)
      ) {
        overlay.focus({ preventScroll: true });
      }
    };
    document.addEventListener('focusin', containFocus);
    return () => {
      document.removeEventListener('focusin', containFocus);
      const wasTop = lastOverlayItem(managedOverlays) === overlay;
      managedOverlays.splice(managedOverlays.indexOf(overlay), 1);
      if (!wasTop) return;
      const target =
        previous instanceof HTMLElement && previous.isConnected
          ? previous
          : lastOverlayItem(managedOverlays);
      target?.focus({ preventScroll: true });
    };
  }, [enabled, initialFocus]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const overlay = event.currentTarget;
    if (
      lastOverlayItem(managedOverlays) !== overlay ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose?.();
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = overlayControls(overlay);
    const first = controls[0];
    const last = lastOverlayItem(controls);
    const active = document.activeElement;
    if (!first || active === overlay || active === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  };

  return { overlayRef, onKeyDown: enabled ? onKeyDown : undefined };
}

const subscribeNever = () => () => {};

/**
 * True when a list inside the sheet (between the finger and the sheet) can still scroll the way
 * the finger moves, so the gesture belongs to that list and not to the sheet.
 */
function innerListScrolls(target: Element | null, sheet: Element, dy: number): boolean {
  for (let el = target; el && el !== sheet; el = el.parentElement) {
    if (dy > 0 && el.scrollTop > 0) return true;
    if (dy < 0 && el.scrollHeight - el.clientHeight - el.scrollTop > 1) {
      const overflow = getComputedStyle(el).overflowY;
      if (overflow === 'auto' || overflow === 'scroll') return true;
    }
  }
  return false;
}

/** Labels for the drag row of a draggable sheet, the same ones the add guardia sheet uses. */
export function sheetDragLabels(t: Translator) {
  return {
    expand: t.t('cal.expandSheet'),
    collapse: t.t('cal.collapseSheet'),
    close: t.t('nav.close'),
  };
}

/** sol.py sheet(): bottom sheet over the dimmed screen. */
/** The sheet's main action: the first full button after the field, not a quiet or ghost one. */
/** Where a sheet with bottom 0 ends, read from an empty marker fixed there (innerHeight without layout). */
function sheetBase(marker: HTMLElement | null): number {
  const rect = marker?.getBoundingClientRect();
  return rect && (rect.top > 0 || rect.bottom > 0) ? rect.top : window.innerHeight;
}

function mainActionAfter(sheet: HTMLElement, field: HTMLElement): HTMLElement | null {
  for (const button of sheet.querySelectorAll<HTMLElement>('button[data-sol-btn]')) {
    const kind = button.dataset.solBtn;
    if (kind === 'ghost' || kind === 'outline' || kind === 'soft') continue;
    if (field.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING) return button;
  }
  return null;
}

/**
 * Phone keyboard over a sheet. In Chrome the keyboard covers the page without making it shorter,
 * so the sheet (fixed to the bottom) would end under it: it moves up to sit on the keyboard and is
 * no taller than what the keyboard leaves. Inside it, the field being typed in always shows, with
 * the main button when both fit; the sheet only scrolls when a field takes focus or the keyboard
 * opens, closes or changes size, never on each key or while the person scrolls it.
 */
function useSheetAboveKeyboard(
  sheet: RefObject<HTMLElement | null>,
  base: RefObject<HTMLElement | null>,
) {
  const [room, setRoom] = useState<{ bottom: number; height: number } | null>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    let frame = 0;
    let settledHeight = viewport.height;
    let movedByHand = false;
    let largeClosed = 0;
    let measuredWidth = window.innerWidth;
    let barGap = 0;
    const diagnostics = keyboardDiagnosticsOn();
    const typingField = (): HTMLElement | null => {
      const active = document.activeElement;
      return active instanceof HTMLElement &&
        sheet.current?.contains(active) &&
        active.matches('input, textarea')
        ? active
        : null;
    };
    const measure = () => {
      // The keyboard is open when it takes a real part of the screen's height. How far the sheet
      // moves up is what lies between where it sits (bottom 0) and the bottom of the visible area,
      // both read from the page: Chrome counts its bottom bar in innerHeight even after the
      // keyboard hides it, which left a gap of that bar's height under the sheet (Questão, 24/12).
      const bottomOfPage = sheetBase(base.current);
      const keyboardOpen = bottomOfPage - viewport.height > 80;
      // Chrome's bottom bar: once the keyboard opens the bar goes and its strip shows the page,
      // but the visible height Chrome reports still leaves that strip out. 100lvh drops by the
      // same strip when the keyboard opens (Questão, 24/12: 56 px), so it is added back. Where
      // there is no such bar (other browsers, the app), 100lvh does not move and nothing changes.
      // Turning the phone changes 100lvh: start over from what the new width shows.
      if (window.innerWidth !== measuredWidth) {
        measuredWidth = window.innerWidth;
        largeClosed = 0;
      }
      const largeNow = largeViewportHeight();
      // The largest value seen with the keyboard closed: 100lvh already drops while the
      // keyboard is opening, before it counts as open (Questão, 24/12).
      if (!keyboardOpen) largeClosed = Math.max(largeClosed, largeNow);
      barGap = keyboardOpen ? Math.min(Math.max(0, largeClosed - largeNow), MAX_BAR_GAP) : 0;
      const visible = viewport.height + barGap;
      const covered = Math.max(0, bottomOfPage - viewport.offsetTop - visible);
      const next = keyboardOpen
        ? { bottom: Math.round(covered), height: Math.round(visible) }
        : null;
      setRoom((previous) =>
        previous?.bottom === next?.bottom && previous?.height === next?.height ? previous : next,
      );
      if (diagnostics) {
        const report = () =>
          showKeyboardDiagnostics({
            innerHeight: window.innerHeight,
            clientHeight: document.documentElement.clientHeight,
            visualHeight: viewport.height,
            visualTop: viewport.offsetTop,
            bottomOfPage,
            largeClosed,
            largeNow,
            barGap,
            covered,
            sheet: sheet.current,
          });
        report();
        requestAnimationFrame(() => requestAnimationFrame(report));
      }
    };
    const reveal = (onlyIfHidden: boolean) => {
      const field = typingField();
      const box = sheet.current;
      if (!field || !box) return;
      const fieldRect = field.getBoundingClientRect();
      const boxRect = box.getBoundingClientRect();
      const visibleTop = Math.max(boxRect.top, viewport.offsetTop);
      const visibleBottom = Math.min(boxRect.bottom, viewport.offsetTop + viewport.height + barGap);
      if (
        onlyIfHidden &&
        fieldRect.top >= visibleTop + VISIBLE_MARGIN &&
        fieldRect.bottom <= visibleBottom - VISIBLE_MARGIN
      ) {
        return;
      }
      const action = onlyIfHidden ? null : mainActionAfter(box, field);
      const delta = keyboardScrollDelta({
        fieldTop: fieldRect.top,
        fieldBottom: fieldRect.bottom,
        buttonBottom: action ? action.getBoundingClientRect().bottom : null,
        visibleTop,
        visibleBottom,
      });
      if (Math.abs(delta) >= 1) box.scrollTop += delta;
    };
    // Two frames: the sheet has moved and resized before measuring.
    const revealSoon = (onlyIfHidden = false) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => reveal(onlyIfHidden));
      });
    };
    const onResize = () => {
      measure();
      if (!typingField()) return;
      if (Math.abs(viewport.height - settledHeight) < KEYBOARD_STEP) {
        if (!movedByHand) revealSoon(true);
        return;
      }
      settledHeight = viewport.height;
      movedByHand = false;
      revealSoon();
    };
    const onFocus = () => {
      measure();
      settledHeight = viewport.height;
      movedByHand = false;
      if (typingField()) revealSoon();
    };
    const onHand = () => {
      if (typingField()) movedByHand = true;
    };
    measure();
    viewport.addEventListener('resize', onResize);
    // Chrome shifts the visible area without resizing it: the sheet follows, its content does not
    // scroll, so the person's own scrolling is left as it was.
    viewport.addEventListener('scroll', measure);
    document.addEventListener('focusin', onFocus);
    window.addEventListener('touchmove', onHand, { passive: true });
    window.addEventListener('wheel', onHand, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', onResize);
      viewport.removeEventListener('scroll', measure);
      document.removeEventListener('focusin', onFocus);
      window.removeEventListener('touchmove', onHand);
      window.removeEventListener('wheel', onHand);
    };
  }, [sheet, base]);
  return room;
}

/**
 * 100lvh read from an element made for the reading: Chrome keeps the old height on an element
 * already in the page (Questão and Robin, 24/12: 661.7 there, 605.7 on a new one).
 */
function largeViewportHeight(): number {
  const probe = document.createElement('div');
  probe.setAttribute('data-sheet-large', '');
  probe.setAttribute('aria-hidden', 'true');
  Object.assign(probe.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: '0',
    height: '100lvh',
    pointerEvents: 'none',
    visibility: 'hidden',
  });
  document.body.appendChild(probe);
  const height = probe.getBoundingClientRect().height;
  probe.remove();
  return height;
}

/** Chrome's bottom bar is about 56 px; a bigger drop of 100lvh is not that bar. */
const MAX_BAR_GAP = 120;

const KEYBOARD_DIAGNOSTICS_KEY = 'sun:diag-teclado';

/**
 * Test aid for the team (temporary): opening the app with ?diag=teclado shows, over the screen,
 * the numbers the sheet uses with the keyboard open; ?diag=off hides them again.
 */
function keyboardDiagnosticsOn(): boolean {
  try {
    const asked = new URLSearchParams(window.location.search).get('diag');
    if (asked === 'teclado') window.localStorage.setItem(KEYBOARD_DIAGNOSTICS_KEY, '1');
    if (asked === 'off') window.localStorage.removeItem(KEYBOARD_DIAGNOSTICS_KEY);
    return window.localStorage.getItem(KEYBOARD_DIAGNOSTICS_KEY) === '1';
  } catch {
    return false;
  }
}

function showKeyboardDiagnostics(n: {
  innerHeight: number;
  clientHeight: number;
  visualHeight: number;
  visualTop: number;
  bottomOfPage: number;
  largeClosed: number;
  largeNow: number;
  barGap: number;
  covered: number;
  sheet: HTMLElement | null;
}) {
  let panel = document.getElementById('sun-diag-teclado');
  if (!panel) {
    panel = document.createElement('pre');
    panel.id = 'sun-diag-teclado';
    Object.assign(panel.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      right: '0',
      margin: '0',
      padding: '4px 6px',
      background: 'rgba(0,0,0,0.78)',
      color: '#fff',
      font: '11px/1.35 monospace',
      zIndex: '2147483647',
      pointerEvents: 'none',
      whiteSpace: 'pre-wrap',
    });
    document.body.appendChild(panel);
  }
  const f = (v: number) => (Math.round(v * 10) / 10).toString();
  const box = n.sheet?.getBoundingClientRect();
  const button = n.sheet?.querySelector<HTMLElement>(
    'button[data-sol-btn="ink"], button[data-sol-btn="primary"]',
  );
  panel.textContent = [
    `dpr ${f(window.devicePixelRatio)}  innerH ${f(n.innerHeight)}  clientH ${f(n.clientHeight)}`,
    `vv.height ${f(n.visualHeight)}  vv.offsetTop ${f(n.visualTop)}  vv.fim ${f(n.visualTop + n.visualHeight)}`,
    `base folha ${f(n.bottomOfPage)}  100lvh fechado ${f(n.largeClosed)}  agora ${f(n.largeNow)}`,
    `barra ${f(n.barGap)}  coberto ${f(n.covered)}  bottom ${n.sheet?.style.bottom ?? '-'}`,
    box ? `folha top ${f(box.top)}  fim ${f(box.bottom)}  altura ${f(box.height)}` : 'folha -',
    button ? `botão altura ${f(button.getBoundingClientRect().height)}` : 'botão -',
  ].join('\n');
}

/**
 * With the keyboard open, a sheet takes at most what the keyboard leaves (a sheet as tall as its
 * content stays so); the system bars are outside that area in the browser.
 */
function aboveKeyboard(
  value: string | undefined,
  room: { height: number } | null,
): string | undefined {
  if (!room || value === undefined) return value;
  return `${room.height}px`;
}

export function SolSheet({
  children,
  gap = 14,
  onClose,
  onBackdropClick,
  onSheetClickCapture,
  label,
  manageFocus = false,
  draggableLabels,
  compactDrag = false,
  className,
}: {
  children: ReactNode;
  gap?: number;
  onClose?: () => void;
  onBackdropClick?: (event: MouseEvent<HTMLDivElement>) => boolean;
  onSheetClickCapture?: (event: MouseEvent<HTMLElement>) => boolean;
  label?: string;
  manageFocus?: boolean;
  draggableLabels?: { expand: string; collapse: string; close: string };
  /**
   * With draggableLabels: keep the look of a plain sheet (only the grip shows, and the sheet is as
   * tall as its content until it is dragged up) while it moves like the add guardia sheet.
   */
  compactDrag?: boolean;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  // A sheet that never had an onClose has no close button; one that loses it for a while (e.g. a
  // save is running) keeps the button, marked as unavailable, so the focus stays in the sheet.
  const [hasClose, setHasClose] = useState(Boolean(onClose));
  if (onClose && !hasClose) setHasClose(true);
  // Server rendering (renderToStaticMarkup) can't portal: render in place there.
  const onClient = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  const drag = useRef<{
    id: number;
    y: number;
    lastY: number;
    lastTime: number;
    velocity: number;
    baseTransform: string;
    scale: number;
  } | null>(null);
  const closing = useRef(false);
  const pendingTop = useRef<number | null>(null);
  const activeAnimation = useRef<Animation | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeRef = useRef<() => void>(() => onClose?.());
  const settleDragRef = useRef<() => void>(() => {});
  const { overlayRef, onKeyDown } = useManagedOverlayFocus(manageFocus, 'container', () =>
    closeRef.current(),
  );
  const baseRef = useRef<HTMLDivElement>(null);
  const keyboardRoom = useSheetAboveKeyboard(overlayRef, baseRef);

  const reducedMotion = () =>
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const getVisualScale = (sheet: HTMLElement) => {
    const layoutWidth = parseFloat(getComputedStyle(sheet).width) || sheet.offsetWidth;
    const measured = layoutWidth ? sheet.getBoundingClientRect().width / layoutWidth : 1;
    return Number.isFinite(measured) && measured > 0 ? measured : 1;
  };
  const animateSheet = (from: string, to: string) => {
    const sheet = overlayRef.current;
    if (!sheet || reducedMotion() || typeof sheet.animate !== 'function') return null;
    activeAnimation.current?.cancel();
    const animation = sheet.animate([{ transform: from }, { transform: to }], {
      duration: 280,
      easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
      fill: 'both',
    });
    activeAnimation.current = animation;
    return animation;
  };
  closeRef.current = () => {
    if (closing.current) return;
    if (!onClose) {
      // Nothing to close to right now (e.g. a save is running): stay where the sheet was.
      if (draggableLabels) settleDragRef.current();
      return;
    }
    if (!draggableLabels) {
      onClose?.();
      return;
    }
    closing.current = true;
    const sheet = overlayRef.current;
    const from = sheet ? getComputedStyle(sheet).transform : 'none';
    const animation = animateSheet(from === 'none' ? 'translateY(0)' : from, 'translateY(100%)');
    if (!animation) {
      onClose?.();
      return;
    }
    let completed = false;
    const finish = () => {
      if (completed) return;
      completed = true;
      if (timeout.current) clearTimeout(timeout.current);
      onClose?.();
    };
    animation.finished.then(finish, () => {});
    timeout.current = setTimeout(finish, 450);
  };
  // Android back closes this sheet first. While closing is blocked the press is ignored, so a save
  // is not left halfway; a sheet that never closes leaves the press to the page.
  useSheetBack(() => {
    if (!hasClose) return false;
    closeRef.current();
    return true;
  });
  useEffect(
    () => () => {
      if (timeout.current) clearTimeout(timeout.current);
      activeAnimation.current?.cancel();
    },
    [],
  );

  const isDraggable = Boolean(draggableLabels);
  useLayoutEffect(() => {
    if (isDraggable) animateSheet('translateY(100%)', 'translateY(0)');
    // Run once on mount; the sheet remains mounted for its exit animation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => {
    const previousTop = pendingTop.current;
    pendingTop.current = null;
    const sheet = overlayRef.current;
    if (previousTop === null || !sheet) return;
    activeAnimation.current?.cancel();
    activeAnimation.current = null;
    sheet.style.transform = '';
    const scale = getVisualScale(sheet);
    const delta = (previousTop - sheet.getBoundingClientRect().top) / scale;
    animateSheet(`translateY(${delta}px)`, 'translateY(0)');
    // The measured position is captured immediately before changing expanded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded]);
  const changeExpanded = (next: boolean) => {
    if (closing.current || next === expanded) return;
    pendingTop.current = overlayRef.current?.getBoundingClientRect().top ?? null;
    setExpanded(next);
  };
  const [scaledViewport, setScaledViewport] = useState<number | null>(null);
  useLayoutEffect(() => {
    const overlay = overlayRef.current;
    if (!isDraggable || !overlay) return;
    const measure = () => {
      const width = overlay.offsetWidth;
      if (!width) return;
      const scale = overlay.getBoundingClientRect().width / width;
      if (!Number.isFinite(scale) || scale <= 0) return;
      const height = window.visualViewport?.height ?? window.innerHeight;
      const limit = Math.abs(scale - 1) > 0.01 ? height / scale : null;
      setScaledViewport((previous) => (previous === limit ? previous : limit));
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(overlay);
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
    };
  }, [isDraggable, overlayRef]);
  useLayoutEffect(() => {
    if (!isDraggable) return;
    if (bodyScrollLocks === 0) bodyScrollPrevious = document.body.style.overflow;
    bodyScrollLocks += 1;
    document.body.style.overflow = 'hidden';
    return () => {
      bodyScrollLocks -= 1;
      if (bodyScrollLocks === 0) document.body.style.overflow = bodyScrollPrevious;
    };
  }, [isDraggable]);

  /** Starts following the finger; returns false when the sheet can't be dragged right now. */
  const beginDrag = (id: number, y: number, time: number) => {
    if (closing.current || drag.current) return false;
    const sheet = overlayRef.current;
    if (!sheet) return false;
    const computed = getComputedStyle(sheet).transform;
    const baseTransform = computed && computed !== 'none' ? computed : '';
    const scale = getVisualScale(sheet);
    // Preserve the currently painted position before cancelling an in-flight animation.
    sheet.style.transform = baseTransform;
    activeAnimation.current?.cancel();
    drag.current = { id, y, lastY: y, lastTime: time, velocity: 0, baseTransform, scale };
    return true;
  };
  const moveDrag = (id: number, y: number, time: number) => {
    if (drag.current?.id !== id || !overlayRef.current) return;
    const delta = y - drag.current.y;
    const elapsed = time - drag.current.lastTime;
    if (elapsed > 0) drag.current.velocity = (y - drag.current.lastY) / elapsed;
    drag.current.lastY = y;
    drag.current.lastTime = time;
    const offset = Math.max(-window.innerHeight * 0.3, delta) / drag.current.scale;
    overlayRef.current.style.transform =
      `${drag.current.baseTransform} translateY(${offset}px)`.trim();
  };
  const settleDrag = () => {
    const from = overlayRef.current?.style.transform || 'translateY(0)';
    if (overlayRef.current) overlayRef.current.style.transform = '';
    animateSheet(from, 'translateY(0)');
  };
  settleDragRef.current = settleDrag;
  const endDrag = (id: number, y: number) => {
    if (drag.current?.id !== id) return;
    const delta = y - drag.current.y;
    const velocity = drag.current.velocity;
    drag.current = null;
    if (delta > 50 || (delta > 35 && velocity > 0.6)) {
      closeRef.current();
    } else if (delta < -50 && !expanded) {
      changeExpanded(true);
    } else {
      settleDrag();
    }
  };
  const cancelDrag = (id: number) => {
    if (drag.current?.id !== id) return;
    drag.current = null;
    settleDrag();
  };

  // Touch: the whole sheet follows the finger, not only the grip. Up expands, down closes. The
  // sheet's own content keeps scrolling when it can: an expanded sheet scrolls up, and a sheet
  // scrolled away from the top scrolls back before it starts moving down.
  const touch = useRef<{
    id: number;
    x: number;
    y: number;
    time: number;
    dragging: boolean;
    target: Element | null;
  } | null>(null);
  const touchHandlers = useRef<{
    start: (event: TouchEvent) => void;
    move: (event: TouchEvent) => void;
    end: (event: TouchEvent, cancelled: boolean) => void;
  } | null>(null);
  touchHandlers.current = {
    start: (event) => {
      if (touch.current?.dragging) return;
      touch.current = null;
      if (event.touches.length !== 1 || closing.current || drag.current) return;
      const target = event.target instanceof Element ? event.target : null;
      // The grip row keeps its own pointer drag; fields keep their own touch behaviour.
      if (
        target?.closest(
          '.sol-sheet-drag-header, input, textarea, select, [contenteditable="true"], [data-sheet-no-drag]',
        )
      )
        return;
      const point = event.touches[0]!;
      touch.current = {
        id: point.identifier,
        x: point.clientX,
        y: point.clientY,
        time: event.timeStamp,
        dragging: false,
        target,
      };
    },
    move: (event) => {
      const state = touch.current;
      if (!state) return;
      const point = Array.from(event.touches).find((item) => item.identifier === state.id);
      if (!point || event.touches.length !== 1) {
        touch.current = null;
        if (state.dragging) cancelDrag(-1 - state.id);
        return;
      }
      if (!state.dragging) {
        const dx = point.clientX - state.x;
        const dy = point.clientY - state.y;
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        const sheet = overlayRef.current;
        const atTop = !sheet || sheet.scrollTop <= 0;
        const takes =
          Math.abs(dy) > Math.abs(dx) &&
          (dy > 0 ? atTop : !expanded) &&
          !(sheet && innerListScrolls(state.target, sheet, dy));
        // The drag starts where and when the finger came down, so a quick flick keeps its speed.
        if (!takes || !beginDrag(-1 - state.id, state.y, state.time)) {
          touch.current = null;
          return;
        }
        state.dragging = true;
      }
      if (event.cancelable) event.preventDefault();
      moveDrag(-1 - state.id, point.clientY, event.timeStamp);
    },
    end: (event, cancelled) => {
      const state = touch.current;
      if (!state) return;
      const point = Array.from(event.changedTouches).find((item) => item.identifier === state.id);
      if (!point) return;
      touch.current = null;
      if (!state.dragging) return;
      // The finger dragged the sheet: don't let the lift count as a tap on what is under it.
      if (event.cancelable) event.preventDefault();
      if (cancelled) cancelDrag(-1 - state.id);
      else endDrag(-1 - state.id, point.clientY);
    },
  };
  useEffect(() => {
    const sheet = overlayRef.current;
    if (!isDraggable || !sheet) return;
    const onStart = (event: TouchEvent) => touchHandlers.current?.start(event);
    const onMove = (event: TouchEvent) => touchHandlers.current?.move(event);
    const onEnd = (event: TouchEvent) => touchHandlers.current?.end(event, false);
    const onCancel = (event: TouchEvent) => touchHandlers.current?.end(event, true);
    sheet.addEventListener('touchstart', onStart, { passive: true });
    sheet.addEventListener('touchmove', onMove, { passive: false });
    sheet.addEventListener('touchend', onEnd, { passive: false });
    sheet.addEventListener('touchcancel', onCancel, { passive: false });
    return () => {
      sheet.removeEventListener('touchstart', onStart);
      sheet.removeEventListener('touchmove', onMove);
      sheet.removeEventListener('touchend', onEnd);
      sheet.removeEventListener('touchcancel', onCancel);
    };
  }, [isDraggable, overlayRef]);

  const content = (
    <>
      <Backdrop
        onClose={(event) => {
          if (onBackdropClick?.(event)) return;
          if (isDraggable) closeRef.current();
          else onClose?.();
        }}
      />
      <div
        ref={baseRef}
        aria-hidden="true"
        data-sheet-base=""
        style={{
          position: 'fixed',
          left: 0,
          bottom: 0,
          width: 0,
          height: 0,
          pointerEvents: 'none',
          visibility: 'hidden',
        }}
      />
      <section
        ref={overlayRef}
        className={className ? `sol-overlay-surface ${className}` : 'sol-overlay-surface'}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={manageFocus ? -1 : undefined}
        onKeyDown={onKeyDown}
        onClickCapture={(event) => {
          if (onSheetClickCapture?.(event)) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        style={{
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: keyboardRoom ? keyboardRoom.bottom : 0,
          maxWidth: 480,
          margin: '0 auto',
          padding: '10px 20px calc(28px + env(safe-area-inset-bottom, 0px))',
          borderRadius: '30px 30px 0px 0px',
          background: 'var(--bg)',
          color: 'var(--ink)',
          display: 'flex',
          flexDirection: 'column',
          gap,
          boxShadow: 'var(--sheet-shadow)',
          zIndex: 81,
          maxHeight: aboveKeyboard(
            draggableLabels
              ? scaledViewport === null
                ? 'calc(100dvh - env(safe-area-inset-top, 0px))'
                : `calc(${scaledViewport}px - env(safe-area-inset-top, 0px))`
              : '92vh',
            keyboardRoom,
          ),
          height: aboveKeyboard(
            draggableLabels
              ? compactDrag && !expanded
                ? undefined
                : expanded
                  ? scaledViewport === null
                    ? 'calc(100dvh - env(safe-area-inset-top, 0px))'
                    : `calc(${scaledViewport}px - env(safe-area-inset-top, 0px))`
                  : scaledViewport === null
                    ? 'min(70dvh, 620px)'
                    : `${Math.min(scaledViewport * 0.7, 620)}px`
              : undefined,
            keyboardRoom,
          ),
          overflowY: 'auto',
          boxSizing: 'border-box',
        }}
      >
        {draggableLabels ? (
          <div
            className={compactDrag ? 'sol-sheet-drag-header is-compact' : 'sol-sheet-drag-header'}
            onPointerDown={(event) => {
              if ((event.target as HTMLElement).closest('button')) return;
              if (event.pointerType === 'mouse' && event.button !== 0) return;
              if (beginDrag(event.pointerId, event.clientY, event.timeStamp))
                event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => moveDrag(event.pointerId, event.clientY, event.timeStamp)}
            onPointerUp={(event) => endDrag(event.pointerId, event.clientY)}
            onPointerCancel={(event) => cancelDrag(event.pointerId)}
          >
            <span className="sol-sheet-grip" aria-hidden="true" />
            <button
              type="button"
              onClick={() => changeExpanded(!expanded)}
              aria-expanded={expanded}
            >
              {expanded ? draggableLabels.collapse : draggableLabels.expand}
            </button>
            {hasClose && (
              <button
                type="button"
                aria-disabled={onClose ? undefined : true}
                onClick={() => {
                  if (onClose) closeRef.current();
                }}
              >
                {draggableLabels.close}
              </button>
            )}
          </div>
        ) : (
          <span
            style={{
              alignSelf: 'center',
              width: 40,
              height: 5,
              borderRadius: 3,
              background: 'var(--dashed)',
            }}
          />
        )}
        {children}
      </section>
    </>
  );
  return draggableLabels && onClient && typeof document !== 'undefined'
    ? createPortal(content, document.body)
    : content;
}

export type DialogKind = 'bad' | 'ok' | 'amb' | 'ink';

const DIALOG: Record<DialogKind, [string, string]> = {
  bad: ['var(--bad-bg)', 'var(--bad)'],
  ok: ['var(--ok-bg)', 'var(--ok-icon)'],
  amb: ['var(--amb-bg)', 'var(--amb-icon)'],
  ink: ['var(--soft)', 'var(--ink)'],
};

/** sol.py dialog(): centered alert dialog. */
export function SolDialog({
  icon,
  kind,
  title,
  text,
  actions,
  extra,
  describedBy,
  onClose,
  manageFocus = false,
}: {
  icon: SolIconName;
  kind: DialogKind;
  title: ReactNode;
  text: ReactNode;
  actions: ReactNode;
  extra?: ReactNode;
  describedBy?: string;
  onClose?: () => void;
  manageFocus?: boolean;
}) {
  const [bg, fg] = DIALOG[kind];
  const titleId = useId();
  const textId = useId();
  const extraId = useId();
  const ariaDescribedBy = [textId, extra ? extraId : undefined, describedBy]
    .filter(Boolean)
    .join(' ');
  const { overlayRef, onKeyDown } = useManagedOverlayFocus(manageFocus, 'last-control', onClose);
  return (
    <>
      <Backdrop onClose={onClose} />
      <section
        ref={overlayRef}
        className="sol-overlay-surface"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={ariaDescribedBy}
        tabIndex={manageFocus ? -1 : undefined}
        onKeyDown={onKeyDown}
        style={{
          position: 'fixed',
          left: 20,
          right: 20,
          top: '50%',
          transform: 'translateY(-50%)',
          maxWidth: 420,
          margin: '0 auto',
          padding: '24px 20px 20px',
          borderRadius: 28,
          background: 'var(--bg)',
          color: 'var(--ink)',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          boxShadow: 'var(--dialog-shadow)',
          zIndex: 81,
        }}
      >
        <span
          style={{
            width: 52,
            height: 52,
            borderRadius: '50%',
            background: bg,
            color: fg,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <SolIcon name={icon} size={24} sw={2.2} />
        </span>
        <h2
          id={titleId}
          style={{
            margin: 0,
            ...DISPLAY,
            fontSize: 24,
            fontWeight: 800,
            letterSpacing: -0.6,
            lineHeight: 1.1,
          }}
        >
          {title}
        </h2>
        <p
          id={textId}
          style={{
            margin: 0,
            fontSize: 14,
            fontWeight: 600,
            lineHeight: 1.5,
            color: 'var(--ink-2)',
          }}
        >
          {text}
        </p>
        {extra && <div id={extraId}>{extra}</div>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
          {actions}
        </div>
      </section>
    </>
  );
}

/** Renders `<b>` markers from catalog strings ("Tiene <b>48 guardias</b>…") as bold text. */
export function Rich({ text }: { text: string }) {
  const parts = text.split(/(<b>.*?<\/b>)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('<b>') ? <b key={i}>{p.slice(3, -4)}</b> : <span key={i}>{p}</span>,
      )}
    </>
  );
}

/** Shared Solsticio empty state (refs 32–35). */
export function SolEmptyState({
  art,
  title,
  body,
  action,
  onAction,
  paddingTop = 40,
}: {
  art: ReactNode;
  title: string;
  body: string;
  action: string;
  onAction: () => void;
  paddingTop?: number;
}) {
  return (
    <section
      style={{
        padding: `${paddingTop}px 30px 0px`,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 14,
        textAlign: 'center',
      }}
    >
      <div
        style={{
          height: 170,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {art}
      </div>
      <h2
        style={{
          margin: 0,
          ...DISPLAY,
          fontSize: 26,
          fontWeight: 800,
          letterSpacing: -0.8,
          lineHeight: 1.1,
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
          color: 'var(--ink-2)',
        }}
      >
        {body}
      </p>
      <div style={{ width: '100%', marginTop: 6 }}>
        <SolBtn kind="sun" h={56} icon="plus" onClick={onAction}>
          {action}
        </SolBtn>
      </div>
    </section>
  );
}

/** Sign-out confirmation bottom sheet (ref 31), shown from Ajustes once accounts exist in F3. */
export function LogoutSheet({
  pendingChanges,
  title,
  text,
  pendingText,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onClose,
  dragLabels,
}: {
  pendingChanges: number;
  title: string;
  text: string;
  pendingText: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  /** Same drag row labels as the other sheets (sheetDragLabels). */
  dragLabels?: { expand: string; collapse: string; close: string };
}) {
  return (
    <SolSheet gap={12} onClose={onClose} draggableLabels={dragLabels} compactDrag>
      <h2
        style={{
          margin: '4px 0 0',
          ...DISPLAY,
          fontSize: 28,
          fontWeight: 800,
          letterSpacing: -0.8,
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
          color: 'var(--ink-2)',
        }}
      >
        <Rich text={text} />
      </p>
      {pendingChanges > 0 && (
        <SolBanner kind="amb" icon="cloud_off" margin="0px">
          <Rich text={pendingText} />
        </SolBanner>
      )}
      <SolBtn kind="badsoft" icon="logout" onClick={onConfirm}>
        {confirmLabel}
      </SolBtn>
      <SolLink onClick={onClose}>{cancelLabel}</SolLink>
    </SolSheet>
  );
}
