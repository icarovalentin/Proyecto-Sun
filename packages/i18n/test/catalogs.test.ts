import { describe, expect, it } from 'vitest';
import { APP_TITLES, createTranslator, en, esPY, ptBR } from '../src';

it('formats all shift type counts for zero, one and two in each language', () => {
  for (const locale of ['es-PY', 'pt-BR', 'en'] as const) {
    const translator = createTranslator('PY', locale);
    for (const key of [
      'fin.tipoCountRegular',
      'fin.tipoCountEsporadica',
      'fin.tipoCountCobertura',
    ] as const) {
      for (const count of [0, 1, 2]) {
        expect(translator.t(key, { count })).toContain(String(count));
        expect(translator.t(key, { count })).not.toMatch(/[{}#]/);
      }
    }
    expect(translator.t('fin.tipoCountRegular', { count: 1 })).not.toBe(
      translator.t('fin.tipoCountRegular', { count: 2 }),
    );
  }
});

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
  it('es-PY keeps voseo and has no formal or PT-BR residue', () => {
    const forbidden = /\b(?:Você|Não|Nenhum|Seleccione|Ingrese|Elija|Haga|Presione)\b/;
    for (const [key, value] of Object.entries(esPY)) {
      expect(value, key).not.toMatch(forbidden);
    }
  });
  it('trash.deletedHeading promises no retention window', () => {
    expect(esPY['trash.deletedHeading']).toBe('ELIMINADAS');
    expect(en['trash.deletedHeading']).toBe('DELETED');
    expect(ptBR['trash.deletedHeading']).toBe('EXCLUÍDOS');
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
    expect(t.money(2_040_000)).toBe('₲\u00a02.040.000');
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

describe('plurals', () => {
  const t = createTranslator('PY');
  it('uses singular for one and plural otherwise (es-PY)', () => {
    expect(t.t('cal.summaryCounts', { count: 1, hours: 12 })).toBe('1 guardia · 12 h ·');
    expect(t.t('cal.summaryCounts', { count: 15, hours: 180 })).toBe('15 guardias · 180 h ·');
    expect(t.t('cal.summaryCounts', { count: 0, hours: 0 })).toBe('0 guardias · 0 h ·');
    expect(t.t('sync.pending', { count: 1 })).toBe('1 cambio guardado sin conexión');
    expect(t.t('sync.pending', { count: 33 })).toBe('33 cambios guardados sin conexión');
    expect(t.t('lote.diurnasCount', { count: 1, amount: '₲ 900.000' })).toBe(
      '1 diurna · ₲ 900.000',
    );
    expect(t.t('lote.nocturnasCount', { count: 2, amount: 'x' })).toBe('2 nocturnas · x');
    expect(t.t('lote.dueInDays', { date: '10 dic', days: 1 })).toBe(
      'vence el 10 dic (falta 1 día)',
    );
    expect(t.t('batch.atrasado', { days: 1 })).toBe('Atrasado 1 día');
  });
  it('pt-BR and en follow their own plural rules', () => {
    expect(createTranslator('PY', 'pt-BR').t('fin.batchMeta', { count: 1, when: 'x' })).toBe(
      '1 plantão · x',
    );
    expect(createTranslator('PY', 'en').t('fin.batchMeta', { count: 2, when: 'x' })).toBe(
      '2 shifts · x',
    );
  });
  it('en Lote counts read "1 day shift" and "2 night shifts", not "2 night"', () => {
    const en = createTranslator('PY', 'en');
    expect(en.t('lote.diurnasCount', { count: 1, amount: 'x' })).toBe('1 day shift · x');
    expect(en.t('lote.diurnasCount', { count: 2, amount: 'x' })).toBe('2 day shifts · x');
    expect(en.t('lote.nocturnasCount', { count: 1, amount: 'x' })).toBe('1 night shift · x');
    expect(en.t('lote.nocturnasCount', { count: 2, amount: 'x' })).toBe('2 night shifts · x');
  });
});

it('no text sends the user to the "+" button, which the calendar no longer has', () => {
  for (const catalog of [esPY, ptBR, en]) {
    for (const [key, text] of Object.entries(catalog)) {
      expect(`${key}: ${text}`).not.toMatch(/\b(Tocá|Toque em|Tap) \+/);
    }
  }
});
