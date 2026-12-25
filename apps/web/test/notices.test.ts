import { describe, expect, it } from 'vitest';
import { createTranslator } from '@sun/i18n';
import { noticeTarget, noticeText, parseMyNotices, type MyNotice } from '../src/equipos/Notices';

const notice = (kind: MyNotice['kind'], data: MyNotice['data']): MyNotice => ({
  id: 'n1',
  teamId: 't1',
  kind,
  data,
  createdAt: '2026-12-25T19:00:00Z',
  read: false,
});

describe('notices of my teams', () => {
  it('opens the day of the guardia, or the requests that wait for an answer', () => {
    // 01:00 UTC is still the 27th in Asunción.
    expect(noticeTarget(notice('shift_assigned', { startsAt: '2026-12-28T01:00:00Z' }))).toEqual({
      teamId: 't1',
      date: '2026-12-27',
      requests: false,
    });
    expect(noticeTarget(notice('application_new', { date: '2026-12-30' }))).toEqual({
      teamId: 't1',
      date: '2026-12-30',
      requests: true,
    });
  });

  it('names who did it, and copes with somebody without a name', () => {
    const t = createTranslator('PY');
    expect(noticeText(t, notice('swap_requested', { from: 'Beto' })).title).toBe(
      'Beto te propone un cambio',
    );
    expect(noticeText(t, notice('swap_requested', { from: null })).title).toBe(
      'Alguien del equipo te propone un cambio',
    );
  });

  it('ignores an answer or a stored copy with another shape', () => {
    expect(parseMyNotices(null)).toBeNull();
    expect(parseMyNotices({ notices: [] })).toBeNull();
    expect(parseMyNotices({ teams: [], unread: 0, notices: [{ id: 'x' }] })?.notices).toEqual([]);
  });
});
