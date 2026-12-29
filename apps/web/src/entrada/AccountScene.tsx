import {
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
  type TransitionEvent,
} from 'react';
import { prefersReducedMotion } from './sky';
import { Sky, SunFace } from './SunFace';
import { useSwipe } from './useSwipe';

/** What the sun behind the card does: it hides while a password is typed and spins while it waits. */
export type SunMood = 'idle' | 'hide' | 'busy';

/** The sky of the account screens and the sun that comes up behind the card. */
export function AccountSun({
  mood = 'idle',
  gaze = 0,
  side,
}: {
  mood?: SunMood;
  /** Where it looks, from -1 (left) to 1 (right): it follows the e-mail as it is typed. */
  gaze?: number;
  /** Over which of the two cards it stands; in the middle when there is only one. */
  side?: 0 | 1;
}) {
  return (
    <>
      <Sky />
      <div className="ent-peek" aria-hidden="true">
        <div className="ent-peek-roll" data-side={side} style={{ '--gaze': gaze } as CSSProperties}>
          <svg viewBox="-100 -100 200 200" className={`ent-peek-sun is-${mood}`}>
            <SunFace />
          </svg>
        </div>
      </div>
    </>
  );
}

/** A single card over the sky, for the steps that have no second card. */
export function AccountCard({ children }: { children: ReactNode }) {
  return <div className="ent-card ent-card--rise">{children}</div>;
}

/**
 * Two cards, one in front of the other, that change places with a tab or a sideways drag. Only
 * the card in front exists for the keyboard, screen readers and password managers.
 */
export function AccountDeck({
  current,
  labels,
  groupLabel,
  disabled = false,
  onChange,
  header,
  sun,
  children,
}: {
  current: 0 | 1;
  labels: readonly [string, string];
  groupLabel: string;
  disabled?: boolean;
  onChange: (next: 0 | 1) => void;
  header: (tabs: ReactNode) => ReactNode;
  sun: ReactNode;
  children: ReactNode;
}) {
  const card = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);
  const enterFrom = useRef<-1 | 0 | 1>(0);

  useLayoutEffect(() => {
    const from = enterFrom.current;
    enterFrom.current = 0;
    if (!from) return;
    card.current?.animate?.(
      [
        { transform: `translateX(${from * 70}%) rotate(${from * 5}deg) scale(.94)`, opacity: 0 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: 340, easing: 'cubic-bezier(.2,.9,.3,1.1)' },
    );
  }, [current]);

  const change = (direction: -1 | 1) => {
    const element = card.current;
    const next = current === 0 ? 1 : 0;
    if (disabled || leaving.current) return;
    if (!element?.animate || prefersReducedMotion()) {
      if (element) element.style.transform = '';
      onChange(next);
      return;
    }
    leaving.current = true;
    const out = element.animate(
      [
        { transform: element.style.transform || 'none' },
        { transform: `translateX(${direction * -115}%) rotate(${direction * -7}deg)` },
      ],
      { duration: 170, easing: 'ease-in', fill: 'forwards' },
    );
    const arrive = () => {
      if (!leaving.current) return;
      leaving.current = false;
      element.style.transform = '';
      enterFrom.current = direction;
      onChange(next);
      out.cancel();
    };
    out.onfinish = arrive;
    out.oncancel = arrive;
  };

  const swipe = useSwipe({
    onMove: (dx) => {
      if (!card.current || leaving.current) return;
      const pull = disabled ? dx * 0.15 : dx;
      card.current.classList.remove('is-returning');
      card.current.style.transform = `translateX(${pull}px) rotate(${pull * 0.02}deg)`;
    },
    onEnd: (commit) => {
      if (commit && !disabled) {
        change(commit);
        return;
      }
      if (!card.current || leaving.current) return;
      card.current.classList.add('is-returning');
      card.current.style.transform = '';
    },
  });

  const tabs = (
    <div className="ent-tabs" role="group" aria-label={groupLabel} data-current={current}>
      {labels.map((label, i) => (
        <button
          key={label}
          type="button"
          aria-pressed={current === i}
          disabled={disabled}
          onClick={() => {
            if (current !== i) change(i === 1 ? 1 : -1);
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <>
      {header(tabs)}
      {sun}
      <div className="ent-deck" {...swipe}>
        <div className="ent-card-behind" aria-hidden="true" />
        <div
          ref={card}
          className="ent-card ent-card--rise"
          onTransitionEnd={(event: TransitionEvent<HTMLDivElement>) => {
            if (event.target === event.currentTarget) {
              event.currentTarget.classList.remove('is-returning');
            }
          }}
        >
          {children}
        </div>
      </div>
    </>
  );
}
