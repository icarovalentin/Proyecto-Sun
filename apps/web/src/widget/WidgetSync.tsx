import { Capacitor, registerPlugin } from '@capacitor/core';
import { useEffect, useMemo, useRef } from 'react';
import { useSun } from '../data/SunContext';
import type { AppRoute } from '../routes';
import { useNowMinute } from '../reminders/ReminderScheduler';
import { buildWidgetData, type WidgetData } from './widgetModel';

export interface WidgetPinStatus {
  /** The launcher can add the widget from inside the app. */
  supported: boolean;
  /** Sun widgets already on the home screen. */
  count: number;
}

/** SunWidgetPlugin.java: keeps the widget's data and the route a widget tap asked for. */
export interface SunWidgetPluginApi {
  update(options: { data: WidgetData }): Promise<void>;
  takeLaunchRoute(): Promise<{ route: string | null }>;
  pinStatus?(): Promise<WidgetPinStatus>;
  /** Opens Android's "add widget" window. `notShown`: the phone did not open it. */
  requestPin?(): Promise<{ result: 'added' | 'dismissed' | 'notShown' }>;
}

let plugin: SunWidgetPluginApi | null | undefined;

export function getWidgetPlugin(): SunWidgetPluginApi | null {
  if (plugin === undefined) {
    plugin =
      Capacitor.getPlatform() === 'android'
        ? registerPlugin<SunWidgetPluginApi>('SunWidget')
        : null;
  }
  return plugin;
}

export function setWidgetPlugin(next: SunWidgetPluginApi | null | undefined): void {
  plugin = next;
}

/**
 * Sends one snapshot at a time to the Android widget. Only the newest pending snapshot is kept,
 * and a snapshot equal to the last completed one is only skipped when nothing else is in flight,
 * so returning to A while B is still being written queues A again instead of leaving B on screen.
 */
export function useWidgetDataSync(api: SunWidgetPluginApi | null, data: WidgetData): void {
  const lastSent = useRef('');
  const queued = useRef<{ key: string; data: WidgetData } | null>(null);
  const sending = useRef(false);
  const apiRef = useRef(api);
  apiRef.current = api;

  useEffect(() => {
    if (!apiRef.current) return;
    const key = JSON.stringify(data);
    // While a write is in flight (or queued), equal-to-last is not a no-op: returning to the
    // previous snapshot must supersede the newer snapshot that is still being written.
    if (!sending.current && !queued.current && key === lastSent.current) return;
    // Keep only the newest snapshot; one plugin write runs at a time so a slow older
    // update can never finish after a newer one and overwrite the widget with stale data.
    queued.current = { key, data };
    if (sending.current) return;
    sending.current = true;
    const flush = (): void => {
      const plugin = apiRef.current;
      const next = queued.current;
      if (!plugin || !next) {
        sending.current = false;
        return;
      }
      queued.current = null;
      Promise.resolve()
        .then(() => plugin.update({ data: next.data }))
        .then(
          () => {
            lastSent.current = next.key;
            flush();
          },
          () => {
            // A plugin that is missing or older than this app rejects; the next change tries again.
            lastSent.current = '';
            flush();
          },
        );
    };
    flush();
  }, [api, data]);
}

/** Sends the widget's data whenever what it shows changes (Android app only). */
export function WidgetSync({ api = getWidgetPlugin() }: { api?: SunWidgetPluginApi | null }) {
  const { state } = useSun();
  // The next guardia changes as time passes, so recompute every 10 minutes.
  const minute = useNowMinute(10 * 60_000);
  const data = useMemo(
    () =>
      state.ready
        ? buildWidgetData({
            guardias: state.guardias,
            institutions: state.institutions,
            batches: state.batches,
            t: state.t,
            nowMinute: minute,
          })
        : // Not ready yet (loading, sign-out or account switch): clear any data from a
          // previous account before the app paints instead of keeping it on the home screen.
          buildWidgetData({
            guardias: [],
            institutions: [],
            batches: [],
            t: state.t,
            nowMinute: minute,
          }),
    [state.ready, state.guardias, state.institutions, state.batches, state.t, minute],
  );
  useWidgetDataSync(api, data);
  return null;
}

/** Opens the screen that a widget button asked for (today only "Registrar guardia"). */
export function useWidgetLaunchRoute(
  navigate: (route: AppRoute) => void,
  enabled: boolean,
  api: SunWidgetPluginApi | null = getWidgetPlugin(),
): void {
  const go = useRef(navigate);
  go.current = navigate;
  useEffect(() => {
    if (!api || !enabled || typeof document === 'undefined') return;
    const check = () => {
      Promise.resolve()
        .then(() => api.takeLaunchRoute())
        .then(({ route }) => {
          if (route === 'registro') go.current('registro');
        })
        .catch(() => undefined);
    };
    check();
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [api, enabled]);
}
