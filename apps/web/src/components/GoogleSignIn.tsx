import { useEffect, useState } from 'react';
import { useSun } from '../data/SunContext';
import { authFailureText } from '../ui/authMessages';

/** Google's own mark, in its colors on white in both themes, as its brand rules ask. */
function GoogleMark() {
  return (
    <span
      style={{
        width: 26,
        height: 26,
        borderRadius: '50%',
        background: '#FFFFFF',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
        <path
          fill="#EA4335"
          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
        />
        <path
          fill="#4285F4"
          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
        />
        <path
          fill="#FBBC05"
          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
        />
        <path
          fill="#34A853"
          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
        />
      </svg>
    </span>
  );
}

const rule = { flex: 1, height: 1.5, background: 'var(--line)' };

/**
 * Refs 13 and 16: "Continuar con Google" and the line that separates it from the e-mail fields.
 * It only shows while the server has the Google sign-in turned on.
 */
export function GoogleSignIn({
  disabled = false,
  onStart,
  onError,
}: {
  disabled?: boolean;
  onStart: () => void;
  onError: (message: string) => void;
}) {
  const { state, auth } = useSun();
  const { t } = state;
  const [busy, setBusy] = useState(false);

  // Coming back from Google's page with the browser's back button restores this one as it was.
  useEffect(() => {
    const onShow = () => setBusy(false);
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  if (!auth.googleAvailable) return null;

  const start = async () => {
    if (busy) return;
    onStart();
    setBusy(true);
    try {
      const res = await auth.signInWithGoogle();
      if (!res.ok) onError(authFailureText(t, 'google', res.message));
    } catch (err) {
      onError(authFailureText(t, 'google', err instanceof Error ? err.message : ''));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled || busy}
        onClick={() => void start()}
        style={{
          height: 56,
          borderRadius: 20,
          border: '1.5px solid var(--line)',
          background: 'var(--cell)',
          color: 'var(--ink)',
          font: '800 15px Manrope, sans-serif',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          cursor: disabled || busy ? 'default' : 'pointer',
          opacity: disabled || busy ? 0.6 : 1,
        }}
      >
        <GoogleMark />
        {t.t('cuenta.google')}
      </button>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          fontSize: 12,
          fontWeight: 700,
          color: 'var(--muted)',
        }}
      >
        <span style={rule} />
        {t.t('cuenta.orEmail')}
        <span style={rule} />
      </div>
    </>
  );
}
