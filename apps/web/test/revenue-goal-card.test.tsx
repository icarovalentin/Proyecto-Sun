// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '@sun/i18n';
import { RevenueGoalCard } from '../src/resumen/RevenueGoalCard';

const t = createTranslator('PY');
afterEach(cleanup);

describe('RevenueGoalCard', () => {
  it('renders an unconfigured goal with a set action', () => {
    const html = renderToStaticMarkup(
      <RevenueGoalCard
        t={t}
        avgPerMonth={0}
        snapshot={{
          period: '2026-12',
          generated: 0,
          goal: null,
          percent: 0,
          barPercent: 0,
          status: 'empty',
        }}
        onSave={() => {}}
        onRemove={() => {}}
      />,
    );

    expect(html).toContain('META DEL MES');
    expect(html).toContain('Definir meta');
    expect(html).toContain('Definí cuánto querés generar este mes');
  });

  it('renders the month progress with an accessible capped bar and remaining amount', () => {
    const html = renderToStaticMarkup(
      <RevenueGoalCard
        t={t}
        avgPerMonth={1_000_000}
        snapshot={{
          period: '2026-12',
          generated: 6_400_000,
          goal: 10_000_000,
          percent: 64,
          barPercent: 64,
          status: 'progress',
        }}
        onSave={() => {}}
        onRemove={() => {}}
      />,
    );

    expect(html).toContain('META DE DICIEMBRE');
    expect(html).toContain('₲\u00a06.400.000');
    expect(html).toContain('/ ₲\u00a010.000.000');
    expect(html).toContain('aria-valuenow="64"');
    expect(html).toContain('Te faltan ₲\u00a03.600.000');
    expect(html).toContain('transform:scaleX(0.64)');
  });

  it('announces an invalid amount and keeps the editor open to retry a failed save', async () => {
    const onSave = vi.fn().mockRejectedValueOnce(new Error('storage unavailable'));
    const onRemove = vi.fn();
    render(
      <RevenueGoalCard
        t={t}
        avgPerMonth={0}
        snapshot={{
          period: '2026-12',
          generated: 0,
          goal: null,
          percent: 0,
          barPercent: 0,
          status: 'empty',
        }}
        onSave={onSave}
        onRemove={onRemove}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Definir meta' }));
    const save = screen.getByRole('button', { name: 'Guardar meta' });
    fireEvent.click(save);
    expect(screen.getByRole('alert')).toHaveTextContent('Ingresá un monto mayor a cero.');
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole('textbox', { name: 'Meta mensual' }), {
      target: { value: '10.000.000' },
    });
    fireEvent.click(save);
    expect(await screen.findByRole('alert')).toHaveTextContent('Volvé a intentar.');
    expect(onSave).toHaveBeenCalledWith(10_000_000);
    expect(screen.getByRole('textbox')).toHaveValue('10.000.000');
    expect(onRemove).not.toHaveBeenCalled();

    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it('opens the editor above the screen, like the add guardia sheet, and saves a suggestion', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      // The Resumen screen sits in a moving panel that the bottom bar paints over.
      <div data-testid="screen-panel" style={{ transform: 'translateX(0px)' }}>
        <RevenueGoalCard
          t={t}
          avgPerMonth={3_300_000}
          snapshot={{
            period: '2026-12',
            generated: 0,
            goal: null,
            percent: 0,
            barPercent: 0,
            status: 'empty',
          }}
          onSave={onSave}
          onRemove={() => {}}
        />
      </div>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Definir meta' }));
    const dialog = screen.getByRole('dialog', { name: 'Meta mensual' });
    expect(screen.getByTestId('screen-panel')).not.toContainElement(dialog);
    expect(dialog.parentElement).toBe(document.body);
    expect(within(dialog).getByRole('button', { name: 'Expandir panel' })).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /3,5\sM/ }));
    expect(within(dialog).getByRole('textbox', { name: 'Meta mensual' })).toHaveValue('3.500.000');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar meta' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(onSave).toHaveBeenCalledWith(3_500_000);
  });

  it('keeps an unsaved edit when the sheet is dragged or tapped closed, like a Registro draft', () => {
    const onSave = vi.fn();
    render(
      <RevenueGoalCard
        t={t}
        avgPerMonth={0}
        snapshot={{
          period: '2026-12',
          generated: 0,
          goal: 2_000_000,
          percent: 0,
          barPercent: 0,
          status: 'progress',
        }}
        onSave={onSave}
        onRemove={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    const field = () => screen.getByRole('textbox', { name: 'Meta mensual' });
    expect(field()).toHaveValue('2.000.000');
    fireEvent.change(field(), { target: { value: '7.000.000' } });
    // The drag row's close does what a drag down does.
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(field()).toHaveValue('7.000.000');
  });

  it('drops the unsaved edit when the saved goal changed since, e.g. on another device', () => {
    const snapshot = {
      period: '2026-12',
      generated: 0,
      goal: 2_000_000,
      percent: 0,
      barPercent: 0,
      status: 'progress' as const,
    };
    const { rerender } = render(
      <RevenueGoalCard
        t={t}
        avgPerMonth={0}
        snapshot={snapshot}
        onSave={() => {}}
        onRemove={() => {}}
      />,
    );
    const field = () => screen.getByRole('textbox', { name: 'Meta mensual' });
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    fireEvent.change(field(), { target: { value: '7.000.000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));

    rerender(
      <RevenueGoalCard
        t={t}
        avgPerMonth={0}
        snapshot={{ ...snapshot, goal: 4_000_000 }}
        onSave={() => {}}
        onRemove={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(field()).toHaveValue('4.000.000');
  });

  it.each([
    ['a meta muda em outro aparelho', { goal: 4_000_000 }, '4.000.000'],
    ['o mês troca', { period: '2027-01', goal: null, status: 'empty' as const }, ''],
  ])(
    'with the sheet open, the old value gives way when %s, and Guardar never writes it back',
    async (_case, change, shown) => {
      const onSave = vi.fn();
      const snapshot = {
        period: '2026-12',
        generated: 0,
        goal: 2_000_000 as number | null,
        percent: 0,
        barPercent: 0,
        status: 'progress' as 'progress' | 'empty',
      };
      const { rerender } = render(
        <RevenueGoalCard
          t={t}
          avgPerMonth={0}
          snapshot={snapshot}
          onSave={onSave}
          onRemove={() => {}}
        />,
      );
      const field = () => screen.getByRole('textbox', { name: 'Meta mensual' });
      fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
      expect(field()).toHaveValue('2.000.000');

      rerender(
        <RevenueGoalCard
          t={t}
          avgPerMonth={0}
          snapshot={{ ...snapshot, ...change }}
          onSave={onSave}
          onRemove={() => {}}
        />,
      );
      expect(field()).toHaveValue(shown);
      fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(onSave).not.toHaveBeenCalled();

      // Reopening shows the goal saved since, not the 2.000.000 the sheet opened with.
      fireEvent.click(screen.getByRole('button', { name: /^(Editar|Definir meta)$/ }));
      expect(field()).toHaveValue(shown);
    },
  );

  it('does not show an unsaved 9.999.000 from another month over a saved 7.000.000', () => {
    const november = {
      period: '2026-11',
      generated: 0,
      goal: 5_000_000,
      percent: 0,
      barPercent: 0,
      status: 'progress' as const,
    };
    const { rerender } = render(
      <RevenueGoalCard
        t={t}
        avgPerMonth={0}
        snapshot={november}
        onSave={() => {}}
        onRemove={() => {}}
      />,
    );
    const field = () => screen.getByRole('textbox', { name: 'Meta mensual' });
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    fireEvent.change(field(), { target: { value: '9.999.000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));

    rerender(
      <RevenueGoalCard
        t={t}
        avgPerMonth={0}
        snapshot={{ ...november, period: '2026-12', goal: 7_000_000 }}
        onSave={() => {}}
        onRemove={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(field()).toHaveValue('7.000.000');
  });

  it('renders the reached state with the real percentage and exceeded amount', () => {
    const html = renderToStaticMarkup(
      <RevenueGoalCard
        t={t}
        avgPerMonth={0}
        snapshot={{
          period: '2026-12',
          generated: 11_200_000,
          goal: 10_000_000,
          percent: 112,
          barPercent: 100,
          status: 'reached',
        }}
        onSave={() => {}}
        onRemove={() => {}}
      />,
    );

    expect(html).toContain('112%');
    expect(html).toContain('Meta superada por ₲\u00a01.200.000');
    expect(html).toContain('aria-valuenow="100"');
    expect(html).toContain('transform:scaleX(1)');
    expect(html).toContain('aria-valuetext="112%"');
  });
});
