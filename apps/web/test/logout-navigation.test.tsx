// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SunDatabase } from '@sun/data';
import { SunApp } from '../src/App';
import { createAuthController } from '../src/data/auth';
import { SunStore } from '../src/data/store';

let db: SunDatabase;

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await db.delete();
});

it.each([
  { route: 'ajustes', desktop: false },
  { route: 'perfil', desktop: true },
] as const)('opens the sign-in route after logout from $route', async ({ route, desktop }) => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: desktop && query.includes('960px'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
  window.history.replaceState(null, '', '#/' + route);
  db = new SunDatabase('sun-logout-navigation');
  const store = new SunStore({ db });
  const auth = {
    ...createAuthController(null),
    configured: true,
    getUser: async () => ({ id: 'test-account', email: 'qa@example.invalid', name: 'QA' }),
    signOut: vi.fn(async () => ({ ok: true as const })),
  };
  render(<SunApp store={store} auth={auth} remote={null} />);

  fireEvent.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Cerrar sesión' }),
  );

  await waitFor(() => {
    expect(auth.signOut).toHaveBeenCalledOnce();
    expect(window.location.hash).toBe('#/entrar');
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument();
  });
});
