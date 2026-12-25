// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LogoutSheet } from '../src/components/Overlays';

afterEach(cleanup);

const labels = { expand: 'Expandir panel', collapse: 'Reducir panel', close: 'Cerrar' };

function renderSheet(onConfirm: () => Promise<unknown>, onClose = vi.fn()) {
  render(
    <LogoutSheet
      dragLabels={labels}
      pendingChanges={0}
      title="¿Cerrar sesión?"
      text="Tus guardias están en la nube."
      pendingText=""
      confirmLabel="Cerrar sesión"
      cancelLabel="Cancelar"
      busyLabel="Cerrando sesión…"
      busyNote="Un momento, no cierres Sun."
      onConfirm={onConfirm}
      onClose={onClose}
    />,
  );
  return onClose;
}

it('keeps the sheet open with "Cerrando sesión…" until signing out is saved', async () => {
  let finish!: () => void;
  const onConfirm = vi.fn(() => new Promise<void>((done) => (finish = done)));
  const onClose = renderSheet(onConfirm);

  fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
  expect(onConfirm).toHaveBeenCalledTimes(1);
  const busy = screen.getByRole('button', { name: 'Cerrando sesión…' });
  expect(busy).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('Un momento, no cierres Sun.');
  expect(screen.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument();

  // Nothing closes it meanwhile: not its close button, not Escape.
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(busy);
  expect(onConfirm).toHaveBeenCalledTimes(1);

  await act(async () => finish());
});

it('comes back to the choice if signing out fails outright', async () => {
  renderSheet(() => Promise.reject(new Error('falla')));
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
  await act(async () => {});
  expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
});
