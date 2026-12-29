import type { Amount, GuardiaTipo, HHMM, HolidayOverride, IsoDate, Jornada } from '@sun/core';
import {
  ACCOUNT_DELETION_KEY,
  guardiasBatchCommitKey,
  guardiasBatchReceiptKey,
  type SunDatabase,
} from '@sun/data';
import type { BlockMode } from './registroModel';

const pendingKey = 'registro:pending-batch:v1';

export interface PendingRegistroSubmission {
  idempotencyKey: string;
  institutionId: string;
  dates: IsoDate[];
  anchorDate: IsoDate;
  blockMode: BlockMode;
  start: HHMM;
  end: HHMM;
  startWith24: Jornada;
  bonificacion: Amount;
  holidayOverride?: HolidayOverride | null;
  amount?: Amount;
  tipo?: GuardiaTipo | null;
  coberturaDe?: string | null;
  institucionOriginalId?: string | null;
  note: string;
  expectedPricing?: readonly string[];
  /** Both warnings about a guardia at another institution at that time were accepted. */
  acceptClash?: boolean;
  reviewErrors?: readonly string[];
}

export async function loadRegistroSubmission(
  db: SunDatabase,
): Promise<PendingRegistroSubmission | undefined> {
  const row = await db.meta.get(pendingKey);
  return row ? (JSON.parse(row.value) as PendingRegistroSubmission) : undefined;
}

export function registroSubmissionClaim(submission: PendingRegistroSubmission) {
  return { key: pendingKey, value: JSON.stringify(submission) };
}

export function stageRegistroSubmission(
  db: SunDatabase,
  submission: PendingRegistroSubmission,
  revisingKey?: string,
) {
  return db.transaction('rw', db.meta, async () => {
    if (db.accountId && (await db.meta.get(ACCOUNT_DELETION_KEY))) {
      throw new Error('account_deleted');
    }
    const existing = await loadRegistroSubmission(db);
    if (existing && (!existing.reviewErrors || existing.idempotencyKey !== revisingKey)) {
      return existing;
    }
    await db.meta.put(registroSubmissionClaim(submission));
    return submission;
  });
}

export function markRegistroForReview(
  db: SunDatabase,
  submission: PendingRegistroSubmission,
  reviewErrors: readonly string[],
) {
  return db.transaction('rw', db.meta, async () => {
    const claim = registroSubmissionClaim(submission);
    if (
      (await db.meta.get(pendingKey))?.value !== claim.value ||
      (
        await db.meta.bulkGet([
          guardiasBatchReceiptKey(submission.idempotencyKey),
          guardiasBatchCommitKey(submission.idempotencyKey),
        ])
      ).some(Boolean)
    ) {
      throw new Error('Registro submission changed before review');
    }
    const reviewed = { ...submission, reviewErrors };
    await db.meta.put(registroSubmissionClaim(reviewed));
    return reviewed;
  });
}

export function clearRegistroSubmission(db: SunDatabase, idempotencyKey: string) {
  return db.transaction('rw', db.meta, async () => {
    if ((await loadRegistroSubmission(db))?.idempotencyKey === idempotencyKey) {
      await db.meta.delete(pendingKey);
    }
  });
}
