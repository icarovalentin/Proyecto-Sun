import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  COUNTRIES,
  DEFAULT_TIMES,
  formatNumber,
  parseMoney,
  rateFor,
  type Amount,
  type Jornada,
  type Rates,
  type TipoDia,
} from '@sun/core';
import { PersonalPlanScreen } from '../plan/PersonalPlanScreen';
import { needsPersonalPlan, usePersonalPlan } from '../plan/personalPlan';
import { useSun } from '../data/SunContext';
import { ValidationException } from '../data/store';
import type { AppRoute } from '../routes';
import { INSTITUTION_COLORS } from '../theme';
import { DISPLAY, PATH, Svg, circleBtn, eyebrow } from '../ui/sol';
import { LockedError } from '@sun/data';
import { Rich, SolBtn, SolDialog, SolIcon } from '../components/Overlays';
import { useDirtyForm } from '../pwa/swUpdate';
import { useLeaveGuard } from '../ui/useLeaveGuard';

export interface InstitucionScreenProps {
  institutionId?: string | null;
  onNavigate: (route: AppRoute, opts?: { institutionId?: string }) => void;
}

type RateMatrixText = Record<Jornada, Record<TipoDia, string>>;

function toRateText(
  rates: Rates | undefined,
  decimals: number,
  thousandsSep: string,
  decSep: string,
): RateMatrixText {
  const fmt = (v: Amount | null | undefined) =>
    v !== null && v !== undefined
      ? formatNumber(v, {
          code: '',
          symbol: '',
          decimals,
          thousandsSeparator: thousandsSep,
          decimalSeparator: decSep,
          symbolSpacing: '',
        })
      : '';
  return {
    diurna: {
      semana: fmt(rates?.diurna.semana),
      finde: fmt(rates?.diurna.finde),
      feriado: fmt(rates?.diurna.feriado),
    },
    nocturna: {
      semana: fmt(rates?.nocturna.semana),
      finde: fmt(rates?.nocturna.finde),
      feriado: fmt(rates?.nocturna.feriado),
    },
  };
}

/**
 * EX-47: one institution is free; a new one asks for the personal plan when the limit is on. Once
 * the form showed it stays, so an answer that arrives late never throws away what was typed.
 */
export function InstitucionScreen(props: InstitucionScreenProps) {
  const { state, auth } = useSun();
  const plan = usePersonalPlan(auth.user?.id);
  const blocked = !props.institutionId && needsPersonalPlan(plan, state.institutions.length);
  const [open, setOpen] = useState(!blocked);
  if (!blocked && !open) setOpen(true);
  if (!open) return <PersonalPlanScreen onBack={() => props.onNavigate('perfil')} />;
  return <InstitucionForm {...props} />;
}

/**
 * Solsticio institution editor, ported 1:1 from docs/visual-reference/html/09-editar-institucion.html:
 * name, 8 colours, 6 hourly rates with inheritance placeholders (R5/D16), default times
 * and pay day 1–28. "Eliminar" (existing institutions only) sits below the fold.
 */
