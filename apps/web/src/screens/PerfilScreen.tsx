import { useState, type CSSProperties } from 'react';
import { COUNTRIES, type Institution } from '@sun/core';
import { SolEmptyState, SolIcon } from '../components/Overlays';
import { useSun } from '../data/SunContext';
import type { AppRoute } from '../routes';
import { initialsFrom } from '../ui/names';
import { DISPLAY, PATH, Svg, circleBtn } from '../ui/sol';

export interface PerfilScreenProps {
  onNavigate: (route: AppRoute, opts?: { institutionId?: string }) => void;
}

/** Lowest hourly rate the institution pays ("desde ₲ 75.000/h"). */
function minRate(inst: Institution): number {
  const values = [
    ...Object.values(inst.rates.diurna),
    ...Object.values(inst.rates.nocturna),
  ].filter((v): v is number => typeof v === 'number' && v > 0);
  return values.length ? Math.min(...values) : 0;
}

const SOFT_INK = 'rgb(217, 211, 230)';

const GEAR =
  'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z';

/**
 * Solsticio Perfil, ported 1:1 from docs/visual-reference/html/08-perfil.html.
 * Tapping the name block opens the inline profile form (not drawn in the reference).
 */
export function PerfilScreen({ onNavigate }: PerfilScreenProps) {
  const { store, state } = useSun();
  const { t, country, profile, prefs, institutions, guardias, today } = state;
  const cfg = COUNTRIES[country];

  const [editingProfile, setEditingProfile] = useState(false);
  const [nameInput, setNameInput] = useState(profile?.displayName ?? '');
  const [profInput, setProfInput] = useState(prefs.profession);
  const [cityInput, setCityInput] = useState(prefs.city);

  const currentYear = today.slice(0, 4);
  const yearGuardiasCount = guardias.filter((g) => g.date.startsWith(currentYear)).length;

  const displayName = profile?.displayName?.trim() || t.t('perfil.defaultName');
  const subtitleParts = [prefs.profession.trim(), prefs.city.trim()].filter(Boolean);
  const subtitle = subtitleParts.length ? subtitleParts.join(' · ') : t.t('perfil.defaultSub');

  const startEdit = () => {
    setNameInput(profile?.displayName ?? '');
    setProfInput(prefs.profession);
    setCityInput(prefs.city);
    setEditingProfile(true);
  };

  const saveProfileForm = async (e: React.FormEvent) => {
    e.preventDefault();
    await store.saveProfile({ displayName: nameInput.trim() || null });
    await store.savePrefs({ profession: profInput.trim(), city: cityInput.trim() });
    setEditingProfile(false);
  };

  const pill: CSSProperties = {
    height: 28,
    padding: '0px 10px',
    borderRadius: 14,
    background: 'rgba(255, 255, 255, 0.1)',
    fontSize: 12,
    fontWeight: 700,
    display: 'flex',
    alignItems: 'center',
    gap: 6,
  };
  const stat: CSSProperties = {
    padding: '10px 12px',
    borderRadius: 16,
    background: 'rgba(255, 255, 255, 0.08)',
    display: 'flex',
    flexDirection: 'column',
  };
  const statVal: CSSProperties = { fontFamily: DISPLAY, fontSize: 20, fontWeight: 800 };
  const statLabel: CSSProperties = { fontSize: 11.5, fontWeight: 700, color: SOFT_INK };
  const formLabel: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
    flex: 1,
    minWidth: 0,
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: 1.2,
    color: SOFT_INK,
  };
  const formInput: CSSProperties = {
    height: 44,
    borderRadius: 14,
    border: 'none',
    background: 'rgba(255, 255, 255, 0.1)',
    color: '#F6F1E7',
    padding: '0px 12px',
    font: '700 14px Manrope, sans-serif',
    width: '100%',
    minWidth: 0,
    boxSizing: 'border-box',
  };
  const formBtn = (primary: boolean): CSSProperties => ({
    height: 40,
    padding: '0px 16px',
    borderRadius: 20,
    border: primary ? 'none' : '1.5px solid rgba(255, 255, 255, 0.25)',
    background: primary ? 'rgb(255, 122, 26)' : 'transparent',
    color: primary ? '#1D1B2C' : '#F6F1E7',
    font: '800 13px Manrope, sans-serif',
  });
  const chevron = (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--muted)"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );

  return (
    <div
      style={{
        position: 'relative',
        boxSizing: 'border-box',
        background: 'var(--bg)',
        color: 'var(--ink)',
        fontFamily: 'Manrope, system-ui, sans-serif',
      }}
    >
      <header
        style={{
          padding: '18px 16px 0px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <h1
          style={{
            margin: 0,
            fontFamily: DISPLAY,
            fontSize: 28,
            fontWeight: 800,
            letterSpacing: -0.8,
          }}
        >
          {t.t('nav.perfil')}
        </h1>
        <button
          type="button"
          aria-label={t.t('perfil.settingsAria')}
          onClick={() => onNavigate('ajustes')}
          style={circleBtn}
        >
          <Svg size={20}>
            <circle cx="12" cy="12" r="3" />
            <path d={GEAR} />
          </Svg>
        </button>
      </header>

      <section
        style={{
          margin: '14px 16px 0px',
          padding: 18,
          borderRadius: 28,
          background: 'var(--hero-bg)',
          color: '#F6F1E7',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <button
          type="button"
          aria-label={t.t('perfil.edit')}
          aria-expanded={editingProfile}
          onClick={() => (editingProfile ? setEditingProfile(false) : startEdit())}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            padding: 0,
            border: 'none',
            background: 'transparent',
            color: 'inherit',
            textAlign: 'left',
            font: 'inherit',
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 64,
              height: 64,
              borderRadius: '50%',
              background: 'rgb(255, 122, 26)',
              color: '#1D1B2C',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: DISPLAY,
              fontSize: 24,
              fontWeight: 800,
              flexShrink: 0,
            }}
          >
            {initialsFrom(profile?.displayName)}
          </span>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <span
              style={{ fontFamily: DISPLAY, fontSize: 22, fontWeight: 800, letterSpacing: -0.4 }}
            >
              {displayName}
            </span>
            <span style={{ fontSize: 13, fontWeight: 600, color: SOFT_INK }}>{subtitle}</span>
          </span>
        </button>

        {editingProfile && (
          <form
            onSubmit={(e) => void saveProfileForm(e)}
            style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
          >
            <label style={formLabel}>
              {t.t('perfil.nameLabel')}
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder={t.t('perfil.defaultName')}
                style={formInput}
              />
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <label style={formLabel}>
                {t.t('perfil.professionLabel')}
                <input
                  type="text"
                  value={profInput}
                  onChange={(e) => setProfInput(e.target.value)}
                  style={formInput}
                />
              </label>
              <label style={formLabel}>
                {t.t('perfil.cityLabel')}
                <input
                  type="text"
                  value={cityInput}
                  onChange={(e) => setCityInput(e.target.value)}
                  style={formInput}
                />
              </label>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="submit" style={formBtn(true)}>
                {t.t('perfil.save')}
              </button>
              <button type="button" onClick={() => setEditingProfile(false)} style={formBtn(false)}>
                {t.t('cal.cancel')}
              </button>
            </div>
          </form>
        )}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <span style={pill}>
            {t.t(cfg.nameKey)} · {cfg.currency.symbol} {cfg.currency.code}
          </span>
          <span style={pill}>
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#7BE0B5"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
            {/* No cloud account yet (sync is F2): the honest state is "on this device". */}
            {t.t('perfil.syncLocal')}
          </span>
        </div>

        <div
          style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0px, 1fr))', gap: 8 }}
        >
          <div style={stat}>
            <span style={statVal}>{yearGuardiasCount}</span>
            <span style={statLabel}>{t.t('perfil.guardiasYear', { year: currentYear })}</span>
          </div>
          <div style={stat}>
            <span style={statVal}>{institutions.length}</span>
            <span style={statLabel}>{t.t('perfil.institutionsCount')}</span>
          </div>
        </div>
      </section>

      {institutions.length === 0 ? (
        <SolEmptyState
          paddingTop={10}
          art={
            <div style={{ display: 'flex', gap: 8 }}>
              {[true, false].map((top, i) => (
                <span
                  key={i}
                  style={{
                    width: 52,
                    height: 64,
                    borderRadius: 14,
                    overflow: 'hidden',
                    display: 'flex',
                    flexDirection: 'column',
                    border: '1.5px solid var(--line)',
                    boxSizing: 'border-box',
                    flexShrink: 0,
                  }}
                >
                  <span
                    style={{ flex: '1 1 0%', background: top ? 'var(--soft)' : 'transparent' }}
                  />
                  <span style={{ height: 1.5, background: 'var(--cell)' }} />
                  <span
                    style={{ flex: '1 1 0%', background: top ? 'transparent' : 'var(--soft)' }}
                  />
                </span>
              ))}
              <span
                style={{
                  width: 52,
                  height: 64,
                  borderRadius: 14,
                  border: '2px dashed var(--dashed)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--muted)',
                }}
              >
                <SolIcon name="plus" size={22} sw={2.4} />
              </span>
            </div>
          }
          title={t.t('empty.perfilTitle')}
          body={t.t('empty.perfilBody')}
          action={t.t('reg.addInstitution')}
          onAction={() => onNavigate('institucion', {})}
        />
      ) : (
        <>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '20px 16px 10px 20px',
            }}
          >
            <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 19, fontWeight: 800 }}>
              {t.t('perfil.myInstitutions')}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('institucion', {})}
              style={{
                height: 36,
                padding: '0px 12px',
                borderRadius: 18,
                border: 'none',
                background: 'rgb(255, 122, 26)',
                color: 'var(--ink)',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                font: '800 12.5px Manrope, sans-serif',
              }}
            >
              <Svg size={15} sw={2.8} join={false}>
                {PATH.plus}
              </Svg>
              {t.t('perfil.add')}
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '0px 16px' }}>
            {institutions.map((inst) => (
              <button
                key={inst.id}
                type="button"
                onClick={() => onNavigate('institucion', { institutionId: inst.id })}
                style={{
                  minHeight: 72,
                  padding: '12px 12px 12px 14px',
                  borderRadius: 22,
                  border: 'none',
                  background: 'var(--cell)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  color: 'var(--ink)',
                  boxSizing: 'border-box',
                  textAlign: 'left',
                  font: 'inherit',
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 42,
                    height: 46,
                    borderRadius: 10,
                    overflow: 'hidden',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                    flexShrink: 0,
                  }}
                >
                  <span style={{ flex: '1 1 0%', background: inst.color }} />
                  <span style={{ flex: '1 1 0%', background: inst.color, opacity: 0.55 }} />
                </span>
                <span
                  style={{
                    flex: '1 1 0%',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                    minWidth: 0,
                  }}
                >
                  <b style={{ fontSize: 15 }}>{inst.name}</b>
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>
                    {t.t('perfil.instMeta', { day: inst.diaPago, rate: t.money(minRate(inst)) })}
                  </span>
                </span>
                {chevron}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('ajustes')}
            style={{
              margin: '12px 16px 0px',
              width: 'calc(100% - 32px)',
              minHeight: 59,
              padding: '0px 14px',
              borderRadius: 20,
              border: '1.5px solid var(--line)',
              background: 'transparent',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              color: 'var(--ink)',
              font: '700 14px Manrope, sans-serif',
              textAlign: 'left',
            }}
          >
            <Svg size={20}>
              <path d="M12 3v12M7 10l5 5 5-5M4 19h16" />
            </Svg>
            <span style={{ flex: '1 1 0%' }}>{t.t('perfil.settingsRow')}</span>
            {chevron}
          </button>
        </>
      )}
    </div>
  );
}
