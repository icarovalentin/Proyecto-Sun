import { useMemo, useState } from 'react';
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
import { IconAlert, IconBack, IconMoon, IconSun } from '../components/Icons';
import { useSun } from '../data/SunContext';
import { ValidationException } from '../data/store';
import type { AppRoute } from '../routes';
import { INSTITUTION_COLORS } from '../theme';

export interface InstitucionScreenProps {
  institutionId?: string | null;
  onNavigate: (route: AppRoute) => void;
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
 * Solsticio Institution Editor (AInstitucion.dc.html):
 * Name, 8-color picker, 6 hourly rates with prototype inheritance placeholders (R5/D16),
 * default day/night times, pay day 1-28 stepper.
 */
export function InstitucionScreen({ institutionId, onNavigate }: InstitucionScreenProps) {
  const { store, state } = useSun();
  const { t, country, institutions } = state;
  const currency = COUNTRIES[country].currency;

  const existing = useMemo(
    () => (institutionId ? institutions.find((i) => i.id === institutionId) : undefined),
    [institutionId, institutions],
  );

  const [name, setName] = useState(existing?.name ?? '');
  const [color, setColor] = useState(existing?.color ?? INSTITUTION_COLORS[0].hex);
  const [rateText, setRateText] = useState<RateMatrixText>(() =>
    toRateText(
      existing?.rates,
      currency.decimals,
      currency.thousandsSeparator,
      currency.decimalSeparator,
    ),
  );
  const [diurnaStart, setDiurnaStart] = useState(
    existing?.times.diurna.start ?? DEFAULT_TIMES.diurna.start,
  );
  const [diurnaEnd, setDiurnaEnd] = useState(
    existing?.times.diurna.end ?? DEFAULT_TIMES.diurna.end,
  );
  const [nocturnaStart, setNocturnaStart] = useState(
    existing?.times.nocturna.start ?? DEFAULT_TIMES.nocturna.start,
  );
  const [nocturnaEnd, setNocturnaEnd] = useState(
    existing?.times.nocturna.end ?? DEFAULT_TIMES.nocturna.end,
  );
  const [diaPago, setDiaPago] = useState(existing?.diaPago ?? 10);
  const [errors, setErrors] = useState<string[]>([]);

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
      if (err instanceof ValidationException) {
        setErrors(err.errors);
      } else {
        throw err;
      }
    }
  };

  const handleDelete = async () => {
    if (!existing) return;
    await store.removeInstitution(existing.id);
    onNavigate('perfil');
  };

  const rows: ReadonlyArray<{ key: TipoDia; label: string }> = [
    { key: 'semana', label: t.t('tipoDia.semana') },
    { key: 'finde', label: t.t('tipoDia.finde') },
    { key: 'feriado', label: t.t('tipoDia.feriado') },
  ];

  const inheritedPlaceholder = (j: Jornada, td: TipoDia): string => {
    if (j === 'diurna' && td === 'semana') return '75.000';
    if (parsedBase <= 0) return '';
    return `= ${formatNumber(rateFor(liveRates, j, td), currency)}`;
  };

  return (
    <form className="sol-reg-page" onSubmit={(e) => void handleSave(e)}>
      {/* Header (AInstitucion.dc.html lines 21-26) */}
      <header className="sol-inst-header">
        <button
          type="button"
          className="sol-circle-btn"
          aria-label={t.t('nav.back')}
          onClick={() => onNavigate('perfil')}
        >
          <IconBack size={20} />
        </button>
        <h1 className="sol-inst-title">
          {existing ? t.t('inst.titleEdit') : t.t('inst.titleNew')}
        </h1>
        {existing && (
          <button type="button" className="sol-reg-del-btn" onClick={() => void handleDelete()}>
            {t.t('inst.delete')}
          </button>
        )}
      </header>

      {errors.length > 0 && (
        <section role="alert" className="sol-reg-alert sol-reg-alert--overlap">
          <span className="sol-reg-alert-icon" aria-hidden="true">
            <IconAlert size={18} />
          </span>
          <div className="sol-reg-alert-body">
            {errors.map((err) => (
              <span key={err}>{t.t(err)}</span>
            ))}
          </div>
        </section>
      )}

      {/* Name (AInstitucion.dc.html lines 28-31) */}
      <section className="sol-reg-sec">
        <label htmlFor="inst-nombre" className="sol-eyebrow">
          {t.t('inst.nameLabel')}
        </label>
        <input
          id="inst-nombre"
          className="sol-inst-input"
          value={name}
          placeholder={t.t('inst.namePlaceholder')}
          onChange={(e) => setName(e.target.value)}
        />
      </section>

      {/* 8 Color Picker (AInstitucion.dc.html lines 33-40) */}
      <section className="sol-reg-sec">
        <span className="sol-eyebrow">{t.t('inst.colorLabel')}</span>
        <div role="radiogroup" aria-label={t.t('inst.colorLabel')} className="sol-inst-colors">
          {INSTITUTION_COLORS.map((c) => {
            const active = c.hex.toLowerCase() === color.toLowerCase();
            return (
              <button
                key={c.hex}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={c.label}
                className="sol-inst-color-btn"
                style={{
                  background: c.hex,
                  boxShadow: active ? `0 0 0 3px var(--bg), 0 0 0 5.5px ${c.hex}` : 'none',
                }}
                onClick={() => setColor(c.hex)}
              />
            );
          })}
        </div>
      </section>

      {/* 6 Hourly Rates Matrix (AInstitucion.dc.html lines 42-69) */}
      <section className="sol-reg-sec">
        <span className="sol-eyebrow">{t.t('inst.ratesLabel')}</span>
        <div className="sol-inst-matrix">
          <div className="sol-inst-matrix-row sol-inst-matrix-head">
            <span />
            <span className="sol-inst-col-dia">
              <IconSun size={15} strokeWidth={2.2} />
              {t.t('jornada.diurna')}
            </span>
            <span className="sol-inst-col-noche">
              <IconMoon size={14} strokeWidth={2.2} />
              {t.t('jornada.nocturna')}
            </span>
          </div>

          {rows.map((r) => {
            const dVal = rateText.diurna[r.key];
            const nVal = rateText.nocturna[r.key];
            const dEmpty = r.key !== 'semana' && !dVal.trim();
            const nEmpty = !nVal.trim();

            return (
              <div key={r.key} className="sol-inst-matrix-row">
                <span className="sol-inst-row-lbl">{r.label}</span>
                <label className={`sol-inst-rate-cell ${dEmpty ? 'is-empty' : ''}`}>
                  <span>{currency.symbol}</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label={`${r.label}, ${t.t('jornada.diurna')}`}
                    value={dVal}
                    placeholder={inheritedPlaceholder('diurna', r.key)}
                    onChange={(e) => updateRate('diurna', r.key, e.target.value)}
                  />
                </label>
                <label className={`sol-inst-rate-cell ${nEmpty ? 'is-empty' : ''}`}>
                  <span>{currency.symbol}</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label={`${r.label}, ${t.t('jornada.nocturna')}`}
                    value={nVal}
                    placeholder={inheritedPlaceholder('nocturna', r.key)}
                    onChange={(e) => updateRate('nocturna', r.key, e.target.value)}
                  />
                </label>
              </div>
            );
          })}

          <span className="sol-inst-matrix-hint">
            {t.t('inst.ratesHint', {
              example: t.money(parsedBase > 0 ? parsedBase * 12 : 900_000),
            })}
          </span>
        </div>
      </section>

      {/* Default Block Times (AInstitucion.dc.html lines 71-80) */}
      <section className="sol-inst-times-grid">
        <div className="sol-reg-sec">
          <span className="sol-eyebrow">{t.t('inst.timesDiurna')}</span>
          <div className="sol-inst-time-pair">
            <input
              type="time"
              aria-label={`${t.t('inst.timesDiurna')} ${t.t('reg.startTime')}`}
              value={diurnaStart}
              onChange={(e) => setDiurnaStart(e.target.value)}
            />
            <span>→</span>
            <input
              type="time"
              aria-label={`${t.t('inst.timesDiurna')} ${t.t('reg.endTime')}`}
              value={diurnaEnd}
              onChange={(e) => setDiurnaEnd(e.target.value)}
            />
          </div>
        </div>
        <div className="sol-reg-sec">
          <span className="sol-eyebrow">{t.t('inst.timesNocturna')}</span>
          <div className="sol-inst-time-pair">
            <input
              type="time"
              aria-label={`${t.t('inst.timesNocturna')} ${t.t('reg.startTime')}`}
              value={nocturnaStart}
              onChange={(e) => setNocturnaStart(e.target.value)}
            />
            <span>→</span>
            <input
              type="time"
              aria-label={`${t.t('inst.timesNocturna')} ${t.t('reg.endTime')}`}
              value={nocturnaEnd}
              onChange={(e) => setNocturnaEnd(e.target.value)}
            />
          </div>
        </div>
      </section>

      {/* Pay Day 1-28 Stepper (AInstitucion.dc.html lines 82-90) */}
      <section className="sol-inst-payday">
        <span className="sol-inst-payday-meta">
          <strong>{t.t('inst.payDay')}</strong>
          <span>{t.t('inst.payDaySub')}</span>
        </span>
        <button
          type="button"
          className="sol-inst-step-btn"
          aria-label={t.t('inst.payDayPrev')}
          onClick={() => setDiaPago((d) => (d > 1 ? d - 1 : 1))}
        >
          −
        </button>
        <span className="sol-inst-payday-val">{diaPago}</span>
        <button
          type="button"
          className="sol-inst-step-btn"
          aria-label={t.t('inst.payDayNext')}
          onClick={() => setDiaPago((d) => (d < 28 ? d + 1 : 28))}
        >
          +
        </button>
      </section>

      {/* Primary Save CTA (AInstitucion.dc.html lines 92-97) */}
      <div className="sol-reg-footer">
        <button type="submit" className="sol-inst-save-btn">
          <span className="sol-inst-dot" style={{ background: color, width: 12, height: 12 }} />
          <span>{t.t('inst.save')}</span>
        </button>
      </div>
    </form>
  );
}
