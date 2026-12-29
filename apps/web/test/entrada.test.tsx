// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SunProvider } from '../src/data/SunContext';
import {
  angleToHour,
  daylight,
  fitDial,
  hourToAngle,
  pointAngle,
  shortTurn,
} from '../src/entrada/sky';
import { CuentaEntrarScreen } from '../src/screens/CuentaScreens';

afterEach(cleanup);

describe('o dial do sol', () => {
  it('nenhuma hora inteira deixa o céu no meio do caminho', () => {
    for (let hour = 0; hour < 24; hour++) {
      expect([0, 1]).toContain(daylight(hourToAngle(hour)));
    }
    expect(daylight(hourToAngle(7))).toBe(1);
    expect(daylight(hourToAngle(19))).toBe(0);
  });

  it('gira pelo caminho curto e entende voltas inteiras', () => {
    expect(shortTurn(350, 10)).toBe(20);
    expect(shortTurn(10, 350)).toBe(-20);
    expect(shortTurn(730, 0)).toBe(-10);
    expect(angleToHour(-15)).toBe(23);
    expect(angleToHour(360 + 105)).toBe(7);
    expect(pointAngle(1, 0)).toBe(90);
    expect(pointAngle(-1, 0)).toBe(270);
  });
});

describe('o tamanho do sol', () => {
  it('cabe no que cada página deixa livre e para de encolher no mínimo', () => {
    // Galaxy S21: 780 px with the phone's bars taken out.
    const s21 = fitDial({ width: 360, firstPage: 330, otherPages: 135 });
    expect(s21.dial).toBe(273);
    expect(s21.dial * s21.small).toBeLessThanOrEqual(135);
    expect(fitDial({ width: 412, firstPage: 600, otherPages: 400 }).small).toBe(0.62);
    expect(fitDial({ width: 320, firstPage: 20, otherPages: -80 })).toEqual({
      dial: 132,
      small: 0,
    });
  });
});

describe('os dois cards da conta', () => {
  const open = () =>
    render(
      <SunProvider remote={null}>
        <CuentaEntrarScreen onBack={vi.fn()} onForgot={vi.fn()} onConfirmationRequired={vi.fn()} />
      </SunProvider>,
    );
  const drag = (element: Element, from: number, to: number) => {
    const at = (clientX: number) => ({ clientX, clientY: 300, pointerId: 1, isPrimary: true });
    fireEvent.pointerDown(element, { ...at(from), button: 0 });
    fireEvent.pointerMove(element, at((from + to) / 2));
    fireEvent.pointerMove(element, at(to));
    fireEvent.pointerUp(element, at(to));
  };

  it('trocam pela aba e o correo digitado continua', () => {
    const { container } = open();
    fireEvent.change(container.querySelector('input[type=email]')!, {
      target: { value: 'ana@ejemplo.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cuenta nueva' }));
    expect(screen.getByRole('heading', { name: 'Creá tu cuenta' })).toBeInTheDocument();
    expect(container.querySelector('input[type=email]')).toHaveValue('ana@ejemplo.com');
    expect(container.querySelectorAll('input[type=email]')).toHaveLength(1);
  });

  it('trocam com o dedo, mas não quando o gesto começa em um campo', () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 360 });
    try {
      const { container } = open();
      drag(container.querySelector('input[type=email]')!, 300, 60);
      expect(screen.getByRole('heading', { name: 'Hola de nuevo' })).toBeInTheDocument();
      drag(screen.getByRole('heading', { name: 'Hola de nuevo' }), 300, 60);
      expect(screen.getByRole('heading', { name: 'Creá tu cuenta' })).toBeInTheDocument();
    } finally {
      delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    }
  });
});
