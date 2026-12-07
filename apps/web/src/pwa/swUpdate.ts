import { useEffect } from 'react';

export type SwUpdatePhase =
  'idle' | 'update-ready' | 'activating' | 'awaiting-safe-reload' | 'offline-deferred';

export interface SwUpdateState {
  phase: SwUpdatePhase;
  dismissed: boolean;
  confirmDirty: boolean;
  dirtyAtAction: boolean;
  waitingWorkerScript: string | null;
}

export interface SwWorkerLike {
  state?: string;
  scriptURL?: string;
  postMessage(message: unknown): void;
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

export interface SwRegistrationLike {
  waiting: SwWorkerLike | null;
  installing: SwWorkerLike | null;
  active?: SwWorkerLike | null;
  update(): Promise<unknown>;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

export interface SwMessageEventLike {
  data?: unknown;
  ports?: ReadonlyArray<{ postMessage(message: unknown): void }>;
}

export interface SwContainerLike {
  controller: SwWorkerLike | null;
  register(scriptURL: string, options?: RegistrationOptions): Promise<SwRegistrationLike>;
  addEventListener(type: string, listener: (event: SwMessageEventLike) => void): void;
  removeEventListener?(type: string, listener: (event: SwMessageEventLike) => void): void;
}

export interface SwChannelLike {
  postMessage(message: unknown): void;
  addEventListener(type: string, listener: (event: { data: unknown }) => void): void;
  removeEventListener?(type: string, listener: (event: { data: unknown }) => void): void;
  close(): void;
}

export interface SwUpdateDeps {
  swContainer?: SwContainerLike | null;
  isOnline?: () => boolean;
  isDirty?: () => boolean;
  reload?: () => void;
  createChannel?: (name: string) => SwChannelLike | null;
  doc?: Document | null;
  win?: Window | null;
}

export const SW_ACTIVATE_MESSAGE = 'SUN_ACTIVATE_UPDATE';
const SW_CHANNEL_NAME = 'sun-sw-update';

const dirtyProbes = new Map<() => boolean, boolean>();

/** Allows active screens with custom state (not only native inputs) to block unsafe auto-reloads. */
export function registerDirtyFormProbe(probe: () => boolean, visible = true): () => void {
  dirtyProbes.set(probe, visible);
  return () => {
    dirtyProbes.delete(probe);
  };
}

/** Marks the enclosing React form screen dirty while `dirty` stays true. */
export function useDirtyForm(dirty: boolean, visible = true): void {
  useEffect(() => {
    if (!dirty) return;
    return registerDirtyFormProbe(() => true, visible);
  }, [dirty, visible]);
}

function readControlValue(el: Element): string | null {
  const tag = el.tagName?.toLowerCase();
  if (tag === 'input') {
    const input = el as HTMLInputElement;
    if (input.type === 'checkbox' || input.type === 'radio') return String(input.checked);
    if (input.type === 'file') return String(input.files?.length ?? 0);
    return input.value;
  }
  if (tag === 'textarea') return (el as HTMLTextAreaElement).value;
  if (tag === 'select') return (el as HTMLSelectElement).value;
  if ((el as HTMLElement).isContentEditable) return el.textContent ?? '';
  return null;
}

function isEditableControl(el: Element | null | undefined): el is Element {
  return Boolean(el && readControlValue(el) !== null);
}

/** Checks DOM inputs, custom `[data-sun-dirty="true"]` markers and registered probes. */
export function isPageFormDirty(doc: Document | null | undefined, visibleOnly = false): boolean {
  for (const [probe, visible] of dirtyProbes) {
    if (visibleOnly && !visible) continue;
    if (probe()) return true;
  }
  if (!doc) return false;
  if (!visibleOnly && doc.querySelector('[data-sun-dirty="true"]')) return true;
  if (
    visibleOnly &&
    Array.from(doc.querySelectorAll('[data-sun-dirty="true"]')).some(
      (el) => !el.closest('[hidden]'),
    )
  )
    return true;

  const fields = doc.querySelectorAll('input, textarea, select');
  for (const el of fields) {
    if (visibleOnly && el.closest('[hidden]')) continue;
    const tag = el.tagName?.toLowerCase();
    if (tag === 'input') {
      const input = el as HTMLInputElement;
      if (input.disabled || input.readOnly) continue;
      if (
        input.type === 'hidden' ||
        input.type === 'submit' ||
        input.type === 'button' ||
        input.type === 'reset'
      )
        continue;
      if (input.type === 'checkbox' || input.type === 'radio') {
        if (input.checked !== input.defaultChecked) return true;
      } else if (input.value !== input.defaultValue) {
        return true;
      }
    } else if (tag === 'textarea') {
      const area = el as HTMLTextAreaElement;
      if (!area.disabled && !area.readOnly && area.value !== area.defaultValue) return true;
    } else if (tag === 'select') {
      const select = el as HTMLSelectElement;
      if (!select.disabled && select.options) {
        for (const opt of select.options) {
          if (opt.selected !== opt.defaultSelected) return true;
        }
      }
    }
  }

  const active = doc.activeElement;
  if (active) {
    const tag = active.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      const inputEl = active as HTMLInputElement;
      if (!inputEl.readOnly && !inputEl.disabled && inputEl.type !== 'button') return true;
    }
    if ((active as HTMLElement).isContentEditable) return true;
  }

