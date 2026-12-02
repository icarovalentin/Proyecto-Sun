import { useState } from 'react';
import { COUNTRIES } from '@sun/core';
import {
  IconCheck,
  IconChevronRight,
  IconDownload,
  IconPlus,
  IconSettings,
} from '../components/Icons';
import { useSun } from '../data/SunContext';
import type { AppRoute } from '../routes';

export interface PerfilScreenProps {
  onNavigate: (route: AppRoute, opts?: { institutionId?: string }) => void;
}

function initialsFrom(name: string | null | undefined): string {
  if (!name?.trim()) return '☀';
  const parts = name.trim().split(/\s+/);
  return (
    parts
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || '☀'
  );
}

/**
 * Solsticio Perfil (APerfil.dc.html):
 * Editable dark profile hero card, Institutions list with split color badges & pay day,
 * and link to Ajustes & JSON backup.
 */
export function PerfilScreen({ onNavigate }: PerfilScreenProps) {
  const { store, state } = useSun();
  const { t, country, profile, prefs, institutions, guardias, today, pendingChanges } = state;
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

  return (
    <div className="sol-page sol-perf-page">
      <header className="sol-perf-header">
        <h1 className="sol-h1">{t.t('nav.perfil')}</h1>
        <button
          type="button"
          className="sol-circle-btn"
          aria-label={t.t('perfil.settingsAria')}
          onClick={() => onNavigate('ajustes')}
        >
          <IconSettings size={20} />
        </button>
      </header>

      {/* Dark Hero Profile Card (APerfil.dc.html lines 28-47) */}
      <section className="sol-perf-hero">
        <div className="sol-perf-hero-top">
          <span className="sol-perf-avatar" aria-hidden="true">
            {initialsFrom(profile?.displayName)}
          </span>
          <div className="sol-perf-hero-info">
            <span className="sol-perf-name">{displayName}</span>
            <span className="sol-perf-sub">{subtitle}</span>
          </div>
          {!editingProfile && (
            <button type="button" className="sol-perf-edit-btn" onClick={startEdit}>
              {t.t('perfil.edit')}
            </button>
          )}
        </div>

        {editingProfile && (
          <form className="sol-perf-form" onSubmit={(e) => void saveProfileForm(e)}>
            <label className="sol-perf-field">
              <span>{t.t('perfil.nameLabel')}</span>
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder={t.t('perfil.defaultName')}
              />
            </label>
            <div className="sol-perf-field-row">
              <label className="sol-perf-field">
                <span>{t.t('perfil.professionLabel')}</span>
                <input
                  type="text"
                  value={profInput}
                  onChange={(e) => setProfInput(e.target.value)}
                />
              </label>
              <label className="sol-perf-field">
                <span>{t.t('perfil.cityLabel')}</span>
                <input
                  type="text"
                  value={cityInput}
                  onChange={(e) => setCityInput(e.target.value)}
                />
              </label>
            </div>
            <div className="sol-perf-form-actions">
              <button type="submit" className="sol-perf-save-btn">
                {t.t('perfil.save')}
              </button>
              <button
                type="button"
                className="sol-perf-edit-btn"
                onClick={() => setEditingProfile(false)}
              >
                {t.t('cal.cancel')}
              </button>
            </div>
          </form>
        )}

        <div className="sol-perf-pills">
          <span className="sol-perf-pill">
            {t.t(cfg.nameKey)} · {cfg.currency.symbol} {cfg.currency.code}
          </span>
          <span className="sol-perf-pill">
            <IconCheck size={13} strokeWidth={2.6} style={{ color: '#7BE0B5' }} />
            {pendingChanges > 0
              ? t.t('sync.pending', { count: pendingChanges })
              : t.t('sync.localOnly')}
          </span>
        </div>

        <div className="sol-perf-stats">
          <div className="sol-perf-stat">
            <span>{yearGuardiasCount}</span>
            <span>{t.t('perfil.guardiasYear', { year: currentYear })}</span>
          </div>
          <div className="sol-perf-stat">
            <span>{institutions.length}</span>
            <span>{t.t('perfil.institutionsCount')}</span>
          </div>
        </div>
      </section>

      {/* Institutions List (APerfil.dc.html lines 49-71) */}
      <div className="sol-perf-inst-head">
        <h2>{t.t('perfil.myInstitutions')}</h2>
        <button
          type="button"
          className="sol-perf-add-btn"
          onClick={() => onNavigate('institucion', {})}
        >
          <IconPlus size={15} strokeWidth={2.8} />
          <span>{t.t('perfil.add')}</span>
        </button>
      </div>

      {institutions.length === 0 ? (
        <section className="sol-card">
          <p className="sol-muted" style={{ marginTop: 0 }}>
            {t.t('perfil.emptyInsts')}
          </p>
        </section>
      ) : (
        <div className="sol-perf-inst-list">
          {institutions.map((inst) => (
            <button
              key={inst.id}
              type="button"
              className="sol-perf-inst-card"
              onClick={() => onNavigate('institucion', { institutionId: inst.id })}
            >
              <span className="sol-perf-swatch" aria-hidden="true">
                <span style={{ background: inst.color }} />
                <span style={{ background: inst.color, opacity: 0.55 }} />
              </span>
              <span className="sol-perf-inst-body">
                <strong>{inst.name}</strong>
                <span>
                  {t.t('perfil.instMeta', {
                    day: inst.diaPago,
                    rate: t.money(inst.rates.diurna.semana),
                  })}
                </span>
              </span>
              <IconChevronRight size={18} style={{ color: 'var(--muted)' }} />
            </button>
          ))}
        </div>
      )}

      <button type="button" className="sol-perf-settings-row" onClick={() => onNavigate('ajustes')}>
        <IconDownload size={20} />
        <span style={{ flex: 1, textAlign: 'left' }}>{t.t('perfil.settingsRow')}</span>
        <IconChevronRight size={18} style={{ color: 'var(--muted)' }} />
      </button>
    </div>
  );
}
