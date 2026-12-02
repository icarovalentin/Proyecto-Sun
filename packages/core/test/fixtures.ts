import {
  DEFAULT_TIMES,
  holidayLookup,
  type Clock,
  type IdSource,
  type Institution,
  type RatingContext,
} from '../src';

/** IPS Ingavi, the real configuration from the spec: diurna 50/58/80 mil, nocturna 60/68/90 mil. */
export const IPS: Institution = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'IPS Ingavi',
  color: '#0D9488',
  rates: {
    diurna: { semana: 50_000, finde: 58_000, feriado: 80_000 },
    nocturna: { semana: 60_000, finde: 68_000, feriado: 90_000 },
  },
  times: DEFAULT_TIMES,
  diaPago: 5,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  deletedAt: null,
};

export const PY: RatingContext = { holidays: holidayLookup('PY') };

export function fixedClock(
  start = '2026-12-02T12:00:00.000Z',
): Clock & { advance(ms: number): void } {
  let t = Date.parse(start);
  return {
    now: () => new Date(t).toISOString(),
    advance(ms) {
      t += ms;
    },
  };
}

export function seqIds(): IdSource {
  let n = 0;
  return {
    newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  };
}
