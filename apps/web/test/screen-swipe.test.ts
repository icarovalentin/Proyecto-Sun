import { describe, expect, it } from 'vitest';
import {
  beginScreenSwipe,
  endScreenSwipe,
  moveScreenSwipe,
  screenNeighbor,
  screenSwipeCommit,
  screenSwipeIntent,
  translateXFromMatrix,
} from '../src/navigation/screenSwipe';

describe('screen navigation gesture model', () => {
  it('reads a computed translation without relying on DOMMatrix', () => {
    expect(translateXFromMatrix('matrix(1, 0, 0, 1, -63.5, 0)')).toBe(-63.5);
    expect(translateXFromMatrix('matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 19, 0, 0, 1)')).toBe(
      19,
    );
    expect(translateXFromMatrix('none')).toBe(0);
  });
  it('follows all five adjacent mobile tabs without wrapping', () => {
    expect(screenNeighbor('resumen', -1)).toBeNull();
    expect(screenNeighbor('resumen', 1)).toBe('finanzas');
    expect(screenNeighbor('finanzas', -1)).toBe('resumen');
    expect(screenNeighbor('finanzas', 1)).toBe('calendario');
    expect(screenNeighbor('calendario', -1)).toBe('finanzas');
    expect(screenNeighbor('calendario', 1)).toBe('equipos');
    expect(screenNeighbor('equipos', -1)).toBe('calendario');
    expect(screenNeighbor('equipos', 1)).toBe('perfil');
    expect(screenNeighbor('perfil', -1)).toBe('equipos');
    expect(screenNeighbor('perfil', 1)).toBeNull();
    expect(screenNeighbor('registro', 1)).toBeNull();
  });
  it('recognizes horizontal intent and yields to vertical movement', () => {
    const start = { x: 120, y: 120 };
    expect(screenSwipeIntent(start, { x: 130, y: 121 })).toBe('pending');
    expect(screenSwipeIntent(start, { x: 150, y: 130 })).toBe('horizontal');
    expect(screenSwipeIntent(start, { x: 125, y: 140 })).toBe('vertical');
  });
  it('requires distance or a sufficiently fast deliberate flick', () => {
    expect(screenSwipeCommit(-80, 400, 320)).toBe(1);
    expect(screenSwipeCommit(80, 400, 320)).toBe(-1);
    expect(screenSwipeCommit(-25, 40, 320)).toBe(1);
    expect(screenSwipeCommit(23, 20, 320)).toBe(0);
    expect(screenSwipeCommit(40, 200, 320)).toBe(0);
    expect(screenSwipeCommit(80, 100, 0)).toBe(0);
  });
});

describe('screen swipe session', () => {
  it('respects system edge and locks vertical intent for the whole gesture', () => {
    expect(beginScreenSwipe({ x: 23, y: 10 }, 0, 320)).toBeNull();
    expect(beginScreenSwipe({ x: 297, y: 10 }, 0, 320)).toBeNull();
    const start = beginScreenSwipe({ x: 100, y: 100 }, 0, 320)!;
    const vertical = moveScreenSwipe(start, { x: 104, y: 125 });
    const later = moveScreenSwipe(vertical, { x: 205, y: 130 });
    expect(later.intent).toBe('vertical');
    expect(endScreenSwipe(later, 100, 320)).toBe(0);
  });
  it('does not commit a tap or an unrecognized gesture', () => {
    const start = beginScreenSwipe({ x: 100, y: 100 }, 0, 320)!;
    expect(endScreenSwipe(start, 40, 320)).toBe(0);
    const drag = moveScreenSwipe(start, { x: 15, y: 105 });
    expect(endScreenSwipe(drag, 300, 320)).toBe(1);
  });

  it('does not turn a tap during an interrupted animation into a swipe', () => {
    const start = beginScreenSwipe({ x: 100, y: 100 }, 0, 320)!;
    expect(endScreenSwipe(start, 40, 320, -120)).toBe(0);
    const drag = moveScreenSwipe(start, { x: 78, y: 100 });
    expect(endScreenSwipe(drag, 100, 320, -120)).toBe(1);
  });
});