function InstitucionForm({ institutionId, onNavigate }: InstitucionScreenProps) {
  const { store, state } = useSun();
  const { t, country, institutions, guardias } = state;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteLocked, setDeleteLocked] = useState(false);
  const [rateWarning, setRateWarning] = useState<{
    key: string;
    tipoDia: string;
    jornada: string;
    rate: Amount;
    baseRate: Amount;
    ratio: number;
  } | null>(null);
  const [showRateConfirm, setShowRateConfirm] = useState(false);
  const currency = COUNTRIES[country].currency;

  const existing = useMemo(
    () => (institutionId ? institutions.find((i) => i.id === institutionId) : undefined),
    [institutionId, institutions],
  );
  const own = existing ? guardias.filter((g) => g.institutionId === existing.id) : [];
  const ownCount = own.length;
  const ownTotal = own.reduce((acc, g) => acc + g.amount, 0);

  const [initialSnapshot] = useState(() => ({
    name: existing?.name ?? '',
    color: existing?.color ?? INSTITUTION_COLORS[0].hex,
    rateText: toRateText(
      existing?.rates,
      currency.decimals,
      currency.thousandsSeparator,
      currency.decimalSeparator,
    ),
    diurnaStart: existing?.times.diurna.start ?? DEFAULT_TIMES.diurna.start,
    diurnaEnd: existing?.times.diurna.end ?? DEFAULT_TIMES.diurna.end,
    nocturnaStart: existing?.times.nocturna.start ?? DEFAULT_TIMES.nocturna.start,
    nocturnaEnd: existing?.times.nocturna.end ?? DEFAULT_TIMES.nocturna.end,
    diaPago: existing?.diaPago ?? 10,
  }));

  const [name, setName] = useState(initialSnapshot.name);
  const [color, setColor] = useState(initialSnapshot.color);
  const [rateText, setRateText] = useState<RateMatrixText>(initialSnapshot.rateText);
  const [diurnaStart, setDiurnaStart] = useState(initialSnapshot.diurnaStart);
  const [diurnaEnd, setDiurnaEnd] = useState(initialSnapshot.diurnaEnd);
  const [nocturnaStart, setNocturnaStart] = useState(initialSnapshot.nocturnaStart);
  const [nocturnaEnd, setNocturnaEnd] = useState(initialSnapshot.nocturnaEnd);
  const [diaPago, setDiaPago] = useState(initialSnapshot.diaPago);
  const [errors, setErrors] = useState<string[]>([]);
  const errorsRef = useRef<HTMLElement>(null);
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);

  // The save button stays at the bottom and the reasons show at the top: go to them.
  useEffect(() => {
    if (errors.length > 0) errorsRef.current?.focus();
  }, [errors]);

  const dirty =
    name !== initialSnapshot.name ||
    color !== initialSnapshot.color ||
    diurnaStart !== initialSnapshot.diurnaStart ||
    diurnaEnd !== initialSnapshot.diurnaEnd ||
    nocturnaStart !== initialSnapshot.nocturnaStart ||
    nocturnaEnd !== initialSnapshot.nocturnaEnd ||
    diaPago !== initialSnapshot.diaPago ||
    rateText.diurna.semana !== initialSnapshot.rateText.diurna.semana ||
    rateText.diurna.finde !== initialSnapshot.rateText.diurna.finde ||
    rateText.diurna.feriado !== initialSnapshot.rateText.diurna.feriado ||
    rateText.nocturna.semana !== initialSnapshot.rateText.nocturna.semana ||
    rateText.nocturna.finde !== initialSnapshot.rateText.nocturna.finde ||
    rateText.nocturna.feriado !== initialSnapshot.rateText.nocturna.feriado;
  useDirtyForm(dirty);
  const { guard, leaveDialog } = useLeaveGuard(t, dirty);

  const parseField = (raw: string): Amount | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    return parseMoney(trimmed, currency);
  };

  const parsedBase = parseField(rateText.diurna.semana) ?? 0;
  const liveRates: Rates = {
    diurna: {
      semana: parsedBase,
      finde: parseField(rateText.diurna.finde),
      feriado: parseField(rateText.diurna.feriado),
    },
    nocturna: {
      semana: parseField(rateText.nocturna.semana),
      finde: parseField(rateText.nocturna.finde),
      feriado: parseField(rateText.nocturna.feriado),
    },
  };

  const updateRate = (j: Jornada, td: TipoDia, value: string) => {
    setRateText((prev) => ({
      ...prev,
      [j]: { ...prev[j], [td]: value },
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);

    // Catch non-empty unparseable rate fields immediately
    const localErrors: string[] = [];
    for (const j of ['diurna', 'nocturna'] as const) {
      for (const td of ['semana', 'finde', 'feriado'] as const) {
        const raw = rateText[j][td].trim();
        if (raw && parseMoney(raw, currency) === null) {
          localErrors.push('error.institution.rateInvalid');
        }
      }
    }
    if (localErrors.length) {
      setErrors([...new Set(localErrors)]);
      return;
    }

    // Pre-confirmation: validate draft for rate warnings
    const validation = store.validateInstitutionDraft({
      name: name.trim(),
      color,
      rates: liveRates,
      times: {
        diurna: { start: diurnaStart, end: diurnaEnd },
        nocturna: { start: nocturnaStart, end: nocturnaEnd },
      },
      diaPago,
    });
    if (validation.rateWarning) {
      setRateWarning(validation.rateWarning);
      setShowRateConfirm(true);
      return;
    }

    await doSave();
  };

  const doSave = async () => {
    // A second tap while the first is being saved would create the institution twice.
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await store.saveInstitution(
        {
          name: name.trim(),
          color,
          rates: liveRates,
          times: {
            diurna: { start: diurnaStart, end: diurnaEnd },
            nocturna: { start: nocturnaStart, end: nocturnaEnd },
          },
          diaPago,
        },
        existing?.id,
      );
      onNavigate('perfil');
    } catch (err) {
      setErrors(err instanceof ValidationException ? err.errors : ['onb.saveError']);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!existing) return;
    try {
      await store.removeInstitution(existing.id);
      onNavigate('perfil');
    } catch (err) {
      if (err instanceof LockedError) {
        setDeleteLocked(true);
        return;
      }
      setConfirmDelete(false);
      setErrors(['inst.deleteFailed']);
    }
  };

  const rows: ReadonlyArray<{ key: TipoDia; label: string }> = [
    { key: 'semana', label: t.t('tipoDia.semana') },
    { key: 'finde', label: t.t('tipoDia.finde') },
    { key: 'feriado', label: t.t('tipoDia.feriado') },
  ];

  // Ref 41: with no base rate yet, empty cells say what they inherit ("= diurna", "= hábil").
  const inheritedPlaceholder = (j: Jornada, td: TipoDia): string => {
    if (j === 'diurna' && td === 'semana') return '';
    if (parsedBase <= 0) {
      return td === 'semana' ? t.t('inst.inheritDiurna') : t.t('inst.inheritWeekday');
    }
    return `= ${formatNumber(rateFor(liveRates, j, td), currency)}`;
  };

  const hint = t.t('inst.ratesHint', { example: '\u0000' }).split('\u0000');
  const example = t.money(parsedBase > 0 ? parsedBase * 12 : 900_000);

  const sec = (gap: number, top = 14): CSSProperties => ({
    padding: `${top}px 16px 0px`,
    display: 'flex',
    flexDirection: 'column',
    gap,
  });
  const matrixRow: CSSProperties = {
    display: 'grid',
    gridTemplateColumns: '86px repeat(2, minmax(0px, 1fr))',
    gap: 8,
    alignItems: 'center',
  };
  const cell = (empty: boolean): CSSProperties => ({
    height: 42,
    borderRadius: 12,
    background: empty ? 'transparent' : 'var(--bg)',
    border: empty ? '1.5px dashed var(--dashed)' : 'none',
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    padding: '0px 10px',
    fontSize: 14,
    fontWeight: 800,
    boxSizing: 'border-box',
  });
  const cellInput: CSSProperties = {
    width: '100%',
    minWidth: 0,
    border: 'none',
    background: 'transparent',
    font: '800 14px Manrope, sans-serif',
    color: 'var(--ink)',
    padding: 0,
    outline: 'none',
  };
  const timeBox: CSSProperties = {
    height: 44,
    borderRadius: 14,
    border: '1.5px solid var(--line)',
    background: 'var(--cell)',
    font: '800 14px Manrope, sans-serif',
    color: 'var(--ink)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    boxSizing: 'border-box',
  };
  const stepBtn: CSSProperties = {
    width: 40,
    height: 40,
    borderRadius: '50%',
    border: 'none',
    background: 'var(--soft)',
    font: '800 18px Manrope, sans-serif',
    color: 'var(--ink)',
    flexShrink: 0,
  };

  const openPicker = (e: React.MouseEvent<HTMLInputElement>) => {
    try {
      e.currentTarget.showPicker?.();
    } catch {
      /* focus fallback: the native field still takes keyboard input */
    }
  };

  const timePair = (
    label: string,
    start: string,
    end: string,
    setStart: (v: string) => void,
    setEnd: (v: string) => void,
  ) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={eyebrow}>{label}</span>
      <div style={{ ...timeBox, position: 'relative' }}>
        {start} → {end}
        <input
          type="time"
          className="sol-time-hit"
          aria-label={`${label} ${t.t('reg.startTime')}`}
          value={start}
          onClick={openPicker}
          onChange={(e) => e.target.value && setStart(e.target.value)}
          style={{ left: 0 }}
        />
        <input
          type="time"
          className="sol-time-hit"
          aria-label={`${label} ${t.t('reg.endTime')}`}
          value={end}
          onClick={openPicker}
          onChange={(e) => e.target.value && setEnd(e.target.value)}
          style={{ right: 0 }}
        />
      </div>
    </div>
  );

  return (
    <form
      onSubmit={(e) => void handleSave(e)}
      style={{
        minHeight: '100dvh',
        boxSizing: 'border-box',
        background: 'var(--bg)',
        color: 'var(--ink)',
        fontFamily: 'Manrope, system-ui, sans-serif',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px 0px' }}>
        <button
          type="button"
          aria-label={t.t('nav.back')}
          onClick={() => guard(() => onNavigate('perfil'))}
          style={circleBtn}
        >
          <Svg size={20} sw={2.2}>
            {PATH.back}
          </Svg>
        </button>
        <h1
          style={{
            margin: 0,
            fontFamily: DISPLAY,
            fontSize: 22,
            fontWeight: 800,
            letterSpacing: -0.4,
            flex: '1 1 0%',
          }}
        >
          {existing ? t.t('inst.titleEdit') : t.t('inst.titleNew')}
        </h1>
      </header>

      {errors.length > 0 && (
        <section
          ref={errorsRef}
          role="alert"
          tabIndex={-1}
          style={{
            margin: '14px 16px 0px',
            padding: '12px 14px',
            borderRadius: 18,
            background: 'var(--bad-bg)',
            color: 'var(--bad-dark)',
            display: 'flex',
            gap: 10,
            alignItems: 'flex-start',
            fontSize: 12.5,
            fontWeight: 700,
            lineHeight: 1.4,
          }}
        >
          <Svg size={18} sw={2.2} style={{ flexShrink: 0 }}>
            {PATH.alert}
          </Svg>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {errors.map((err) => (
              <span key={err}>{t.t(err)}</span>
            ))}
          </span>
        </section>
      )}

      <section style={sec(6)}>
        <label htmlFor="inst-nombre" style={eyebrow}>
          {t.t('inst.nameLabel')}
        </label>
        <input
          id="inst-nombre"
          value={name}
          placeholder={t.t('inst.namePlaceholder')}
          onChange={(e) => setName(e.target.value)}
          style={{
            height: 48,
            borderRadius: 16,
            border: '1.5px solid var(--line)',
            background: 'var(--cell)',
            padding: '0px 14px',
            font: '700 15px Manrope, sans-serif',
            color: 'var(--ink)',
            boxSizing: 'border-box',
          }}
        />
      </section>

      <section style={sec(8)}>
        <span style={eyebrow}>{t.t('inst.colorLabel')}</span>
        <div
          role="radiogroup"
          aria-label={t.t('inst.colorLabel')}
          style={{ display: 'flex', justifyContent: 'space-between' }}
        >
          {INSTITUTION_COLORS.map((c) => {
            const active = c.hex.toLowerCase() === color.toLowerCase();
            const bg = c.hex === '#3E3A4D' ? 'var(--ink-2)' : c.hex;
            return (
              <button
                key={c.hex}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={c.label}
                onClick={() => setColor(c.hex)}
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: '50%',
                  border: 'none',
                  padding: 0,
                  background: bg,
                  boxShadow: active ? `var(--bg) 0px 0px 0px 3px, ${bg} 0px 0px 0px 5.5px` : 'none',
                }}
              />
            );
          })}
        </div>
      </section>

      <section style={sec(8, 16)}>
        <span style={eyebrow}>{t.t('inst.ratesLabel')}</span>
        <div
          style={{
            padding: 12,
            borderRadius: 22,
            background: 'var(--cell)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={matrixRow}>
            <span />
            <span
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 12,
                fontWeight: 800,
                color: 'var(--sol-ink)',
              }}
            >
              <Svg size={15} sw={2.2} join={false}>
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
              </Svg>
              {t.t('jornada.diurna')}
            </span>
            <span
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 12,
                fontWeight: 800,
                color: 'var(--ink)',
              }}
            >
              <Svg size={14} sw={2.2}>
                <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
              </Svg>
              {t.t('jornada.nocturna')}
            </span>
          </div>

          {rows.map((r) => {
            const dVal = rateText.diurna[r.key];
            const nVal = rateText.nocturna[r.key];
            const dEmpty = r.key !== 'semana' && !dVal.trim();
            const nEmpty = !nVal.trim();
            return (
              <div key={r.key} style={matrixRow}>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink-2)' }}>
                  {r.label}
                </span>
                <label style={cell(dEmpty)}>
                  <span style={{ color: 'var(--muted)', fontWeight: 700 }}>{currency.symbol}</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label={`${r.label}, ${t.t('jornada.diurna')}`}
                    value={dVal}
                    placeholder={inheritedPlaceholder('diurna', r.key)}
                    onChange={(e) => updateRate('diurna', r.key, e.target.value)}
                    style={cellInput}
                  />
                </label>
                <label style={cell(nEmpty)}>
                  <span style={{ color: 'var(--muted)', fontWeight: 700 }}>{currency.symbol}</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label={`${r.label}, ${t.t('jornada.nocturna')}`}
                    value={nVal}
                    placeholder={inheritedPlaceholder('nocturna', r.key)}
                    onChange={(e) => updateRate('nocturna', r.key, e.target.value)}
                    style={cellInput}
                  />
                </label>
              </div>
            );
          })}

          <span
            style={{ fontSize: 11.5, fontWeight: 600, lineHeight: '1.4', color: 'var(--muted)' }}
          >
            {existing ? (
              <>
                {hint[0]}
                <b style={{ color: 'var(--ink)' }}>{example}</b>
                {hint[1]}
              </>
            ) : (
              t.t('inst.ratesHintNew')
            )}
          </span>
        </div>
      </section>

      {/* Ref 41 (new institution) has no time rows: defaults apply until the user edits it (ref 09). */}
      {existing && (
        <section
          style={{
            padding: '14px 16px 0px',
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0px, 1fr))',
            gap: 10,
          }}
        >
          {timePair(t.t('inst.timesDiurna'), diurnaStart, diurnaEnd, setDiurnaStart, setDiurnaEnd)}
          {timePair(
            t.t('inst.timesNocturna'),
            nocturnaStart,
            nocturnaEnd,
            setNocturnaStart,
            setNocturnaEnd,
          )}
        </section>
      )}

      <section
        style={{
          margin: '14px 16px 0px',
          padding: '8px 8px 8px 14px',
          borderRadius: 18,
          background: 'var(--cell)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <span style={{ flex: '1 1 0%', display: 'flex', flexDirection: 'column' }}>
          <b style={{ fontSize: 14 }}>{t.t('inst.payDay')}</b>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>
            {t.t('inst.payDaySub')}
          </span>
        </span>
        <button
          type="button"
          aria-label={t.t('inst.payDayPrev')}
          onClick={() => setDiaPago((d) => (d > 1 ? d - 1 : 1))}
          style={stepBtn}
        >
          −
        </button>
        <span
          style={{
            minWidth: 34,
            textAlign: 'center',
            fontFamily: DISPLAY,
            fontSize: 22,
            fontWeight: 800,
          }}
        >
          {diaPago}
        </span>
        <button
          type="button"
          aria-label={t.t('inst.payDayNext')}
          onClick={() => setDiaPago((d) => (d < 28 ? d + 1 : 28))}
          style={stepBtn}
        >
          +
        </button>
      </section>

      {existing && (
        <button
          type="button"
          onClick={() =>
            guard(() => onNavigate('institucion-informe', { institutionId: existing.id }))
          }
          style={{
            margin: '12px 16px 0px',
            minHeight: 56,
            padding: '10px 16px',
            borderRadius: 22,
            border: 'none',
            background: 'var(--cell)',
            color: 'var(--ink)',
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            textAlign: 'left',
            fontFamily: 'inherit',
          }}
        >
          <SolIcon name="doc" size={20} sw={2} style={{ flexShrink: 0 }} />
          <div style={{ flex: '1 1 0%', display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 15, fontWeight: 700 }}>{t.t('instInfo.rowTitle')}</span>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--muted)' }}>
              {t.t('instInfo.rowSub')}
            </span>
          </div>
          <SolIcon name="fwd" size={18} sw={2} color="var(--muted)" />
        </button>
      )}

      {existing && (
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          style={{
            margin: '10px 16px 0px',
            alignSelf: 'center',
            padding: '0px 16px',
            height: 44,
            border: 'none',
            background: 'transparent',
            color: 'var(--bad-ink)',
            font: '800 13px Manrope, sans-serif',
          }}
        >
          {t.t('inst.delete')}
        </button>
      )}
      <div
        style={{
          position: 'sticky',
          bottom: 22,
          margin: 'auto 16px 22px',
          paddingTop: 24,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <button
          type="submit"
          disabled={saving}
          style={{
            height: 56,
            borderRadius: 22,
            border: 'none',
            background: 'var(--ink)',
            color: 'var(--bg)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            font: '800 15px Manrope, sans-serif',
          }}
        >
          <span style={{ width: 12, height: 12, borderRadius: '50%', background: color }} />
          {t.t('inst.save')}
        </button>
      </div>
      {leaveDialog}
      {confirmDelete && existing && (
        <SolDialog
          icon="trash"
          kind="bad"
          onClose={() => setConfirmDelete(false)}
          title={t.t('inst.deleteTitle', { name: existing.name })}
          text={
            deleteLocked ? (
              t.t('inst.deleteLocked')
            ) : ownCount > 0 ? (
              <Rich text={t.t('inst.deleteText', { count: ownCount, amount: t.money(ownTotal) })} />
            ) : (
              t.t('inst.deleteTextEmpty')
            )
          }
          extra={
            ownCount > 0 && !deleteLocked ? (
              <button
                type="button"
                onClick={() => onNavigate('copia')}
                style={{
                  margin: 0,
                  padding: '12px 14px',
                  borderRadius: 16,
                  background: 'var(--cell)',
                  border: '1.5px solid var(--line)',
                  display: 'flex',
                  gap: 10,
                  alignItems: 'center',
                  fontSize: 13,
                  fontWeight: 700,
                  color: 'var(--ink)',
                  fontFamily: 'inherit',
                  textAlign: 'left',
                }}
              >
                <SolIcon name="download" size={18} sw={2} color="var(--ink)" />
                <span style={{ flex: 1 }}>{t.t('inst.deleteBackup')}</span>
                <SolIcon name="fwd" size={16} sw={2} color="var(--muted)" />
              </button>
            ) : undefined
          }
          actions={
            <>
              {!deleteLocked && (
                <SolBtn kind="bad" h={54} onClick={() => void handleDelete()}>
                  {t.t('inst.deleteConfirm', { count: ownCount })}
                </SolBtn>
              )}
              <SolBtn kind="ghost" h={54} onClick={() => setConfirmDelete(false)}>
                {t.t('common.cancel')}
              </SolBtn>
            </>
          }
        />
      )}
      {showRateConfirm && rateWarning && (
        <SolDialog
          icon="alert"
          kind="bad"
          onClose={() => setShowRateConfirm(false)}
          title={t.t('inst.rateWarningTitle')}
          text={
            <Rich
              text={t.t('inst.rateWarningText', {
                tipoDia: t.t(`tipoDia.${rateWarning.tipoDia}`),
                rate: t.money(rateWarning.rate),
                ratio: rateWarning.ratio,
                baseRate: t.money(rateWarning.baseRate),
              })}
            />
          }
          actions={
            <>
              <SolBtn
                kind="ink"
                h={54}
                onClick={() => {
                  setShowRateConfirm(false);
                  void doSave();
                }}
              >
                {t.t('inst.rateWarningConfirm')}
              </SolBtn>
              <SolBtn kind="ghost" h={54} onClick={() => setShowRateConfirm(false)}>
                {t.t('common.cancel')}
              </SolBtn>
            </>
          }
        />
      )}
    </form>
  );
}
