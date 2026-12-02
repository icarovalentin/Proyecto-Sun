import { describe, expect, it } from 'vitest';
import { fromRow, toRow } from '../src';

describe('Supabase row mapping', () => {
  it('camelCase ↔ snake_case, start/end columns renamed', () => {
    const row = toRow({ institutionId: 'i', start: '07:00', end: '19:00', amountIsManual: false });
    expect(row).toEqual({
      institution_id: 'i',
      start_time: '07:00',
      end_time: '19:00',
      amount_is_manual: false,
    });
  });
  it('normalizes server timestamps and drops server-only columns', () => {
    const rec = fromRow<Record<string, unknown>>({
      id: 'x',
      user_id: 'u',
      start_time: '19:00',
      hours: '12.00',
      updated_at: '2026-12-02T12:00:00+00:00',
      deleted_at: null,
      server_updated_at: '2026-12-02T12:00:01.123456+00:00',
    });
    expect(rec).toEqual({
      id: 'x',
      start: '19:00',
      hours: 12,
      updatedAt: '2026-12-02T12:00:00.000Z',
      deletedAt: null,
    });
  });
});
