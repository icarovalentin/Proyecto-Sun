import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import * as Sentry from '@sentry/react';
import { Analytics } from '@vercel/analytics/react';
import { App } from './App';
import { webAuthCallback } from './data/authCallback';
import { swUpdater } from './pwa/swUpdate';
import { takeEquiposInviteFromUrl } from './routes';
import { readPendingInvite, rememberIncomingInvite } from './equipos/inviteSession';
import './styles.css';

const sentryDsn = (import.meta.env.VITE_SENTRY_DSN as string | undefined)?.trim();
const callback = webAuthCallback(new URL(window.location.href));
const incomingToken = takeEquiposInviteFromUrl();
const incomingEquiposInvite = incomingToken === null ? null : rememberIncomingInvite(incomingToken);
const pendingEquiposInvite = readPendingInvite();
const initialEquiposInvite = incomingEquiposInvite ?? pendingEquiposInvite;
const hasInviteUrl = (value: unknown) => typeof value === 'string' && /#\/?equipos\?/.test(value);
// The auth SDK consumes the callback URL before the app resumes normal navigation.
if (sentryDsn && !callback) {
  Sentry.init({
    dsn: sentryDsn,
    environment: import.meta.env.MODE,
    tracesSampleRate: 0.1,
    beforeBreadcrumb(breadcrumb) {
      return Object.values(breadcrumb.data ?? {}).some(hasInviteUrl) ? null : breadcrumb;
    },
    beforeSend(event) {
      return hasInviteUrl(event.request?.url) ? null : event;
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App
      initialRoute={callback && pendingEquiposInvite?.returnFromAuth ? 'equipos' : undefined}
      initialEquiposInvite={initialEquiposInvite}
    />
    <Analytics />
  </StrictMode>,
);

// PWA (F1-12): offline app shell with user-controlled safe updates. Only in production builds.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void swUpdater.start();
}
