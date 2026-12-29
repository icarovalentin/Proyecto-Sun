import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export const ANDROID_AUTH_REDIRECT = 'com.kodaapps.sun://auth/callback';

interface SunAuthPlugin {
  openBrowser(options: { url: string }): Promise<void>;
  /** Opens the Gmail app, or the phone's mail app without it; rejects when there is neither. */
  openMail(): Promise<void>;
  getCallback(): Promise<{ url?: string }>;
  ackCallback?(options: { url: string }): Promise<{ url?: string } | void>;
  addListener(
    name: 'callback',
    listener: (event: { url?: string }) => void,
  ): Promise<PluginListenerHandle>;
}

export const isAndroidApp = () =>
  Capacitor.getPlatform() === 'android' && Capacitor.isNativePlatform();
export const SunAuth = registerPlugin<SunAuthPlugin>('SunAuth');

export function androidCallback(url: string): { code: string } | { invalid: true } | null {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return null;
  }
  if (
    target.protocol !== 'com.kodaapps.sun:' ||
    target.host !== 'auth' ||
    target.pathname !== '/callback' ||
    target.username ||
    target.password
  )
    return null;
  const codes = target.searchParams.getAll('code');
  if (
    target.hash ||
    target.searchParams.has('error') ||
    target.searchParams.has('error_code') ||
    codes.length !== 1 ||
    !codes[0]?.trim()
  )
    return { invalid: true };
  return { code: codes[0] };
}

/** Supabase receives the web response in the URL fragment. Preserve hash navigation for all other URLs. */
export function webAuthCallback(url: URL) {
  const fragment = new URLSearchParams(url.hash.slice(1));
  const hasTokens = fragment.has('access_token') || fragment.has('refresh_token');
  const hasSession = ['access_token', 'refresh_token', 'expires_in', 'token_type'].every((key) =>
    fragment.get(key),
  );
  const hasError = [url.searchParams, fragment].some(
    (params) => params.has('error') || params.has('error_code') || params.has('error_description'),
  );
  // The person said no on Google's page. A link that expired also says access_denied, with a code.
  const canceled = [url.searchParams, fragment].some(
    (params) => params.get('error') === 'access_denied' && !params.has('error_code'),
  );
  return hasTokens || hasError
    ? {
        hasError,
        canceled,
        recovery: hasSession && !hasError && fragment.get('type') === 'recovery',
      }
    : null;
}

export function clearWebAuthCallback(url: URL) {
  for (const key of ['error', 'error_code', 'error_description']) url.searchParams.delete(key);
  if (!url.hash.startsWith('#/')) url.hash = '';
  return url;
}
