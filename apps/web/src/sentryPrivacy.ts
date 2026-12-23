import type { Breadcrumb, BreadcrumbHint, BrowserOptions, ErrorEvent } from '@sentry/react';

/**
 * EX-22: error reports must not carry personal data. Everything that leaves for Sentry goes
 * through these functions: account ids, e-mails, tokens, institution names and amounts stay out,
 * while the error type, its stack and the technical trail remain.
 */

const hasInviteUrl = (value: unknown) => typeof value === 'string' && /#\/?equipos\?/.test(value);

/** Masks identifiers and secrets inside free text. */
export function maskText(text: string): string {
  return (
    text
      // V8 quotes a piece of the parsed content when JSON.parse fails.
      .replace(/"[\s\S]*"(?=(?:\.\.\.)? is not valid JSON)/g, '"[content]"')
      .replace(/https?:\/\/[^\s"'<>]+/gi, (url) => url.replace(/[?#].*$/, ''))
      .replace(/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, '[token]')
      .replace(/\bBearer\s+[^\s"',]+/gi, 'Bearer [token]')
      .replace(
        /[^\s@"'<>()[\]{},;:=/]+(?:@|%40)[^\s@"'<>()[\]{},;:=/]+\.[^\s@"'<>()[\]{},;:=/]+/gi,
        '[email]',
      )
      .replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '[id]')
      .replace(/\b[0-9a-f]{32,}\b/gi, '[token]')
  );
}

/** Keeps only origin and path: queries carry account ids and hashes can carry tokens. */
export function safeUrl(url: string): string {
  if (/^data:/i.test(url)) return 'data:';
  return maskText(url.replace(/[?#][\s\S]*$/, ''));
}

/** Tag and classes only. Labels and titles show institution names, dates and amounts. */
function describeElement(target: unknown): string | undefined {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return undefined;
  const path: string[] = [];
  for (let el: Element | null = target; el && path.length < 3; el = el.parentElement) {
    const classes = (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
    path.unshift([el.tagName.toLowerCase(), ...classes].join('.'));
  }
  return path.join(' > ');
}

/** Rebuilds each breadcrumb from the few fields known to be safe. */
export function safeBreadcrumb(breadcrumb: Breadcrumb, hint?: BreadcrumbHint): Breadcrumb | null {
  const data = breadcrumb.data ?? {};
  if (Object.values(data).some(hasInviteUrl)) return null;
  const { category, level, type, timestamp } = breadcrumb;
  const safe: Breadcrumb = { category, level, type, timestamp };
  if (category?.startsWith('ui.')) {
    const event = hint?.event as { target?: unknown } | undefined;
    safe.message = describeElement(event?.target);
  } else if (category === 'fetch' || category === 'xhr' || category === 'navigation') {
    safe.data = {};
    for (const key of ['url', 'from', 'to']) {
      if (typeof data[key] === 'string') safe.data[key] = safeUrl(data[key]);
    }
    for (const key of ['method', 'status_code']) {
      if (data[key] !== undefined) safe.data[key] = data[key];
    }
  }
  return safe;
}

/** Rebuilds the event from an allowlist, so user, extra, tags and new fields never leave. */
export function safeEvent(event: ErrorEvent): ErrorEvent | null {
  if (hasInviteUrl(event.request?.url)) return null;
  const { trace, culture, react } = event.contexts ?? {};
  const userAgent = event.request?.headers?.['User-Agent'];
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    environment: event.environment,
    release: event.release,
    dist: event.dist,
    sdk: event.sdk,
    debug_meta: event.debug_meta,
    sdkProcessingMetadata: event.sdkProcessingMetadata,
    breadcrumbs: event.breadcrumbs,
    ...(event.message ? { message: maskText(event.message) } : {}),
    ...(event.exception
      ? {
          exception: {
            values: event.exception.values?.map((item) => ({
              type: item.type,
              ...(item.value === undefined ? {} : { value: maskText(item.value) }),
              ...(item.mechanism
                ? { mechanism: { type: item.mechanism.type, handled: item.mechanism.handled } }
                : {}),
              ...(item.stacktrace
                ? {
                    stacktrace: {
                      frames: item.stacktrace.frames?.map((frame) => ({
                        ...(frame.filename ? { filename: safeUrl(frame.filename) } : {}),
                        function: frame.function,
                        lineno: frame.lineno,
                        colno: frame.colno,
                        in_app: frame.in_app,
                      })),
                    },
                  }
                : {}),
            })),
          },
        }
      : {}),
    ...(event.request
      ? {
          request: {
            ...(event.request.url ? { url: safeUrl(event.request.url) } : {}),
            ...(userAgent ? { headers: { 'User-Agent': userAgent } } : {}),
          },
        }
      : {}),
    contexts: {
      ...(trace ? { trace } : {}),
      ...(culture ? { culture } : {}),
      ...(react?.version ? { react: { version: react.version } } : {}),
    },
  };
}

export function sentryOptions(dsn: string, environment: string): BrowserOptions {
  return {
    dsn,
    environment,
    tracesSampleRate: 0.1,
    // Sends `infer_ip: never`, so Sentry does not store the address the report came from.
    dataCollection: { userInfo: false },
    beforeBreadcrumb: safeBreadcrumb,
    beforeSend: safeEvent,
  };
}
