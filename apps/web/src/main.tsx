import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import * as Sentry from '@sentry/react';
import { App } from './App';
import { webAuthCallback } from './data/authCallback';
import './styles.css';

const sentryDsn = (import.meta.env.VITE_SENTRY_DSN as string | undefined)?.trim();
// The auth SDK consumes the callback URL before the app resumes normal navigation.
if (sentryDsn && !webAuthCallback(new URL(window.location.href))) {
  Sentry.init({
    dsn: sentryDsn,
    environment: import.meta.env.MODE,
    tracesSampleRate: 0.1,
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// PWA (F1-12): offline app shell. Only in production builds, so dev reloads stay fresh.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* the app still works online without it */
    });
  });
}
