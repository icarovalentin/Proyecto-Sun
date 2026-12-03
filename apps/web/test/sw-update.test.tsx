import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_TIMES, type Clock } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { createTranslator } from '@sun/i18n';
import { SwUpdateBanner } from '../src/components/SyncStates';
import { SunStore } from '../src/data/store';
import { informeImportFailureKind } from '../src/pdf/useInforme';
import {
  SW_ACTIVATE_MESSAGE,
  createSwUpdateController,
  isPageFormDirty,
  registerDirtyFormProbe,
  type SwChannelLike,
  type SwContainerLike,
  type SwMessageEventLike,
  type SwRegistrationLike,
  type SwWorkerLike,
} from '../src/pwa/swUpdate';

const t = createTranslator('PY');
const dbs: SunDatabase[] = [];
let seq = 0;

function fakeClock(start: string): Clock {
  return { now: () => start };
}

class MockChannelBus {
  private readonly peers = new Set<(event: { data: unknown }) => void>();

  connect(): SwChannelLike {
    const own = new Set<(event: { data: unknown }) => void>();
    const wrapped = (ev: { data: unknown }) => {
      for (const l of own) l(ev);
    };
    this.peers.add(wrapped);
    return {
      postMessage: (data: unknown) => {
        for (const p of this.peers) {
          if (p !== wrapped) p({ data });
        }
      },
      addEventListener: (_type, fn) => {
        own.add(fn);
      },
      removeEventListener: (_type, fn) => {
        own.delete(fn);
      },
      close: () => {
        this.peers.delete(wrapped);
        own.clear();
      },
    };
  }
}

