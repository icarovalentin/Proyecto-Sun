import { Capacitor, registerPlugin } from '@capacitor/core';
import { useEffect, useMemo, useRef } from 'react';
import { useSun } from '../data/SunContext';
import type { AppRoute } from '../routes';
import { useNowMinute } from '../reminders/ReminderScheduler';
import { buildWidgetData, type WidgetData } from './widgetModel';

/** SunWidgetPlugin.java: keeps the widget's data and the route a widget tap asked for. */
export interface SunWidgetPluginApi {
  update(options: { data: WidgetData }): Promise<void>;
  takeLaunchRoute(): Promise<{ route: string | null }>;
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
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.ready, state.guardias, state.institutions, state.batches, state.t, minute],
  );
  const last = useRef('');
  useEffect(() => {
    if (!api || !data) return;
    const key = JSON.stringify(data);
    if (key === last.current) return;
    last.current = key;
    // A plugin that is missing or older than this app rejects; the next change tries again.
    Promise.resolve()
      .then(() => api.update({ data }))
      .catch(() => {
        last.current = '';
      });
  }, [api, data]);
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
