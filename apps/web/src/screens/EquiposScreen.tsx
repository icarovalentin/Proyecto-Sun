import { IconCalendario, IconCheck, IconClock, IconLock, IconSwap } from '../components/Icons';
import { useSun } from '../data/SunContext';

const SAMPLE_MEMBERS = [
  { initials: 'MR', bg: '#0F9D8A', ink: '#FFFFFF', pos: 'pos-tl' },
  { initials: 'JA', bg: '#D6336C', ink: '#FFFFFF', pos: 'pos-tr' },
  { initials: 'CB', bg: '#2F6FED', ink: '#FFFFFF', pos: 'pos-bl' },
  { initials: 'LG', bg: '#FF7A1A', ink: '#1D1B2C', pos: 'pos-br' },
] as const;

/**
 * Solsticio Equipos (AEquipos.dc.html / 11-equipos-bloqueado.png).
 * Paid v2 feature preview with radial 4-color team ring, benefits list,
 * and offline-persisted interest toggle ("Avisame cuando esté").
 */
export function EquiposScreen() {
  const { store, state } = useSun();
  const { t, prefs } = state;

  const notified = prefs.equiposNotify;

  const handleToggle = () => {
    void store.savePrefs({ equiposNotify: !notified });
  };

  return (
    <div className="sol-page sol-eq-page">
      {/* Dark Team Ring Illustration Card (AEquipos.dc.html lines 21-32) */}
      <section className="sol-eq-hero" aria-hidden="true">
        <div className="sol-eq-ring" />
        <div className="sol-eq-core">
          <span className="sol-eq-lock-box">
            <IconLock size={30} strokeWidth={2.2} />
          </span>
        </div>
        {SAMPLE_MEMBERS.map((m) => (
          <span
            key={m.initials}
            className={`sol-eq-avatar sol-eq-avatar--${m.pos}`}
            style={{ background: m.bg, color: m.ink }}
          >
            {m.initials}
          </span>
        ))}
      </section>

      {/* Pill + Heading + Description (AEquipos.dc.html lines 34-41) */}
      <section className="sol-eq-intro">
        <span className="sol-eq-pill">
          <IconLock size={12} strokeWidth={2.8} />
          <span>{t.t('equipos.pill')}</span>
        </span>
        <h1 className="sol-eq-title">{t.t('equipos.heading')}</h1>
        <p className="sol-eq-desc">{t.t('equipos.desc')}</p>
      </section>

      {/* Feature List (AEquipos.dc.html lines 43-47) */}
      <ul className="sol-eq-features">
        <li className="sol-eq-feature">
          <span className="sol-eq-feature-icon" aria-hidden="true">
            <IconCalendario size={18} strokeWidth={2} />
          </span>
          <span>{t.t('equipos.featCalendar')}</span>
        </li>
        <li className="sol-eq-feature">
          <span className="sol-eq-feature-icon" aria-hidden="true">
            <IconSwap size={18} strokeWidth={2} />
          </span>
          <span>{t.t('equipos.featSwap')}</span>
        </li>
        <li className="sol-eq-feature">
          <span className="sol-eq-feature-icon" aria-hidden="true">
            <IconClock size={18} strokeWidth={2} />
          </span>
          <span>{t.t('equipos.featSync')}</span>
        </li>
      </ul>

      {/* Persistent Notify Interest CTA (AEquipos.dc.html lines 49-56) */}
      <div className="sol-eq-cta-wrap">
        <button
          type="button"
          aria-pressed={notified}
          className={`sol-eq-cta ${notified ? 'is-notified' : ''}`}
          onClick={handleToggle}
        >
          {notified && <IconCheck size={18} strokeWidth={2.6} />}
          <span>{notified ? t.t('equipos.notified') : t.t('equipos.notify')}</span>
        </button>
      </div>
    </div>
  );
}
