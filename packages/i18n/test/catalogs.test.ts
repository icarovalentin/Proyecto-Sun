import { describe, expect, it } from 'vitest';
import { APP_TITLES, createTranslator, en, esPY, ptBR } from '../src';

describe('catalogs', () => {
  it('every catalog has exactly the es-PY keys', () => {
    const keys = Object.keys(esPY).sort();
    expect(Object.keys(ptBR).sort()).toEqual(keys);
    expect(Object.keys(en).sort()).toEqual(keys);
  });
  it('no empty messages', () => {
    for (const c of [esPY, ptBR, en])
      for (const v of Object.values(c)) expect(v.trim()).not.toBe('');
  });
  it('store titles per language (D8)', () => {
    expect(APP_TITLES).toEqual({
      es: 'Sun - Gestor de guardias',
      pt: 'Sun - Gestão de Plantões',
      en: 'Sun - Shift Manager',
    });
    expect(esPY['app.name']).toBe('Sun');
  });
});

describe('translator', () => {
  const t = createTranslator('PY');
  it('uses es-PY with voseo and guaraníes', () => {
    expect(t.locale).toBe('es-PY');
    expect(t.t('conflict.overlap.action')).toBe('Guardar igual');
    expect(t.t('batch.atrasado', { days: 3 })).toBe('Atrasado 3 días');
    expect(t.money(2_040_000)).toBe('₲ 2.040.000');
  });
  it('resolves suffixed validation keys from the core', () => {
    expect(t.t('error.institution.rateInvalid.nocturna.finde')).toBe(
      esPY['error.institution.rateInvalid'],
    );
  });
  it('unknown keys fall back to the key itself', () => {
    expect(t.t('nope.nothing')).toBe('nope.nothing');
  });
  it('formats dates without time-zone drift', () => {
    expect(t.date('2026-12-08', { day: 'numeric', month: 'numeric', year: 'numeric' })).toBe(
      '8/12/2026',
    );
  });
});
