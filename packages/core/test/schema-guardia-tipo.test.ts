import { describe, it, expect } from 'vitest';
import { validateGuardia } from '../src/schema';
import type { GuardiaTipo } from '../src/types';

const BASE = {
  institutionId: 'inst-1',
  date: '2026-12-08',
  start: '07:00',
  end: '19:00',
  amount: 600000,
};

describe('validateGuardia: tipo / coberturaDe / institucionOriginalId', () => {
  it('sem campos esporádicos continua válido (retrocompatível)', () => {
    expect(validateGuardia(BASE)).toEqual([]);
  });

  it('tipo inválido é rejeitado', () => {
    expect(validateGuardia({ ...BASE, tipo: 'inventado' as GuardiaTipo })).toContain(
      'error.guardia.tipoInvalid',
    );
  });

  it('tipo regular/esporadica/cobertura válidos não geram erro de tipo', () => {
    for (const tipo of ['regular', 'esporadica'] as const) {
      expect(validateGuardia({ ...BASE, tipo })).not.toContain('error.guardia.tipoInvalid');
    }
    expect(
      validateGuardia({ ...BASE, tipo: 'cobertura', coberturaDe: 'Dr. Javier' }),
    ).not.toContain('error.guardia.tipoInvalid');
  });

  it('cobertura sem coberturaDe exige o nome uma única vez', () => {
    const errors = validateGuardia({ ...BASE, tipo: 'cobertura' });
    expect(errors.filter((e) => e === 'error.guardia.coberturaDeRequired')).toHaveLength(1);
  });

  it('coberturaDe só com espaços exige o nome uma única vez', () => {
    const errors = validateGuardia({ ...BASE, tipo: 'cobertura', coberturaDe: '   ' });
    expect(errors.filter((e) => e === 'error.guardia.coberturaDeRequired')).toHaveLength(1);
  });

  it('coberturaDe vazio com tipo regular também é rejeitado uma vez', () => {
    const errors = validateGuardia({ ...BASE, coberturaDe: '' });
    expect(errors.filter((e) => e === 'error.guardia.coberturaDeRequired')).toHaveLength(1);
  });

  it('coberturaDe acima de 120 caracteres é rejeitado', () => {
    expect(validateGuardia({ ...BASE, coberturaDe: 'x'.repeat(121) })).toContain(
      'error.guardia.coberturaDeTooLong',
    );
  });

  it('coberturaDe com 120 caracteres é aceito', () => {
    expect(validateGuardia({ ...BASE, coberturaDe: 'x'.repeat(120) })).toEqual([]);
  });

  it('institucionOriginalId vazio é rejeitado', () => {
    expect(validateGuardia({ ...BASE, institucionOriginalId: '' })).toContain(
      'error.guardia.institucionOriginalInvalid',
    );
  });

  it('cobertura completa com instituição original é válida', () => {
    expect(
      validateGuardia({
        ...BASE,
        tipo: 'cobertura',
        coberturaDe: 'Dr. Javier',
        institucionOriginalId: 'inst-2',
      }),
    ).toEqual([]);
  });
});
