import 'fake-indexeddb/auto';
import { SunDatabase, guardiasBatchCommitKey, guardiasBatchReceiptKey } from '@sun/data';
import { expect, it } from 'vitest';
import {
  clearRegistroSubmission,
  loadRegistroSubmission,
  markRegistroForReview,
  registroSubmissionClaim,
  stageRegistroSubmission,
  type PendingRegistroSubmission,
} from '../src/guardias/registroRecovery';

it('reopens the complete pending draft, protects its key across tabs and allows the next batch', async () => {
  const first = SunDatabase.forAccount('registro-recovery-test');
  const second = SunDatabase.forAccount('registro-recovery-test');
  const restarted = SunDatabase.forAccount('registro-recovery-test');
  const otherAccount = SunDatabase.forAccount('registro-recovery-other');
  const draft: PendingRegistroSubmission = {
    idempotencyKey: 'first-operation',
    institutionId: 'ips',
    dates: ['2026-12-01', '2026-12-08'],
    anchorDate: '2026-12-08',
    blockMode: 'nocturna',
    start: '19:00',
    end: '07:00',
    startWith24: 'nocturna',
    amount: 550_000,
    bonificacion: 50_000,
    note: 'Borrador de prueba',
  };
  const next = { ...draft, idempotencyKey: 'second-operation' };

  try {
    expect(await stageRegistroSubmission(first, draft)).toEqual(draft);
    first.close();
    expect(await loadRegistroSubmission(second)).toEqual(draft);
    expect(await loadRegistroSubmission(otherAccount)).toBeUndefined();
    expect(await stageRegistroSubmission(second, next)).toEqual(draft);
    await clearRegistroSubmission(second, next.idempotencyKey);
    expect(await loadRegistroSubmission(second)).toEqual(draft);
    await clearRegistroSubmission(second, draft.idempotencyKey);
    expect(await loadRegistroSubmission(second)).toBeUndefined();
    expect(await stageRegistroSubmission(second, next)).toEqual(next);
    const reviewed = await markRegistroForReview(second, next, ['cal.lockedHint']);
    second.close();
    expect(await loadRegistroSubmission(restarted)).toEqual(reviewed);
    expect(await stageRegistroSubmission(restarted, draft)).toEqual(reviewed);

    for (const key of [
      guardiasBatchReceiptKey(next.idempotencyKey),
      guardiasBatchCommitKey(next.idempotencyKey),
    ]) {
      await restarted.meta.put({ key, value: 'synthetic-commit-marker' });
      await expect(
        markRegistroForReview(restarted, reviewed, ['cal.lockedHint']),
      ).rejects.toThrow();
      expect(await loadRegistroSubmission(restarted)).toEqual(reviewed);
      await restarted.meta.delete(key);
    }

    expect(await stageRegistroSubmission(restarted, draft, reviewed.idempotencyKey)).toEqual(draft);
    expect((await restarted.meta.get(registroSubmissionClaim(next).key))?.value).not.toBe(
      registroSubmissionClaim(next).value,
    );
  } finally {
    first.close();
    restarted.close();
    await Promise.all([second.delete(), otherAccount.delete()]);
  }
});