  return false;
}

const INITIAL_STATE: SwUpdateState = {
  phase: 'idle',
  dismissed: false,
  confirmDirty: false,
  dirtyAtAction: false,
  waitingWorkerScript: null,
};

export interface SwUpdateController {
  subscribe(listener: () => void): () => void;
  getSnapshot(): SwUpdateState;
  start(): Promise<SwRegistrationLike | null>;
  checkForUpdate(): Promise<void>;
  applyUpdate(options?: {
    forceDirty?: boolean;
  }): 'offline' | 'confirm-dirty' | 'reloaded' | 'activating' | 'no-waiting';
  dismiss(): void;
  destroy(): void;
}

export function createSwUpdateController(deps: SwUpdateDeps = {}): SwUpdateController {
  const swContainer =
    deps.swContainer !== undefined
      ? deps.swContainer
      : typeof navigator !== 'undefined' && 'serviceWorker' in navigator
        ? (navigator.serviceWorker as unknown as SwContainerLike)
        : null;
  const doc = deps.doc !== undefined ? deps.doc : typeof document !== 'undefined' ? document : null;
  const win = deps.win !== undefined ? deps.win : typeof window !== 'undefined' ? window : null;
  const isOnline =
    deps.isOnline ?? (() => (typeof navigator !== 'undefined' ? navigator.onLine !== false : true));
  const trackedEdits = new Set<Element>();
  const controlBaselines = new WeakMap<Element, string>();
  const hasTrackedDomEdits = (): boolean => {
    for (const el of trackedEdits) {
      if (!el.isConnected) {
        trackedEdits.delete(el);
        continue;
      }
      const current = readControlValue(el);
      if (current === null) {
        trackedEdits.delete(el);
        continue;
      }
      if (!controlBaselines.has(el) || current !== controlBaselines.get(el)) {
        return true;
      }
    }
    return false;
  };
  const isDirty = deps.isDirty ?? (() => isPageFormDirty(doc) || hasTrackedDomEdits());
  const reload =
    deps.reload ??
    (() => {
      if (win?.location) win.location.reload();
    });
  const createChannel =
    deps.createChannel ??
    ((name: string) =>
      typeof BroadcastChannel !== 'undefined'
        ? (new BroadcastChannel(name) as unknown as SwChannelLike)
        : null);

  let state: SwUpdateState = INITIAL_STATE;
  const listeners = new Set<() => void>();
  let registration: SwRegistrationLike | null = null;
  let channel: SwChannelLike | null = null;
  let started = false;
  let startPromise: Promise<SwRegistrationLike | null> | null = null;
  let forceReloadOnControl = false;
  let updateActivated = false;
  let didReload = false;
  let previousController: SwWorkerLike | null = null;
  const cleanups: Array<() => void> = [];

  const emit = (patch: Partial<SwUpdateState>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };

  const markWaiting = (worker: SwWorkerLike | null) => {
    if (!worker || !swContainer?.controller) return;
    emit({
      phase: 'update-ready',
      dismissed: false,
      waitingWorkerScript: worker.scriptURL ?? null,
    });
  };

  const watchInstalling = (worker: SwWorkerLike | null) => {
    if (!worker || !worker.addEventListener) return;
    const onState = () => {
      if (worker.state === 'installed' && swContainer?.controller) {
        markWaiting(registration?.waiting ?? worker);
      }
    };
    worker.addEventListener('statechange', onState);
    if (worker.removeEventListener) {
      cleanups.push(() => worker.removeEventListener?.('statechange', onState));
    }
  };

  const triggerSafeReload = (explicitForce: boolean) => {
    if (didReload) return;
    if (!isOnline()) {
      emit({ phase: 'offline-deferred', dismissed: false });
      return;
    }
    if (!explicitForce && isDirty()) {
      emit({
        phase: 'awaiting-safe-reload',
        dismissed: false,
        confirmDirty: true,
        dirtyAtAction: true,
      });
      return;
    }
    didReload = true;
    reload();
  };

  const onControllerChange = () => {
    const controller = swContainer?.controller ?? null;
    const replacingController =
      previousController && controller && previousController !== controller;
    previousController = controller;
    if (!replacingController) return;
    updateActivated = true;
    triggerSafeReload(forceReloadOnControl);
  };

  const checkForUpdate = async () => {
    if (!registration || !isOnline()) return;
    try {
      await registration.update();
      if (registration.waiting && swContainer?.controller) {
        markWaiting(registration.waiting);
      }
    } catch {
      /* Ignore transient offline / background check failures */
    }
  };

  const start = async (): Promise<SwRegistrationLike | null> => {
    if (!swContainer) return null;
    if (started && startPromise) return startPromise;
    started = true;

    startPromise = (async () => {
      previousController = swContainer.controller;
      swContainer.addEventListener('controllerchange', onControllerChange);
      cleanups.push(() =>
        swContainer.removeEventListener?.('controllerchange', onControllerChange),
      );

      channel = createChannel(SW_CHANNEL_NAME);
      if (channel) {
        const onChannel = (ev: { data: unknown }) => {
          const msg = ev.data as { type?: string } | null;
          if (msg?.type === 'UPDATE_ACTIVATED' && isDirty()) {
            // Preserve active forms on sibling tabs; wait for user to finish instead of losing inputs.
            emit({
              phase: 'awaiting-safe-reload',
              dismissed: false,
              confirmDirty: true,
              dirtyAtAction: true,
            });
          }
        };
        channel.addEventListener('message', onChannel);
        cleanups.push(() => {
          channel?.removeEventListener?.('message', onChannel);
          channel?.close();
        });
      }

      if (doc) {
        const onVis = () => {
          if (doc.visibilityState === 'visible') {
            void checkForUpdate();
          }
        };
        const onFocusIn = (ev: Event) => {
          const target = ev.target as Element | null;
          if (!isEditableControl(target) || controlBaselines.has(target)) return;
          const val = readControlValue(target);
          if (val !== null) controlBaselines.set(target, val);
        };
        const onDomEdit = (ev: Event) => {
          const target = ev.target as Element | null;
          if (!isEditableControl(target)) return;
          if (
            target.tagName.toLowerCase() === 'input' &&
            (target as HTMLInputElement).type === 'file' &&
            !(target as HTMLInputElement).files?.length
          ) {
            return;
          }
          trackedEdits.add(target);
        };
        const onFormReset = (ev: Event) => {
          const form = ev.target as Element | null;
          if (!form || typeof form.contains !== 'function') return;
          for (const el of [...trackedEdits]) {
            if (form.contains(el)) {
              trackedEdits.delete(el);
              controlBaselines.delete(el);
            }
          }
        };
        doc.addEventListener('visibilitychange', onVis);
        doc.addEventListener('focusin', onFocusIn, true);
        doc.addEventListener('input', onDomEdit, true);
        doc.addEventListener('change', onDomEdit, true);
        doc.addEventListener('reset', onFormReset, true);
        cleanups.push(() => {
          doc.removeEventListener('visibilitychange', onVis);
          doc.removeEventListener('focusin', onFocusIn, true);
          doc.removeEventListener('input', onDomEdit, true);
          doc.removeEventListener('change', onDomEdit, true);
          doc.removeEventListener('reset', onFormReset, true);
          trackedEdits.clear();
        });
      }

      if (win) {
        const onOnline = () => {
          if (state.phase === 'offline-deferred') {
            if (updateActivated) {
              // skipWaiting already cleared registration.waiting; resume the activated reload instead.
              triggerSafeReload(false);
            } else if (registration?.waiting) {
              emit({ phase: 'update-ready', dismissed: false });
            }
          }
          void checkForUpdate();
        };
        win.addEventListener('online', onOnline);
        cleanups.push(() => win.removeEventListener('online', onOnline));
      }

      try {
        registration = await swContainer.register('/sw.js', { updateViaCache: 'none' });
      } catch {
        return null;
      }

      if (registration.waiting && swContainer.controller) {
        markWaiting(registration.waiting);
      }
      if (registration.installing) {
        watchInstalling(registration.installing);
      }
      const onUpdateFound = () => {
        watchInstalling(registration?.installing ?? null);
      };
      registration.addEventListener('updatefound', onUpdateFound);
      cleanups.push(() => registration?.removeEventListener?.('updatefound', onUpdateFound));

      return registration;
    })();

    return startPromise;
  };

  const applyUpdate = (options?: { forceDirty?: boolean }) => {
    const forceDirty = Boolean(options?.forceDirty);
    if (!isOnline()) {
      emit({ phase: 'offline-deferred', dismissed: false });
      return 'offline' as const;
    }

    if (isDirty() && !forceDirty && !state.confirmDirty) {
      emit({ confirmDirty: true, dirtyAtAction: true, dismissed: false });
      return 'confirm-dirty' as const;
    }

    if (state.phase === 'awaiting-safe-reload') {
      didReload = true;
      reload();
      return 'reloaded' as const;
    }

    const waiting = registration?.waiting;
    if (!waiting) {
      return 'no-waiting' as const;
    }

    forceReloadOnControl = true;
    emit({ phase: 'activating', confirmDirty: false, dirtyAtAction: false });
    channel?.postMessage({ type: 'UPDATE_ACTIVATED' });
    waiting.postMessage({ type: SW_ACTIVATE_MESSAGE });
    return 'activating' as const;
  };

  const dismiss = () => {
    emit({ dismissed: true, confirmDirty: false });
  };

  const destroy = () => {
    for (const fn of cleanups.splice(0)) fn();
    listeners.clear();
    started = false;
    startPromise = null;
    registration = null;
    channel = null;
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => state,
    start,
    checkForUpdate,
    applyUpdate,
    dismiss,
    destroy,
  };
}

export const swUpdater = createSwUpdateController();
