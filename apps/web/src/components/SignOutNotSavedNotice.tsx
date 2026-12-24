import type { Translator } from '@sun/i18n';
import { useSun } from '../data/SunContext';

/**
 * Shown when removing the session from this device could not be saved (signing out, deleting the
 * account, or a session that ended on the server). Same look as the sync error notice. It sits
 * above every screen, the welcome screens included.
 */
export function SignOutNotSavedNotice({ t: overrideT }: { t?: Translator }) {
  const { state, auth } = useSun();
  if (!auth.signOutNotSaved) return null;
  const t = overrideT ?? state.t;
  return (
    <SignOutNotSavedBanner
      text={t.t('logout.notSaved')}
      okLabel={t.t('logout.notSavedOk')}
      onDismiss={() => auth.dismissSignOutNotSaved?.()}
    />
  );
}

export function SignOutNotSavedBanner({
  text,
  okLabel,
  onDismiss,
}: {
  text: string;
  okLabel: string;
  onDismiss: () => void;
}) {
  return (
    <div
      role="alert"
      style={{
        margin: '10px 16px 0px',
        padding: '10px 14px',
        borderRadius: 18,
        background: 'var(--amb-bg)',
        color: 'var(--amb-ink)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        fontSize: 12.5,
        fontWeight: 700,
      }}
    >
      <span>{text}</span>
      <button
        type="button"
        onClick={onDismiss}
        style={{
          height: 30,
          padding: '0 12px',
          borderRadius: 15,
          border: 'none',
          background: 'var(--ink)',
          color: 'var(--bg)',
          font: '800 12px Manrope, sans-serif',
          flexShrink: 0,
        }}
      >
        {okLabel}
      </button>
    </div>
  );
}
