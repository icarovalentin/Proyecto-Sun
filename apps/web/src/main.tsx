import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import * as Sentry from '@sentry/react';
import { Analytics } from '@vercel/analytics/react';
import { App } from './App';
import { webAuthCallback } from './data/authCallback';
import { installBackHandler } from './navigation/sheetBack';
import { swUpdater } from './pwa/swUpdate';
import { sentryOptions } from './sentryPrivacy';
import { takeEquiposInviteFromUrl } from './routes';
import { readPendingInvite, rememberIncomingInvite } from './equipos/inviteSession';
import './fonts/fonts.css';
import './styles.css';

const sentryDsn = (import.meta.env.VITE_SENTRY_DSN as string | undefined)?.trim();
const callback = webAuthCallback(new URL(window.location.href));
const incomingToken = takeEquiposInviteFromUrl();
const incomingEquiposInvite = incomingToken === null ? null : rememberIncomingInvite(incomingToken);
const pendingEquiposInvite = readPendingInvite();
const initialEquiposInvite = incomingEquiposInvite ?? pendingEquiposInvite;
// The auth SDK consumes the callback URL before the app resumes normal navigation.
if (sentryDsn && !callback) {
  Sentry.init(sentryOptions(sentryDsn, import.meta.env.MODE));
}

installBackHandler();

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
