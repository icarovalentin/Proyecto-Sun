// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useManagedOverlayFocus } from '../src/components/Overlays';

function Dialog() {
  const { overlayRef, onKeyDown } = useManagedOverlayFocus<HTMLDivElement>(true, 'last-control');
  return (
    <div ref={overlayRef} role="dialog" tabIndex={-1} onKeyDown={onKeyDown}>
      <button>Primeiro</button>
      <button>Último</button>
    </div>
  );
}

it('opens and closes a managed dialog without Array.at', () => {
  const rects = HTMLElement.prototype.getClientRects;
  HTMLElement.prototype.getClientRects = () => [{}] as unknown as DOMRectList;
  const from = Array.from;
  const spy = vi.spyOn(Array, 'from').mockImplementation(((value: unknown, ...args: unknown[]) => {
    const result = Reflect.apply(from, Array, [value, ...args]);
    if (value instanceof NodeList) {
      const filter = result.filter;
      result.filter = (...filterArgs: unknown[]) => {
        const filtered = Reflect.apply(filter, result, filterArgs);
        Object.defineProperty(filtered, 'at', { value: undefined });
        return filtered;
      };
    }
    return result;
  }) as typeof Array.from);
  try {
    const view = render(<Dialog />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Último' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Primeiro' }));
    view.unmount();
  } finally {
    spy.mockRestore();
    HTMLElement.prototype.getClientRects = rects;
    cleanup();
  }
});
