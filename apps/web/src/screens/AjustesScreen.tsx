import { useRef, useState } from 'react';
import { COUNTRIES } from '@sun/core';
import { IconBack, IconCheck, IconChevronRight, IconDownload } from '../components/Icons';
import { useSun } from '../data/SunContext';
import { ValidationException } from '../data/store';
import type { AppRoute } from '../routes';
import type { ThemeMode } from '../theme';

export interface AjustesScreenProps {
  onNavigate: (route: AppRoute) => void;
}

/**
 * Solsticio Settings & Backup Screen (AAjustes.dc.html):
 * Theme toggle (Claro / Oscuro / Automático), country table, notification prefs (v1.1),
 * and offline JSON backup export/import.
 */
export function AjustesScreen({ onNavigate }: AjustesScreenProps) {
  const { store, state } = useSun();
  const { t, prefs, today, pendingChanges } = state;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const themes: ReadonlyArray<{ id: ThemeMode; label: string }> = [
    { id: 'claro', label: t.t('ajustes.themeClaro') },
    { id: 'oscuro', label: t.t('ajustes.themeOscuro') },
    { id: 'auto', label: t.t('ajustes.themeAuto') },
  ];

  const handleExportJson = async () => {
    const json = await store.exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sun-backup-${today}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    try {
      const text = await file.text();
      const imported = await store.importBackupJson(text);
      setFeedback({
        kind: 'ok',
        text: t.t('ajustes.importSuccess', {
          insts: imported.institutions,
          guardias: imported.guardias,
          cobros: imported.cobros,
        }),
      });
    } catch (err) {
      if (err instanceof ValidationException) {
        setFeedback({ kind: 'err', text: t.t('ajustes.importError') });
      } else {
        setFeedback({ kind: 'err', text: t.t('ajustes.importError') });
      }
    }
  };

  return (
    <div className="sol-reg-page">
      <header className="sol-inst-header">
        <button
          type="button"
          className="sol-circle-btn"
          aria-label={t.t('nav.back')}
          onClick={() => onNavigate('perfil')}
        >
          <IconBack size={20} />
        </button>
        <h1 className="sol-inst-title" style={{ fontSize: 26 }}>
          {t.t('ajustes.title')}
        </h1>
      </header>

      {/* Theme Selector (AAjustes.dc.html lines 28-35) */}
      <section className="sol-reg-sec">
        <span className="sol-eyebrow">{t.t('ajustes.appearance')}</span>
        <div role="radiogroup" aria-label={t.t('ajustes.appearance')} className="sol-aj-seg">
          {themes.map((item) => {
            const on = prefs.theme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={on}
                className={`sol-aj-seg-btn ${on ? 'is-active' : ''}`}
                onClick={() => void store.savePrefs({ theme: item.id })}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Country & Currency from COUNTRIES (AAjustes.dc.html lines 37-47) */}
      <section className="sol-reg-sec">
        <span className="sol-eyebrow">{t.t('ajustes.countrySection')}</span>
        <div className="sol-aj-group">
          {Object.values(COUNTRIES).map((c) => (
            <div key={c.code} className={`sol-aj-country ${c.enabled ? '' : 'is-disabled'}`}>
              <span className="sol-aj-flag">{c.code}</span>
              <span className="sol-aj-country-body">
                <strong>{t.t(c.nameKey)}</strong>
                <span>
                  {c.enabled
                    ? t.t('ajustes.countryMetaPY')
                    : `${c.currency.symbol} ${c.currency.code}`}
                </span>
              </span>
              <span className="sol-aj-soon-pill">
                {c.enabled ? t.t('ajustes.moreCountries') : t.t('country.comingSoon')}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Notification Switches (AAjustes.dc.html lines 49-64) */}
      <section className="sol-reg-sec">
        <span className="sol-eyebrow">{t.t('ajustes.alertsSection')}</span>
        <div className="sol-aj-group">
          <div className="sol-aj-row">
            <span className="sol-aj-row-body">
              <strong>{t.t('ajustes.remShift')}</strong>
              <span>{t.t('ajustes.remShiftSub')}</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.reminderBefore2h}
              aria-label={t.t('ajustes.remShift')}
              className={`sol-switch ${prefs.reminderBefore2h ? 'is-on' : ''}`}
              onClick={() => void store.savePrefs({ reminderBefore2h: !prefs.reminderBefore2h })}
            >
              <span className="sol-switch-knob" />
            </button>
          </div>
          <div className="sol-aj-row">
            <span className="sol-aj-row-body">
              <strong>{t.t('ajustes.remDue')}</strong>
              <span>{t.t('ajustes.remDueSub')}</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.reminderOverdue}
              aria-label={t.t('ajustes.remDue')}
              className={`sol-switch ${prefs.reminderOverdue ? 'is-on' : ''}`}
              onClick={() => void store.savePrefs({ reminderOverdue: !prefs.reminderOverdue })}
            >
              <span className="sol-switch-knob" />
            </button>
          </div>
        </div>
      </section>

      {/* Data & Backup JSON (AAjustes.dc.html lines 66-90) */}
      <section className="sol-reg-sec">
        <span className="sol-eyebrow">{t.t('ajustes.dataSection')}</span>
        <div className="sol-aj-group">
          <div className="sol-aj-row">
            <span className="sol-aj-check-icon" aria-hidden="true">
              <IconCheck size={17} strokeWidth={2.4} />
            </span>
            <span className="sol-aj-row-body">
              <strong>{t.t('ajustes.cloudTitle')}</strong>
              <span>
                {pendingChanges > 0
                  ? t.t('sync.pending', { count: pendingChanges })
                  : t.t('sync.localOnly')}
              </span>
            </span>
          </div>

          <button type="button" className="sol-aj-action" onClick={() => void handleExportJson()}>
            <IconDownload size={20} />
            <span>{t.t('ajustes.exportJson')}</span>
            <IconChevronRight size={18} style={{ color: 'var(--muted)' }} />
          </button>

          <button
            type="button"
            className="sol-aj-action"
            onClick={() => fileInputRef.current?.click()}
          >
            <IconDownload size={20} style={{ transform: 'rotate(180deg)' }} />
            <span>{t.t('ajustes.importJson')}</span>
            <IconChevronRight size={18} style={{ color: 'var(--muted)' }} />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={(e) => void handleImportFile(e)}
          />
        </div>
      </section>

      {feedback && (
        <section
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          className={`sol-reg-alert ${feedback.kind === 'err' ? 'sol-reg-alert--overlap' : ''}`}
          style={
            feedback.kind === 'ok'
              ? { background: 'var(--ok-bg)', color: 'var(--ok-dark)' }
              : undefined
          }
        >
          <span>{feedback.text}</span>
        </section>
      )}

      {/* Account Status (AAjustes.dc.html lines 92-101) */}
      <section className="sol-reg-sec">
        <span className="sol-eyebrow">{t.t('ajustes.accountSection')}</span>
        <div className="sol-aj-group">
          <div className="sol-aj-row">
            <span className="sol-aj-row-body">
              <strong>{t.t('ajustes.accountOfflineTitle')}</strong>
              <span>{t.t('ajustes.accountOfflineSub')}</span>
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
