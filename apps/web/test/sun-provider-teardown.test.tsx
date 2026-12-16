// @vitest-environment jsdom

import 'fake-indexeddb/auto';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SunDatabase } from '@sun/data';
import { SunStore } from '../src/data/store';
import { SunProvider } from '../src/data/SunContext';

const initControls = vi.hoisted(() => ({
  deferredReject: null as ((reason?: unknown) => void) | null,
}));

vi.mock('../src/data/accountStorage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/data/accountStorage')>();
  return {
    ...actual,
    initializeAccountStore: vi.fn(
      () =>
        new Promise<boolean>((_resolve, reject) => {
          initControls.deferredReject = reject;
        }),
    ),
  };
});

afterEach(() => {
  cleanup();
  initControls.deferredReject = null;
  vi.restoreAllMocks();
});

describe('SunProvider jsdom teardown safety', () => {
  it('does not throw ReferenceError when initializeAccountStore rejects after window teardown', async () => {
    const db = new SunDatabase('sun-teardown-race-' + crypto.randomUUID());
    const store = new SunStore({ db });
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    const savedWindow = globalThis.window;
    try {
      render(
        <SunProvider store={store} remote={null}>
          <div>child</div>
        </SunProvider>,
      );

      expect(initControls.deferredReject).toBeTypeOf('function');

      // Simulate jsdom teardown deleting globalThis.window while an async init rejection settles.
      Object.defineProperty(globalThis, 'window', {
        value: undefined,
        configurable: true,
        writable: true,
      });

      initControls.deferredReject!(new Error('indexeddb closed during teardown'));
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally {
      Object.defineProperty(globalThis, 'window', {
        value: savedWindow,
        configurable: true,
        writable: true,
      });
      process.off('unhandledRejection', onUnhandled);
      cleanup();
      await db.delete();
    }

    expect(unhandled).toEqual([]);
  });
});
