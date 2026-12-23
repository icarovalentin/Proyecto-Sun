// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { ReminderSwitches } from '../src/reminders/RemindersSettings';
import type { ReminderPermission, ReminderPlatform } from '../src/reminders/platform';

afterEach(() => cleanup());

function platformWith(permission: ReminderPermission): ReminderPlatform {
  return {
    permission: async () => permission,
    request: async () => permission,
    sync: async () => {},
    subscribe: () => () => {},
  };
}

async function setup(permission: ReminderPermission) {
  const db = new SunDatabase(`avisos-${crypto.randomUUID()}`);
  const store = new SunStore({ db });
  await store.refresh();
  render(
    <SunProvider store={store}>
      <ReminderSwitches platform={platformWith(permission)} />
    </SunProvider>,
  );
  return { db, store };
}

it.each([
  ['default', 'Permitir avisos'],
  ['denied', 'Notificaciones bloqueadas en este navegador'],
  ['unsupported', 'Este navegador no admite notificaciones'],
  ['granted', 'No tenés guardias próximas'],
] as const)('shows the %s permission state inside the AVISOS block', async (permission, text) => {
  const { db } = await setup(permission);
  expect(await screen.findByText(new RegExp(text))).toBeInTheDocument();
  expect(screen.getByRole('switch', { name: 'Recordatorio de guardia' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  cleanup();
  await db.delete();
});

it('quiet hours are off by default and show the times when turned on', async () => {
  const { db } = await setup('granted');
  const quiet = await screen.findByRole('switch', { name: 'Horario silencioso' });
  expect(quiet).toHaveAttribute('aria-checked', 'false');
  expect(screen.queryByLabelText('Desde')).toBeNull();
  fireEvent.click(quiet);
  expect(await screen.findByLabelText('Desde')).toHaveValue('22:00');
  expect(screen.getByLabelText('Hasta')).toHaveValue('07:00');
  cleanup();
  await db.delete();
});
