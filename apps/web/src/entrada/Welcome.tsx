import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Capacitor, SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core';
import { COUNTRIES } from '@sun/core';
import { SolIcon } from '../components/Overlays';
import { SunMark } from '../components/Icons';
import { useSun } from '../data/SunContext';
import { weekStripFor } from '../guardias/registroModel';
import { syncStatusBarWithTheme, type ThemeMode } from '../theme';
import { vibrate } from '../ui/haptics';
import { useDesktop } from '../ui/useDesktop';
import {
  angleToHour,
  DAY_START,
  daylight,
  DIAL_SHIFT_HOURS,
  fitDial,
  hourToAngle,
  NIGHT_START,
  pointAngle,
  prefersReducedMotion,
  shortTurn,
  twoDigitHour,
} from './sky';
import { Sky, SunFace } from './SunFace';
import { useSwipe } from './useSwipe';

const PAGES = [0, 1, 2] as const;
type Page = (typeof PAGES)[number];

/** Example guardias of the second page: day index, then "d" (day) or "n" (night). */
const EXAMPLE_SHIFTS = ['0d', '2n', '4d'];
const EXAMPLE_COLORS = [
  '#0F9D8A',
  '#D6336C',
  '#2F6FED',
  '#8A5CF5',
  '#C98A00',
  '#E0532F',
  '#0F9D8A',
];
const EXAMPLE_DEBTS = [
  { key: 'ent.instA', color: '#0F9D8A', amount: 1_800_000 },
  { key: 'ent.instB', color: '#8A5CF5', amount: 1_200_000 },
  { key: 'ent.instC', color: '#E0532F', amount: 900_000 },
] as const;

const DIAL_R = 138;
/** Space over and under the sun and under the text (see .ent-dial and .ent-page). */
const DIAL_MARGINS = 38;
const TICKS = Array.from({ length: 24 }, (_, i) => i);

/** The dark theme starts at night. Read from the setting: the page gets its theme after this. */
function startsByDay(theme: ThemeMode): boolean {
  if (theme !== 'auto') return theme === 'claro';
  return (
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function' ||
    !window.matchMedia('(prefers-color-scheme: dark)').matches
  );
}

/**
 * The way into Sun: one sky and one sun shared by three pages passed with the finger. The sun is
 * the 24-hour dial of the shift form; turning it changes the hour and the sky with it.
 */
