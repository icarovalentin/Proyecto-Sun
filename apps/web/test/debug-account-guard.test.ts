import { describe, expect, it } from 'vitest';
import { createDebugAccountGuard } from '../src/data/debugAccountGuard';

describe('debug account guard policy', () => {
  it('fails closed when dedicated debug mode has no fictional identity allowlist', () => {
    const guard = createDebugAccountGuard({ enabled: true });
    expect(guard.isAllowed({ id: 'unknown', email: 'unknown@example.invalid' })).toBe(false);
    expect(guard.isAllowedEmail('unknown@example.invalid')).toBe(false);
  });

  it('requires the configured id and email to be the same fictional identity', () => {
    const guard = createDebugAccountGuard({
      enabled: true,
      allowedUserIds: ['fictional-a'],
      allowedEmails: ['a@example.invalid'],
    });
    expect(guard.isAllowed({ id: 'fictional-a', email: 'a@example.invalid' })).toBe(true);
    expect(guard.isAllowed({ id: 'fictional-a', email: 'b@example.invalid' })).toBe(false);
    expect(guard.isAllowed({ id: 'fictional-b', email: 'a@example.invalid' })).toBe(false);
  });

  it('does not activate in the normal production policy', () => {
    const guard = createDebugAccountGuard({ enabled: false });
    expect(guard.isAllowed({ id: 'any-id', email: 'any@example.invalid' })).toBe(true);
    expect(guard.isAllowedEmail('any@example.invalid')).toBe(true);
  });

  it('allows additional test emails without a pinned id and keeps the primary pair exact', () => {
    const guard = createDebugAccountGuard({
      enabled: true,
      allowedUserIds: ['fictional-a'],
      allowedEmails: ['a@example.invalid'],
      allowedExtraEmails: ['b@example.invalid'],
    });
    expect(guard.isAllowed({ id: 'fictional-a', email: 'a@example.invalid' })).toBe(true);
    expect(guard.isAllowed({ id: 'created-in-app', email: 'b@example.invalid' })).toBe(true);
    expect(guard.isAllowed({ id: 'created-in-app', email: ' B@Example.invalid ' })).toBe(true);
    expect(guard.isAllowedEmail('b@example.invalid')).toBe(true);
    expect(guard.isAllowedEmail(' B@example.invalid ')).toBe(true);
    expect(guard.isAllowed({ id: 'other', email: 'a@example.invalid' })).toBe(false);
    expect(guard.isAllowed({ id: '', email: 'b@example.invalid' })).toBe(false);
    expect(guard.isAllowed({ id: '  ', email: 'b@example.invalid' })).toBe(false);
    expect(guard.isAllowed({ id: 'other', email: 'c@example.invalid' })).toBe(false);
    expect(guard.isAllowedEmail('c@example.invalid')).toBe(false);
    expect(guard.isAllowed(null)).toBe(false);
  });
});

it.each([
  [[], ['a@example.invalid']],
  [['a'], []],
  [['a'], ['invalid']],
  [
    ['a', 'b'],
    ['a@example.invalid', 'b@example.invalid'],
  ],
  [['a'], ['a@example.invalid', '']],
])('rejects incomplete or ambiguous debug settings %j %j', (allowedUserIds, allowedEmails) => {
  const guard = createDebugAccountGuard({ enabled: true, allowedUserIds, allowedEmails });
  expect(guard.isAllowedEmail('a@example.invalid')).toBe(false);
  expect(guard.isAllowed({ id: 'a', email: 'a@example.invalid' })).toBe(false);
  expect(guard.isAllowed(null)).toBe(false);
});

it.each([
  [['']],
  [['invalid']],
  [['a@example.invalid']],
  [['b@example.invalid', 'b@example.invalid']],
])('rejects invalid additional debug emails %j', (allowedExtraEmails) => {
  const guard = createDebugAccountGuard({
    enabled: true,
    allowedUserIds: ['a'],
    allowedEmails: ['a@example.invalid'],
    allowedExtraEmails,
  });
  expect(guard.isAllowedEmail('a@example.invalid')).toBe(false);
  expect(guard.isAllowedEmail('b@example.invalid')).toBe(false);
  expect(guard.isAllowed({ id: 'a', email: 'a@example.invalid' })).toBe(false);
  expect(guard.isAllowed({ id: 'created-in-app', email: 'b@example.invalid' })).toBe(false);
});