function createSwHarness(opts: { initialWaiting?: boolean; controller?: boolean } = {}) {
  const containerListeners = new Map<string, Set<(event?: SwMessageEventLike) => void>>();
  const regListeners = new Map<string, Set<() => void>>();
  const workerListeners = new Map<SwWorkerLike, Set<() => void>>();

  const makeWorker = (scriptURL: string, initialState = 'installed'): SwWorkerLike => ({
    scriptURL,
    state: initialState,
    postMessage: vi.fn(),
    addEventListener: (_t, fn) => {
      const set = workerListeners.get(w) ?? new Set();
      set.add(fn);
      workerListeners.set(w, set);
    },
    removeEventListener: (_t, fn) => {
      workerListeners.get(w)?.delete(fn);
    },
  });
  let w: SwWorkerLike = makeWorker('https://sun.test/sw.js?v=74cac287d1a943e8');

  const reg: SwRegistrationLike = {
    waiting: opts.initialWaiting ? w : null,
    installing: null,
    active:
      opts.controller !== false
        ? makeWorker('https://sun.test/sw.js?v=b6103200ac9a1ede', 'activated')
        : null,
    update: vi.fn(async () => {}),
    addEventListener: (type, fn) => {
      const set = regListeners.get(type) ?? new Set();
      set.add(fn);
      regListeners.set(type, set);
    },
    removeEventListener: (type, fn) => {
      regListeners.get(type)?.delete(fn);
    },
  };

  const container: SwContainerLike = {
    controller: opts.controller !== false ? reg.active! : null,
    register: vi.fn(async () => reg),
    addEventListener: (type, fn) => {
      const set = containerListeners.get(type) ?? new Set();
      set.add(fn as (event?: SwMessageEventLike) => void);
      containerListeners.set(type, set);
    },
    removeEventListener: (type, fn) => {
      containerListeners.get(type)?.delete(fn as (event?: SwMessageEventLike) => void);
    },
  };

  return {
    reg,
    container,
    emitUpdateFound: () => {
      w = makeWorker('https://sun.test/sw.js?v=new', 'installing');
      reg.installing = w;
      for (const fn of regListeners.get('updatefound') ?? []) fn();
      w.state = 'installed';
      reg.waiting = w;
      reg.installing = null;
      for (const fn of workerListeners.get(w) ?? []) fn();
    },
    emitControllerChange: () => {
      container.controller = { ...w, state: 'activated' };
      for (const fn of containerListeners.get('controllerchange') ?? []) fn();
    },
    emitMessage: (ev: SwMessageEventLike) => {
      for (const fn of containerListeners.get('message') ?? []) fn(ev);
    },
  };
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('safe service worker updates (active/waiting, multi-tab, dirty forms, offline)', () => {
  it('ignores first control and protects an active recovery on replacement before register resolves', async () => {
    const harness = createSwHarness({ controller: false });
    let finishRegistration!: (reg: SwRegistrationLike) => void;
    vi.mocked(harness.container.register).mockReturnValueOnce(
      new Promise((resolve) => {
        finishRegistration = resolve;
      }),
    );
    const reload = vi.fn();
    const updater = createSwUpdateController({
      swContainer: harness.container,
      reload,
      isDirty: () => true,
      createChannel: () => null,
    });
    const started = updater.start();
    harness.emitControllerChange();
    expect(updater.getSnapshot().phase).toBe('idle');
    harness.emitControllerChange();
    expect(updater.getSnapshot().phase).toBe('awaiting-safe-reload');
    expect(reload).not.toHaveBeenCalled();
    finishRegistration(harness.reg);
    await started;
    updater.destroy();
  });
  it('detects pre-existing waiting worker with active controller and updates safely keeping Dexie data', async () => {
    const db = new SunDatabase(`sun-sw-data-${++seq}`);
    dbs.push(db);
    const store = new SunStore({ db, clock: fakeClock('2026-12-02T12:00:00Z') });
    await store.refresh();
    const inst = await store.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 50_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await store.saveGuardia(inst.id, { date: '2026-12-01', start: '07:00', end: '19:00' });

    const harness = createSwHarness({ initialWaiting: true, controller: true });
    const reload = vi.fn();
    const ctrl = createSwUpdateController({
      swContainer: harness.container,
      isOnline: () => true,
      isDirty: () => false,
      reload,
      createChannel: () => null,
      doc: null,
      win: null,
    });

    await ctrl.start();
    expect(harness.container.register).toHaveBeenCalledWith('/sw.js', { updateViaCache: 'none' });
    expect(ctrl.getSnapshot().phase).toBe('update-ready');
    expect(reload).not.toHaveBeenCalled();

    const status = ctrl.applyUpdate();
    expect(status).toBe('activating');
    expect(harness.reg.waiting?.postMessage).toHaveBeenCalledWith({ type: SW_ACTIVATE_MESSAGE });

    // Controller change triggers a single reload; repeated events are ignored.
    harness.emitControllerChange();
    harness.emitControllerChange();
    expect(reload).toHaveBeenCalledTimes(1);

    // IndexedDB data survives SW activation untouched.
    expect(store.getSnapshot().guardias).toHaveLength(1);
    expect(store.getSnapshot().pendingChanges).toBe(2);
    ctrl.destroy();
  });

  it('protects unsaved forms from auto-reload until explicit confirmation, including across probes', async () => {
    let dirty = true;
    const unregister = registerDirtyFormProbe(() => dirty);
    const harness = createSwHarness({ initialWaiting: false, controller: true });
    const reload = vi.fn();
    const ctrl = createSwUpdateController({
      swContainer: harness.container,
      isOnline: () => true,
      reload,
      createChannel: () => null,
      doc: null,
      win: null,
    });

    await ctrl.start();
    expect(ctrl.getSnapshot().phase).toBe('idle');

    harness.emitUpdateFound();
    expect(ctrl.getSnapshot().phase).toBe('update-ready');

    // First tap asks for confirmation instead of throwing away form state.
    expect(ctrl.applyUpdate()).toBe('confirm-dirty');
    expect(ctrl.getSnapshot().confirmDirty).toBe(true);
    expect(reload).not.toHaveBeenCalled();

    // User saves/clears dirty state -> confirmation or clean apply proceeds.
    dirty = false;
    unregister();
    expect(ctrl.applyUpdate()).toBe('activating');
    harness.emitControllerChange();
    expect(reload).toHaveBeenCalledOnce();
    ctrl.destroy();
  });

  it('coordinates multiple open tabs: idle sibling reloads while dirty sibling keeps its form', async () => {
    const bus = new MockChannelBus();
    const tabA = createSwHarness({ initialWaiting: true, controller: true });
    const tabB = createSwHarness({ initialWaiting: true, controller: true });
    const tabC = createSwHarness({ initialWaiting: true, controller: true });

    const reloadA = vi.fn();
    const reloadB = vi.fn();
    const reloadC = vi.fn();

    const ctrlA = createSwUpdateController({
      swContainer: tabA.container,
      isOnline: () => true,
      isDirty: () => false,
      reload: reloadA,
      createChannel: () => bus.connect(),
      doc: null,
      win: null,
    });
    const ctrlB = createSwUpdateController({
      swContainer: tabB.container,
      isOnline: () => true,
      isDirty: () => false,
      reload: reloadB,
      createChannel: () => bus.connect(),
      doc: null,
      win: null,
    });
    const ctrlC = createSwUpdateController({
      swContainer: tabC.container,
      isOnline: () => true,
      isDirty: () => true,
      reload: reloadC,
      createChannel: () => bus.connect(),
      doc: null,
      win: null,
    });

    await Promise.all([ctrlA.start(), ctrlB.start(), ctrlC.start()]);
    ctrlA.applyUpdate();

    tabA.emitControllerChange();
    tabB.emitControllerChange();
    tabC.emitControllerChange();

    expect(reloadA).toHaveBeenCalledOnce();
    expect(reloadB).toHaveBeenCalledOnce();
    expect(reloadC).not.toHaveBeenCalled();
    expect(ctrlC.getSnapshot().phase).toBe('awaiting-safe-reload');

    // Once user in Tab C confirms reload, it reloads on demand.
    expect(ctrlC.applyUpdate({ forceDirty: true })).toBe('reloaded');
    expect(reloadC).toHaveBeenCalledOnce();

    ctrlA.destroy();
    ctrlB.destroy();
    ctrlC.destroy();
  });

  it('defers SW activation while offline and keeps cached app working', async () => {
    let online = false;
    const harness = createSwHarness({ initialWaiting: true, controller: true });
    const reload = vi.fn();
    const ctrl = createSwUpdateController({
      swContainer: harness.container,
      isOnline: () => online,
      isDirty: () => false,
      reload,
      createChannel: () => null,
      doc: null,
      win: null,
    });

    await ctrl.start();
    expect(ctrl.applyUpdate()).toBe('offline');
    expect(ctrl.getSnapshot().phase).toBe('offline-deferred');
    expect(harness.reg.waiting?.postMessage).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();

    online = true;
    await ctrl.checkForUpdate();
    expect(ctrl.applyUpdate()).toBe('activating');
    expect(harness.reg.waiting?.postMessage).toHaveBeenCalledWith({ type: SW_ACTIVATE_MESSAGE });
    ctrl.destroy();
  });

  it('resumes an already activated controllerchange when back online, with or without a dirty form', async () => {
    const run = async (dirty: boolean) => {
      let online = false;
      const winListeners = new Map<string, Set<() => void>>();
      const win = {
        addEventListener: (type: string, fn: () => void) => {
          const set = winListeners.get(type) ?? new Set<() => void>();
          set.add(fn);
          winListeners.set(type, set);
        },
        removeEventListener: (type: string, fn: () => void) => {
          winListeners.get(type)?.delete(fn);
        },
        emit: (type: string) => {
          for (const fn of winListeners.get(type) ?? []) fn();
        },
      };
      const harness = createSwHarness({ initialWaiting: false, controller: true });
      const reload = vi.fn();
      const ctrl = createSwUpdateController({
        swContainer: harness.container,
        isOnline: () => online,
        isDirty: () => dirty,
        reload,
        createChannel: () => null,
        doc: null,
        win: win as unknown as Window,
      });
      await ctrl.start();
      expect(harness.reg.waiting).toBeNull();

      harness.emitControllerChange();
      expect(ctrl.getSnapshot().phase).toBe('offline-deferred');
      expect(reload).not.toHaveBeenCalled();

      online = true;
      win.emit('online');
      if (dirty) {
        expect(ctrl.getSnapshot().phase).toBe('awaiting-safe-reload');
        expect(reload).not.toHaveBeenCalled();
      } else {
        expect(reload).toHaveBeenCalledOnce();
      }
      ctrl.destroy();
    };

    await run(false);
    await run(true);
  });

  it('distinguishes a lazy PDF import failure during an update from an ordinary PDF error', () => {
    expect(informeImportFailureKind('idle')).toBe('error');
    for (const phase of [
      'update-ready',
      'activating',
      'awaiting-safe-reload',
      'offline-deferred',
    ] as const) {
      expect(informeImportFailureKind(phase)).toBe('update-required');
    }
    expect(t.t('pdf.updateRequired')).toContain('Guardá tu borrador');
  });

  it('renders Solsticio SwUpdateBanner states and hides when dismissed', () => {
    const readyHtml = renderToStaticMarkup(
      <SwUpdateBanner
        t={t}
        state={{
          phase: 'update-ready',
          dismissed: false,
          confirmDirty: false,
          dirtyAtAction: false,
          waitingWorkerScript: '/sw.js',
        }}
        onUpdate={() => {}}
        onDismiss={() => {}}
      />,
    );
    expect(readyHtml).toContain('Hay una versión nueva de Sun');
    expect(readyHtml).toContain('Actualizar');
    expect(readyHtml).toContain('Después');

    const dirtyHtml = renderToStaticMarkup(
      <SwUpdateBanner
        t={t}
        state={{
          phase: 'awaiting-safe-reload',
          dismissed: false,
          confirmDirty: true,
          dirtyAtAction: true,
          waitingWorkerScript: '/sw.js',
        }}
        onUpdate={() => {}}
        onDismiss={() => {}}
      />,
    );
    expect(dirtyHtml).toContain('Recargar igual');

    const dismissedHtml = renderToStaticMarkup(
      <SwUpdateBanner
        t={t}
        state={{
          phase: 'update-ready',
          dismissed: true,
          confirmDirty: false,
          dirtyAtAction: false,
          waitingWorkerScript: '/sw.js',
        }}
        onUpdate={() => {}}
        onDismiss={() => {}}
      />,
    );
    expect(dismissedHtml).toBe('');
  });

  it('preserves blurred React-controlled drafts on controllerchange', async () => {
    const harness = createSwHarness({ initialWaiting: true, controller: true });
    const reload = vi.fn();

    type DocHandler = (ev: unknown) => void;
    const docListeners = new Map<string, Set<DocHandler>>();
    const bodyEl = { tagName: 'BODY', isConnected: true };
    const inputEl = {
      tagName: 'INPUT',
      type: 'text',
      value: '',
      defaultValue: '',
      isConnected: true,
    };
    const mockDoc = {
      visibilityState: 'visible',
      activeElement: bodyEl,
      querySelector: () => null,
      querySelectorAll: () => [inputEl],
      addEventListener: (type: string, fn: DocHandler) => {
        const set = docListeners.get(type) ?? new Set();
        set.add(fn);
        docListeners.set(type, set);
      },
      removeEventListener: (type: string, fn: DocHandler) => {
        docListeners.get(type)?.delete(fn);
      },
      emit: (type: string, ev: unknown) => {
        for (const fn of docListeners.get(type) ?? []) fn(ev);
      },
    };

    const ctrl = createSwUpdateController({
      swContainer: harness.container,
      isOnline: () => true,
      reload,
      createChannel: () => null,
      doc: mockDoc as unknown as Document,
      win: null,
    });

    await ctrl.start();

    // Simulate React controlled input: focusin captures initial "", user types "RASCUNHO NOVO QA"
    // (React updates defaultValue to match value), then user clicks a Color button leaving activeElement on BODY.
    mockDoc.activeElement = inputEl;
    mockDoc.emit('focusin', { target: inputEl });
    inputEl.value = 'RASCUNHO NOVO QA';
    inputEl.defaultValue = 'RASCUNHO NOVO QA';
    mockDoc.emit('input', { target: inputEl });
    mockDoc.activeElement = bodyEl;

    // Naive DOM value!==defaultValue check alone cannot see the blurred draft, yet controller catches it!
    expect(isPageFormDirty(mockDoc as unknown as Document)).toBe(false);

    // controllerchange and first "Actualizar" click must block auto-reload and preserve the blurred draft.
    harness.emitControllerChange();
    expect(reload).not.toHaveBeenCalled();
    expect(ctrl.getSnapshot().phase).toBe('awaiting-safe-reload');
    expect(ctrl.getSnapshot().confirmDirty).toBe(true);

    // Explicitly confirming "Recargar igual" reloads on demand.
    expect(ctrl.applyUpdate({ forceDirty: true })).toBe('reloaded');
    expect(reload).toHaveBeenCalledOnce();
    ctrl.destroy();
  });
});
