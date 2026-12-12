// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SunDatabase } from '@sun/data';
import { SunProvider } from '../src/data/SunContext';
import { SunStore } from '../src/data/store';
import { SobreScreen } from '../src/screens/SobreScreen';
import { AjustesScreen } from '../src/screens/AjustesScreen';
import { parseHashRoute } from '../src/routes';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows build metadata and supports navigation from settings and back', async () => {
  vi.stubGlobal('__SUN_VERSION__', '1.2.3');
  vi.stubGlobal('__SUN_COMMIT__', 'abcdef0123456789');
  vi.stubGlobal('__SUN_BUILD__', '42');
  const db = new SunDatabase(`about-${crypto.randomUUID()}`);
  const store = new SunStore({ db });
  await store.refresh();
  const navigate = vi.fn();
  const back = vi.fn();
  const { rerender } = render(
    <SunProvider store={store}>
      <AjustesScreen onNavigate={navigate} />
    </SunProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: /Acerca de Sun/ }));
  expect(navigate).toHaveBeenCalledWith('sobre');
  rerender(
    <SunProvider store={store}>
      <SobreScreen onBack={back} />
    </SunProvider>,
  );
  expect(screen.getByText('1.2.3')).toBeInTheDocument();
  expect(screen.getByText('abcdef0123456789')).toBeInTheDocument();
  expect(screen.getByText('42')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Volver/ }));
  expect(back).toHaveBeenCalledOnce();
  expect(parseHashRoute('#/sobre')).toBe('sobre');
  cleanup();
  await db.delete();
});

it('reports unavailable metadata and omits an unspecified build number', async () => {
  vi.stubGlobal('__SUN_VERSION__', '0.1.0');
  vi.stubGlobal('__SUN_COMMIT__', '');
  vi.stubGlobal('__SUN_BUILD__', '');
  const db = new SunDatabase(`about-empty-${crypto.randomUUID()}`);
  const store = new SunStore({ db });
  await store.refresh();
  render(
    <SunProvider store={store}>
      <SobreScreen onBack={() => {}} />
    </SunProvider>,
  );
  expect(screen.getByText('No disponible')).toBeInTheDocument();
  expect(screen.queryByText('Compilación')).not.toBeInTheDocument();
  cleanup();
  await db.delete();
});
