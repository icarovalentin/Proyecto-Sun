import type { Institution } from '@sun/core';
import type { Translator } from '@sun/i18n';

/** Payment day and lowest hourly rate: "Paga el día 10 · desde ₲ 75.000/h". */
export function institutionMeta(t: Translator, inst: Institution): string {
  const values = [
    ...Object.values(inst.rates.diurna),
    ...Object.values(inst.rates.nocturna),
  ].filter((v): v is number => typeof v === 'number' && v > 0);
  return values.length > 0
    ? t.t('perfil.instMeta', { day: inst.diaPago, rate: t.money(Math.min(...values)) })
    : t.t('perfil.instMetaNoRate', { day: inst.diaPago });
}