export function Welcome({
  onSignIn,
  onCreateAccount,
}: {
  onSignIn: () => void;
  onCreateAccount: () => void;
}) {
  const { state } = useSun();
  const { t, country, today } = state;
  const cfg = COUNTRIES[country];
  const desktop = useDesktop();

  const [page, setPage] = useState<Page>(0);
  const [hour, setHour] = useState(() =>
    startsByDay(state.prefs.theme) ? DAY_START : NIGHT_START,
  );
  const [turned, setTurned] = useState(false);
  const [showCountries, setShowCountries] = useState(false);
  const [shifts, setShifts] = useState<ReadonlySet<string>>(() => new Set(EXAMPLE_SHIFTS));
  const [paid, setPaid] = useState<ReadonlySet<number>>(() => new Set([0]));

  const root = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const dial = useRef<HTMLDivElement>(null);
  const arc = useRef<SVGCircleElement>(null);
  const knob = useRef<SVGGElement>(null);
  const face = useRef<SVGGElement>(null);
  const mark = useRef<SVGGElement>(null);
  /** The dial turns with the finger, so the page never re-renders while something moves. */
  const live = useRef({ page: 0, angle: hourToAngle(hour), sweep: 180, tiltX: 0, tiltY: 0 });
  const target = useRef({ ...live.current });
  const holding = useRef(false);
  const frame = useRef(0);

  const byDay = daylight(hourToAngle(hour)) > 0.5;

  const paint = useCallback(() => {
    const { page: at, angle, sweep, tiltX, tiltY } = live.current;
    // On the other two pages the arc counts from the top instead of showing the hour.
    const start = angle * Math.max(0, 1 - at);
    root.current?.style.setProperty('--day', String(daylight(angle)));
    if (track.current) track.current.style.transform = `translate3d(${at * -100}%, 0, 0)`;
    if (dial.current) {
      dial.current.style.setProperty('--away', String(Math.min(1, Math.max(0, at))));
      dial.current.style.setProperty('--hours', String(Math.max(0, 1 - at * 2)));
    }
    arc.current?.setAttribute('transform', `rotate(${start - 90})`);
    arc.current?.setAttribute('stroke-dasharray', `${Math.max(0, sweep)} 360`);
    arc.current?.setAttribute('opacity', sweep < 1 ? '0' : '1');
    knob.current?.setAttribute('transform', `rotate(${angle})`);
    mark.current?.setAttribute('transform', `translate(${tiltX} ${tiltY})`);
  }, []);

  /** Runs only while something is still moving towards its place. */
  const run = useCallback(() => {
    if (frame.current || typeof requestAnimationFrame !== 'function') return;
    if (prefersReducedMotion()) {
      live.current = { ...target.current };
      paint();
      return;
    }
    let last = 0;
    const step = (now: number) => {
      const elapsed = last ? Math.min(48, now - last) : 16;
      last = now;
      let moving = false;
      for (const key of ['page', 'angle', 'sweep', 'tiltX', 'tiltY'] as const) {
        const gap = target.current[key] - live.current[key];
        const close = key === 'page' ? 0.0008 : 0.05;
        if (Math.abs(gap) < close) {
          live.current[key] = target.current[key];
        } else {
          live.current[key] += gap * (1 - Math.exp(-elapsed / (key === 'sweep' ? 130 : 85)));
          moving = true;
        }
      }
      paint();
      frame.current = moving ? requestAnimationFrame(step) : 0;
    };
    frame.current = requestAnimationFrame(step);
  }, [paint]);

  useEffect(() => {
    // The sun comes up: from half a turn before to its hour.
    if (!prefersReducedMotion()) {
      live.current.angle = target.current.angle - 75;
      live.current.sweep = 0;
    }
    paint();
    run();
    return () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [paint, run]);

  // The sun takes what the texts and the buttons leave free, so the page fits the screen whatever
  // its height, the phone's bars and the size of the letters. Only below the smallest sun it scrolls.
  useLayoutEffect(() => {
    const page = root.current;
    const stage = viewport.current;
    if (!page || !stage || typeof ResizeObserver !== 'function') return;
    const fit = () => {
      if (desktop) {
        stage.style.removeProperty('--dial');
        stage.style.removeProperty('--small');
        return;
      }
      const free = window.innerHeight - (page.offsetHeight - stage.offsetHeight);
      const [first = 0, ...others] = Array.from(track.current?.children ?? [], (section) => {
        const from = section.firstElementChild as HTMLElement;
        const to = section.lastElementChild as HTMLElement;
        return to.offsetTop + to.offsetHeight - from.offsetTop;
      });
      if (!first) return;
      const { dial, small } = fitDial({
        width: stage.clientWidth,
        firstPage: free - first - DIAL_MARGINS,
        otherPages: free - Math.max(...others) - DIAL_MARGINS,
      });
      stage.style.setProperty('--dial', `${dial}px`);
      stage.style.setProperty('--small', String(small));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(page);
    page.querySelectorAll('.ent-page > *, .ent-actions').forEach((el) => observer.observe(el));
    window.addEventListener('resize', fit);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [desktop]);

  const paidTotal = EXAMPLE_DEBTS.reduce((sum, d, i) => sum + (paid.has(i) ? d.amount : 0), 0);
  const total = EXAMPLE_DEBTS.reduce((sum, d) => sum + d.amount, 0);
  useEffect(() => {
    target.current.page = page;
    target.current.sweep =
      page === 0 ? 180 : page === 1 ? (shifts.size / 14) * 360 : (paidTotal / total) * 360;
    run();
  }, [page, shifts, paidTotal, total, run]);

  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return;
    void SystemBars.setStyle({
      bar: SystemBarType.StatusBar,
      style: byDay ? SystemBarsStyle.Light : SystemBarsStyle.Dark,
    }).catch(() => {});
  }, [byDay]);
  useEffect(() => syncStatusBarWithTheme, []);

  const turnTo = (angle: number) => {
    target.current.angle += shortTurn(target.current.angle, angle);
    const next = angleToHour(target.current.angle);
    if (next !== hour) {
      vibrate(4);
      setHour(next);
    }
    setTurned(true);
    run();
  };
  const settle = () => {
    if (!holding.current) return;
    holding.current = false;
    dial.current?.classList.remove('is-held');
    target.current.angle = Math.round(target.current.angle / 15) * 15;
    run();
  };
  const fingerAngle = (event: ReactPointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const dx = event.clientX - (box.left + box.width / 2);
    const dy = event.clientY - (box.top + box.height / 2);
    return { angle: pointAngle(dx, dy), distance: Math.hypot(dx, dy) / (box.width / 2 || 1) };
  };
  const onDialKey = (event: ReactKeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (!by) return;
    event.preventDefault();
    turnTo(hourToAngle(hour + by));
  };

  const cheer = () => {
    vibrate(10);
    if (prefersReducedMotion()) return;
    face.current?.animate?.(
      [
        { transform: 'scale(1) rotate(0deg)' },
        { transform: 'scale(0.86) rotate(-14deg)', offset: 0.2 },
        { transform: 'scale(1.16) rotate(200deg)', offset: 0.65 },
        { transform: 'scale(1) rotate(360deg)' },
      ],
      { duration: 720, easing: 'cubic-bezier(.3,.7,.3,1)' },
    );
  };

  /** Sun looks at the finger or the mouse. */
  const lookAt = (event: ReactPointerEvent<HTMLElement>) => {
    const box = dial.current?.getBoundingClientRect();
    if (!box) return;
    const dx = event.clientX - (box.left + box.width / 2);
    const dy = event.clientY - (box.top + box.height / 2);
    const far = Math.max(1, Math.hypot(dx, dy));
    const reach = Math.min(12, far / 14);
    target.current.tiltX = (dx / far) * reach;
    target.current.tiltY = (dy / far) * reach;
    run();
  };

  const go = (next: number) => {
    if (next > 2) {
      target.current.page = 2;
      run();
      onCreateAccount();
      return;
    }
    const to = Math.max(0, next) as Page;
    target.current.page = to;
    setPage(to);
    run();
  };
  const swipe = useSwipe({
    onMove: (dx) => {
      const width = viewport.current?.clientWidth || 1;
      const at = page - dx / width;
      // Past either end the page resists the finger.
      const held = at < 0 ? at * 0.3 : at > 2 ? 2 + (at - 2) * 0.3 : at;
      target.current.page = held;
      live.current.page = held;
      run();
      paint();
    },
    onEnd: (commit) => go(page + commit),
  });

  const week = useMemo(() => weekStripFor(today), [today]);
  const toggle = <T,>(set: ReadonlySet<T>, item: T) => {
    const next = new Set(set);
    if (!next.delete(item)) next.add(item);
    return next;
  };

  const start = twoDigitHour(hour);
  const end = twoDigitHour(hour + DIAL_SHIFT_HOURS);
  const jornada = t.t(byDay ? 'jornada.diurna' : 'jornada.nocturna');

  return (
    <div
      ref={root}
      className="ent sol-onb-welcome"
      data-sky={byDay ? 'day' : 'night'}
      style={{ '--day': byDay ? 1 : 0 } as CSSProperties}
      onPointerMove={lookAt}
    >
      <Sky />
      <header className="ent-top">
        <span className="ent-brand" data-testid="onb-welcome-brand">
          <SunMark size={30} bg="currentColor" />
          <b>{t.t('app.name')}</b>
        </span>
        <button
          type="button"
          className="ent-country"
          aria-expanded={showCountries}
          onClick={() => setShowCountries((v) => !v)}
        >
          <b>{cfg.code}</b>
          {t.t(cfg.nameKey)}
        </button>
        {showCountries && (
          <p className="ent-country-note" role="status">
            <b>{t.t('onb.countryMeta')}</b>
            {t.t('onb.moreSoon')}
          </p>
        )}
      </header>

      <div className="ent-stage" ref={viewport} data-page={page} {...swipe}>
        <div className="ent-dial" ref={dial} data-testid="onb-welcome-ring">
          <svg viewBox="-150 -150 300 300" aria-hidden="true">
            <circle className="ent-ring" r={DIAL_R} />
            <g className="ent-ticks">
              {TICKS.map((h) => (
                <rect
                  key={h}
                  x="-1"
                  y={h % 6 === 0 ? -122 : -119}
                  width="2"
                  height={h % 6 === 0 ? 9 : 4}
                  rx="1"
                  transform={`rotate(${h * 15})`}
                />
              ))}
            </g>
            <circle ref={arc} className="ent-arc" r={DIAL_R} pathLength={360} />
            <g ref={knob} className="ent-knob">
              <circle cy={-DIAL_R} r="12" />
              <circle cy={-DIAL_R} r="5" />
            </g>
            <g ref={face} className="ent-face-spin">
              <g ref={mark}>
                <SunFace />
              </g>
            </g>
          </svg>
          {page === 0 ? (
            <div
              className="ent-turn"
              role="slider"
              tabIndex={0}
              data-own-gesture=""
              aria-label={t.t('ent.turnLabel')}
              aria-valuemin={0}
              aria-valuemax={23}
              aria-valuenow={hour}
              aria-valuetext={t.t('ent.turnValue', { start, end, jornada })}
              onKeyDown={onDialKey}
              onPointerDown={(event) => {
                if (!event.isPrimary || event.button !== 0) return;
                const { angle, distance } = fingerAngle(event);
                if (distance < 0.42) {
                  cheer();
                  return;
                }
                holding.current = true;
                dial.current?.classList.add('is-held');
                event.currentTarget.setPointerCapture?.(event.pointerId);
                turnTo(angle);
              }}
              onPointerMove={(event) => {
                if (holding.current) turnTo(fingerAngle(event).angle);
              }}
              onPointerUp={settle}
              onPointerCancel={settle}
              onLostPointerCapture={settle}
            />
          ) : (
            <button
              type="button"
              className="ent-turn"
              aria-label={t.t('ent.cheer')}
              onClick={cheer}
            />
          )}
        </div>

        <div className="ent-track" ref={track}>
          <section className="ent-page ent-page--first" inert={page !== 0}>
            <p className="ent-hours" data-idle={turned ? undefined : ''}>
              <b>
                {start} – {end}
              </b>
              <span>{turned ? jornada : t.t('ent.turnHint')}</span>
            </p>
            <h1>{t.t('onb.heading')}</h1>
          </section>

          <section className="ent-page" inert={page !== 1}>
            <h2>{t.t('ent.weekTitle')}</h2>
            <p>{t.t('ent.weekLead')}</p>
            <div className="ent-week">
              {week.map((iso, i) => (
                <div key={iso} className="ent-dayCell">
                  <span className="ent-dayNum">{Number.parseInt(iso.slice(8, 10), 10)}</span>
                  {(['d', 'n'] as const).map((half) => {
                    const id = `${i}${half}`;
                    const on = shifts.has(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={on}
                        aria-label={`${t.date(iso, { weekday: 'long', day: 'numeric' })}, ${t.t(
                          half === 'd' ? 'jornada.diurna' : 'jornada.nocturna',
                        )}`}
                        style={{ '--inst': EXAMPLE_COLORS[i] } as CSSProperties}
                        onClick={() => {
                          vibrate(8);
                          setShifts((current) => toggle(current, id));
                        }}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
            <p className="ent-sum" aria-live="polite">
              {t.t('ent.weekSum', { count: shifts.size, hours: shifts.size * DIAL_SHIFT_HOURS })}
            </p>
          </section>

          <section className="ent-page" inert={page !== 2}>
            <h2>{t.t('ent.moneyTitle')}</h2>
            <p>{t.t('ent.moneyLead')}</p>
            <div className="ent-debts">
              {EXAMPLE_DEBTS.map((debt, i) => {
                const on = paid.has(i);
                return (
                  <button
                    key={debt.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      vibrate(8);
                      if (!on && paid.size === EXAMPLE_DEBTS.length - 1) cheer();
                      setPaid((current) => toggle(current, i));
                    }}
                  >
                    <i style={{ background: debt.color }} />
                    <span>
                      <b>{t.t(debt.key)}</b>
                      {t.t(on ? 'ent.paid' : 'ent.pending')}
                    </span>
                    <b className="ent-amount">{t.money(debt.amount)}</b>
                    <span className="ent-check" aria-hidden="true">
                      <SolIcon name="check" size={14} sw={3.2} />
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="ent-sum" aria-live="polite">
              {paidTotal === total
                ? t.t('ent.allPaid')
                : t.t('ent.owed', { amount: t.money(total - paidTotal) })}
            </p>
          </section>
        </div>
      </div>

      <section className="ent-actions" data-testid="onb-welcome-actions">
        <div className="ent-dots">
          {PAGES.map((n) => (
            <button
              key={n}
              type="button"
              aria-label={t.t('ent.page', { n: n + 1 })}
              aria-current={n === page ? 'true' : undefined}
              onClick={() => go(n)}
            >
              <i />
            </button>
          ))}
        </div>
        <button
          type="button"
          className="ent-cta"
          data-guest-migration-focus="onboarding"
          onClick={onSignIn}
        >
          {t.t('cuenta.loginCta')}
          <SolIcon name="arrow" size={19} sw={2.6} />
        </button>
        <button type="button" className="ent-new" onClick={onCreateAccount}>
          <SunMark size={38} bg="#FF7A1A" crescent="#1D1B2C" />
          <span>
            <b>{t.t('onb.createAccount')}</b>
            {t.t('ent.newSub')}
          </span>
          <SolIcon name="fwd" size={18} sw={2.4} />
        </button>
      </section>
    </div>
  );
}
