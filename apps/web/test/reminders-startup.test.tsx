// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createTranslator } from '@sun/i18n';
import type { ReminderPlatform } from '../src/reminders/platform';

const sun = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('../src/data/SunContext', () => ({ useSun: () => sun.current }));

import { ReminderScheduler } from '../src/reminders/ReminderScheduler';

afterEach(() => cleanup());

function makeState(ready: boolean) {
  return {
    ready,
    t: createTranslator('PY'),
    prefs: {
      reminderBefore2h: true,
      reminderQuietEnabled: false,
      reminderQuietStart: '22:00',
      reminderQuietEnd: '07:00',
    },
    guardias: [],
    institutions: [],
  };
}

it('does not clear or arm alarms before permission and account data finish loading', async () => {
  let resolvePermission!: (state: 'granted') => void;
  const calls: Array<{ ids: number[]; owner?: string }> = [];
  const platform: ReminderPlatform = {
    native: true,
    permission: () =>
      new Promise((resolve) => {
        resolvePermission = resolve;
      }),
    request: async () => 'granted',
    sync: async (list, options) =>
      void calls.push({ ids: list.map((r) => r.id), owner: options?.owner }),
    subscribe: () => () => {},
  };

  const store = { db: { accountId: 'acct-a' } };
  sun.current = { state: makeState(false), store };
  const view = render(<ReminderScheduler platform={platform} />);
  await act(async () => {
    await Promise.resolve();
  });
  expect(calls).toEqual([]);

  // Account data loaded (same store), but the permission is still unknown: nothing is written.
  sun.current = { state: makeState(true), store };
  view.rerender(<ReminderScheduler platform={platform} />);
  await act(async () => {
    await Promise.resolve();
  });
  expect(calls).toEqual([]);

  // Permission arrives: the first write happens once, owned by the account.
  await act(async () => {
    resolvePermission('granted');
    await Promise.resolve();
  });
  expect(calls).toEqual([{ ids: [], owner: 'acct-a' }]);
});
