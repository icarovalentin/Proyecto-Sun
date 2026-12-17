import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createTranslator } from '@sun/i18n';
import { RevenueGoalCard } from '../src/resumen/RevenueGoalCard';

const t = createTranslator('PY');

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
    expect(html).toContain('₲ 6.400.000');
    expect(html).toContain('/ ₲ 10.000.000');
    expect(html).toContain('aria-valuenow="64"');
    expect(html).toContain('Te faltan ₲ 3.600.000');
    expect(html).toContain('width:64%');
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
    expect(html).toContain('Meta superada por ₲ 1.200.000');
    expect(html).toContain('aria-valuenow="100"');
    expect(html).toContain('width:100%');
  });
});
