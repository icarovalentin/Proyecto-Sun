import {
  alive,
  DEFAULT_COUNTRY,
  isTariffBlocked,
  isGuardiaLocked,
  softDelete,
  systemClock,
  touch,
  type Clock,
  type Cobro,
  type Guardia,
  type IsoDate,
  type ValidatedCalendar,
} from '@sun/core';
import {
  ACCOUNT_DELETION_KEY,
  type EntityMap,
  type MetaItem,
  type OutboxItem,
  type SunDatabase,
  type UserEntity,
} from './db';
import { waitingRejected } from './sync';

/** R12: a guardia of a paid batch cannot be changed until the cobro is removed. */
export class LockedError extends Error {
  constructor(public readonly guardiaId: string) {
    super(`Guardia ${guardiaId} belongs to a paid batch`);
    this.name = 'LockedError';
  }
}

export class IncompleteGuardiasReceiptError extends Error {}
export class GuardiaConflictError extends Error {}
export class UndoExpiredError extends Error {}

/** Absolute undo window, measured from the destructive action rather than a later tap. */
export const UNDO_WINDOW_MS = 12_000;

/** Equality includes every stored field and ignores object key order. */
export function sameStoredValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = Object.keys(a).sort();
  const right = Object.keys(b).sort();
  return (
    left.length === right.length &&
    left.every(
      (key, index) =>
        key === right[index] &&
        sameStoredValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  );
}

export const guardiasBatchReceiptKey = (key: string) => `idemp:guardias:${key}`;
export const guardiasBatchCommitKey = (key: string) => `commit:guardias:${key}`;

/**
 * Offline-first repository: every write lands on the device first and is queued in the
 * outbox in the same transaction, so nothing is lost without signal.
 */
/**
 * Stored stamps this far ahead of this device's clock are not followed: a device whose clock was
 * set years ahead would otherwise drag every later change along with it.
 */
const MAX_CLOCK_LEAD_MS = 24 * 60 * 60 * 1000;
let warnedFarAhead = false;

type Deletable = { deletedAt: string | null };
/** Marks a queued change that brings back a record this device knew was deleted. */
function restoring(before: Deletable | undefined, after: Deletable): Pick<OutboxItem, 'restores'> {
  return before?.deletedAt && !after.deletedAt ? { restores: true } : {};
}

export class LocalRepository {
  constructor(
    private readonly db: SunDatabase,
    private readonly clock: Clock = systemClock,
  ) {}

  async get<E extends keyof EntityMap>(entity: E, id: string): Promise<EntityMap[E] | undefined> {
    return this.db.entityTable(entity).get(id);
  }

  /** Live records (soft-deleted ones are hidden unless asked for). */
  async list<E extends keyof EntityMap>(
    entity: E,
    opts: { includeDeleted?: boolean } = {},
  ): Promise<EntityMap[E][]> {
    const all = await this.db.entityTable(entity).toArray();
    return opts.includeDeleted ? all : alive(all);
  }

  async guardiasBetween(from: IsoDate, to: IsoDate): Promise<Guardia[]> {
    return alive(await this.db.guardias.where('date').between(from, to, true, true).toArray());
  }

  /**
   * Every local write (create, edit, remove, restore) is stamped after what this device already
   * holds for it: the stored version of the same record and, for a payment, every payment of its
   * batch (the server keeps one per batch and drops a mark that is not newer than the last unmark).
   * What is stored includes what came from the server, so a clock behind another device's still
   * writes changes that count, also after the app is closed. Only sync stamps move, never a date
   * the person sees (paidOn, a guardia's date). Must run inside a transaction over the table.
   */
  private async stampAfterStored<E extends UserEntity>(
    entity: E,
    record: EntityMap[E],
  ): Promise<EntityMap[E]> {
    const table = this.db.entityTable(entity);
    const related: Array<{ updatedAt: string }> = [];
    const stored = (await table.get(record.id)) as EntityMap[E] | undefined;
    if (stored) related.push(stored);
    if (entity === 'cobros') {
      const cobro = record as Cobro;
      related.push(
        ...(await this.db.cobros
          .where('[institutionId+period]')
          .equals([cobro.institutionId, cobro.period])
          .toArray()),
      );
    }
    const limit = Date.parse(this.clock.now()) + MAX_CLOCK_LEAD_MS;
    let latest = Number.NEGATIVE_INFINITY;
    for (const other of related) {
      const at = Date.parse(other.updatedAt);
      if (Number.isNaN(at)) continue;
      if (at > limit) {
        if (!warnedFarAhead) {
          warnedFarAhead = true;
          console.warn('Sun: ignoring a sync stamp more than a day ahead of this device');
        }
        continue;
      }
      if (at > latest) latest = at;
    }
    const own = Date.parse(record.updatedAt);
    if (!Number.isFinite(latest) || own > latest) return record;
    const at = new Date(latest + 1).toISOString();
    return {
      ...record,
      updatedAt: at,
      // A removal keeps deletedAt equal to updatedAt; a new record keeps createdAt equal to it.
      deletedAt: record.deletedAt && record.deletedAt === record.updatedAt ? at : record.deletedAt,
      createdAt: record.createdAt === record.updatedAt ? at : record.createdAt,
    };
  }

  /** Saves a record as given (callers build it with the core factories) and queues it. */
  async save<E extends UserEntity>(entity: E, record: EntityMap[E]): Promise<EntityMap[E]> {
    const given =
      entity === 'profiles' && this.db.accountId ? { ...record, id: this.db.accountId } : record;
    const tables = [this.db.entityTable(entity), this.db.outbox, this.db.meta];
    return this.db.transaction('rw', tables, async () => {
      if (this.db.accountId && (await this.db.meta.get(ACCOUNT_DELETION_KEY))) {
        throw new Error('account_deleted');
      }
      const before = await this.db.entityTable(entity).get(given.id);
      const saved = await this.stampAfterStored(entity, given);
      await this.db.entityTable(entity).put(saved);
      await this.db.outbox.add({
        entity,
        id: saved.id,
        queuedAt: this.clock.now(),
        ...restoring(before, saved),
      });
      return saved;
    });
  }

  /** Validate and record a payment against one consistent local snapshot. */
  async saveCobroWithHolidayCheck(record: Cobro): Promise<Cobro> {
    return this.db.transaction(
      'rw',
      [
        this.db.cobros,
        this.db.guardias,
        this.db.holidays,
        this.db.profiles,
        this.db.validatedCalendars,
        this.db.outbox,
        this.db.meta,
      ],
      async () => {
        if (this.db.accountId && (await this.db.meta.get(ACCOUNT_DELETION_KEY))) {
          throw new Error('account_deleted');
        }
        const profiles = alive(await this.db.profiles.toArray());
        const country = profiles[0]?.countryCode ?? DEFAULT_COUNTRY;
        const guardias = (await this.db.guardias.toArray()).filter(
          (g) =>
            !g.deletedAt &&
            g.institutionId === record.institutionId &&
            g.date.startsWith(`${record.period}-`),
        );
        const holidays = await this.db.holidays.toArray();
        const calendars = await this.db.validatedCalendars
          .where('userId')
          .equals(this.db.accountId ?? 'local')
          .toArray();
        for (const guardia of guardias) {
          const year = Number(guardia.date.slice(0, 4));
          const calendar = calendars
            .filter((c) => c.country === country && c.year === year && c.isComplete && !c.deletedAt)
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
          if (isTariffBlocked(country, year, holidays, guardia.date, calendar)) {
            throw new Error('Tarifa bloqueada: calendário de feriados não validado');
          }
        }
        const saved = await this.stampAfterStored('cobros', record);
        await this.db.cobros.put(saved);
        await this.db.outbox.add({ entity: 'cobros', id: saved.id, queuedAt: this.clock.now() });
        return saved;
      },
    );
  }

  /** Soft delete: the deletion syncs like any other change. */
  async remove<E extends UserEntity>(entity: E, id: string): Promise<void> {
    const current = await this.get(entity, id);
    if (!current || current.deletedAt) return;
    await this.save(entity, softDelete(current, this.clock) as EntityMap[E]);
  }

  /** Saves a guardia, refusing when its batch (old or new) is paid. */
  async saveGuardia(guardia: Guardia): Promise<Guardia> {
    const cobros = await this.list('cobros');
    const before = await this.get('guardias', guardia.id);
    if ((before && isGuardiaLocked(before, cobros)) || isGuardiaLocked(guardia, cobros)) {
      throw new LockedError(guardia.id);
    }
    return this.save('guardias', guardia);
  }

  /** Deletes the exact version the user saw and returns the committed tombstone for undo. */
  async removeGuardiaForUndo(
    expected: Guardia,
  ): Promise<{ before: Guardia; deleted: Guardia; expiresAt: number }> {
    return this.db.transaction(
      'rw',
      [this.db.guardias, this.db.cobros, this.db.outbox, this.db.meta],
      async () => {
        if (this.db.accountId && (await this.db.meta.get(ACCOUNT_DELETION_KEY)))
          throw new Error('account_deleted');
        const current = await this.db.guardias.get(expected.id);
        if (!current || current.deletedAt || !sameStoredValue(current, expected))
          throw new GuardiaConflictError('guardia_changed');
        const cobros = await this.db.cobros.filter((c) => c.deletedAt === null).toArray();
        if (isGuardiaLocked(current, cobros)) throw new LockedError(current.id);
        const deleted = await this.stampAfterStored('guardias', softDelete(current, this.clock));
        const expiresAt = Date.now() + UNDO_WINDOW_MS;
        await this.db.guardias.put(deleted);
        await this.db.outbox.add({
          entity: 'guardias',
          id: deleted.id,
          queuedAt: this.clock.now(),
        });
        return { before: current, deleted, expiresAt };
      },
    );
  }

  /** Compare, check paid locks and enqueue the restored record in one IndexedDB transaction. */
  async restoreGuardiaIfUnchanged(
    restored: Guardia,
    expected: Guardia,
    expiresAt?: number,
  ): Promise<Guardia> {
    return this.db.transaction(
      'rw',
      [this.db.guardias, this.db.cobros, this.db.outbox, this.db.meta],
      async () => {
        if (this.db.accountId && (await this.db.meta.get(ACCOUNT_DELETION_KEY)))
          throw new Error('account_deleted');
        if (expiresAt !== undefined && Date.now() >= expiresAt)
          throw new UndoExpiredError('undo_expired');
        const current = await this.db.guardias.get(expected.id);
        if (!current || !sameStoredValue(current, expected) || restored.id !== expected.id)
          throw new GuardiaConflictError('guardia_changed');
        const cobros = await this.db.cobros.filter((c) => c.deletedAt === null).toArray();
        if (isGuardiaLocked(current, cobros) || isGuardiaLocked(restored, cobros))
          throw new LockedError(expected.id);
        if (expiresAt !== undefined && Date.now() >= expiresAt)
          throw new UndoExpiredError('undo_expired');
        const saved = await this.stampAfterStored('guardias', restored);
        await this.db.guardias.put(saved);
        await this.db.outbox.add({
          entity: 'guardias',
          id: saved.id,
          queuedAt: this.clock.now(),
          ...restoring(current, saved),
        });
        if (expiresAt !== undefined && Date.now() >= expiresAt)
          throw new UndoExpiredError('undo_expired');
        return saved;
      },
    );
  }

  /** Reads a previously committed batch by idempotency key if present. */
  async findCommittedGuardiasBatch(
    idempotencyKey: string,
    expectedCount: number,
  ): Promise<Guardia[] | null> {
    return this.db.transaction('r', [this.db.meta, this.db.guardias], () =>
      this.readGuardiasReceipt(idempotencyKey, expectedCount),
    );
  }

  private async readGuardiasReceipt(idempotencyKey: string, expectedCount: number) {
    const [receipt, commit] = await this.db.meta.bulkGet([
      guardiasBatchReceiptKey(idempotencyKey),
      guardiasBatchCommitKey(idempotencyKey),
    ]);
    if (!receipt && !commit) return null;
    if (!commit) throw new IncompleteGuardiasReceiptError('Missing guardias commit record');
    let confirmation: { key?: unknown; ids?: unknown } | null;
    try {
      confirmation = JSON.parse(commit.value);
    } catch {
      throw new IncompleteGuardiasReceiptError('Malformed guardias commit record');
    }
    if (confirmation?.key !== idempotencyKey) {
      throw new IncompleteGuardiasReceiptError(
        'Guardias commit record belongs to another operation',
      );
    }
    // A receipt can survive on its own, but only the commit record identifies the original rows.
    const { ids } = confirmation;
    if (
      !Array.isArray(ids) ||
      ids.length === 0 ||
      ids.length !== expectedCount ||
      ids.some((id) => typeof id !== 'string' || id.length === 0) ||
      new Set(ids).size !== ids.length
    ) {
      throw new IncompleteGuardiasReceiptError('Invalid guardias receipt IDs');
    }
    const rows = await this.db.guardias.bulkGet(ids);
    return rows.map((row) => {
      if (!row) throw new IncompleteGuardiasReceiptError('Missing guardia in receipt');
      return row;
    });
  }

  /** Atomically validates paid-batch locks and saves multiple guardias + outbox items + idempotency marker in one transaction. */
  async saveGuardias(
    guardias: readonly Guardia[],
    idempotencyKey?: string,
    stagedDraft?: MetaItem,
  ): Promise<Guardia[]> {
    if (guardias.length === 0) return [];
    return this.db.transaction(
      'rw',
      [this.db.guardias, this.db.cobros, this.db.outbox, this.db.meta],
      async () => {
        if (this.db.accountId && (await this.db.meta.get(ACCOUNT_DELETION_KEY))) {
          throw new Error('account_deleted');
        }
        if (idempotencyKey) {
          const committed = await this.readGuardiasReceipt(idempotencyKey, guardias.length);
          if (committed) return committed;
        }
        if (stagedDraft && (await this.db.meta.get(stagedDraft.key))?.value !== stagedDraft.value) {
          throw new Error('Registro submission changed before commit');
        }
        const cobros = await this.db.cobros.filter((c) => c.deletedAt === null).toArray();
        for (const guardia of guardias) {
          const before = await this.db.guardias.get(guardia.id);
          if ((before && isGuardiaLocked(before, cobros)) || isGuardiaLocked(guardia, cobros)) {
            throw new LockedError(guardia.id);
          }
        }
        const queuedAt = this.clock.now();
        const saved: Guardia[] = [];
        for (const guardia of guardias) {
          const before = await this.db.guardias.get(guardia.id);
          const stamped = await this.stampAfterStored('guardias', guardia);
          await this.db.guardias.put(stamped);
          await this.db.outbox.add({
            entity: 'guardias',
            id: stamped.id,
            queuedAt,
            ...restoring(before, stamped),
          });
          saved.push(stamped);
        }
        if (idempotencyKey) {
          const ids = guardias.map((g) => g.id);
          await this.db.meta.bulkPut([
            { key: guardiasBatchReceiptKey(idempotencyKey), value: JSON.stringify(ids) },
            {
              key: guardiasBatchCommitKey(idempotencyKey),
              value: JSON.stringify({ key: idempotencyKey, ids }),
            },
          ]);
        }
        return saved;
      },
    );
  }

  async removeGuardia(id: string): Promise<void> {
    const current = await this.get('guardias', id);
    if (!current) return;
    if (isGuardiaLocked(current, await this.list('cobros'))) throw new LockedError(id);
    await this.remove('guardias', id);
  }

  /** "Desmarcar": removes the batch's cobro so its guardias can be edited again. */
  async unmarkPaid(cobro: Cobro): Promise<void> {
    await this.remove('cobros', cobro.id);
  }

  /** Gets the latest complete validated calendar for a user/country/year. */
  async getValidatedCalendar(
    userId: string,
    countryCode: string,
    year: number,
  ): Promise<ValidatedCalendar | null> {
    try {
      const all = await this.db.validatedCalendars.where('userId').equals(userId).toArray();
      const filtered = all.filter((c) => c.country === countryCode && c.year === year);
      const complete = filtered.filter((c) => c.isComplete && !c.deletedAt);
      if (complete.length === 0) return null;
      // Return the most recently updated complete calendar
      const result = complete.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      return result ?? null;
    } catch {
      // Table might not exist in older database versions or test environments
      return null;
    }
  }

  /** Gets all validated calendars for a user/country/year. */
  async getValidatedCalendars(
    userId: string,
    countryCode: string,
    year: number,
  ): Promise<ValidatedCalendar[]> {
    const all = await this.db.validatedCalendars.where('userId').equals(userId).toArray();
    return all.filter((c) => c.country === countryCode && c.year === year);
  }

  /** Saves a validated calendar and queues it like any other user change. */
  async saveValidatedCalendar(calendar: ValidatedCalendar): Promise<ValidatedCalendar> {
    return (await this.save('validatedCalendars', calendar)) as ValidatedCalendar;
  }

  /** Soft-deletes the validated calendars for a user/country/year so the removal syncs. */
  async clearValidatedCalendar(userId: string, countryCode: string, year: number): Promise<void> {
    const all = await this.db.validatedCalendars.where('userId').equals(userId).toArray();
    const filtered = all.filter(
      (c) => c.country === countryCode && c.year === year && !c.deletedAt,
    );
    for (const cal of filtered) {
      await this.save('validatedCalendars', softDelete(cal, this.clock) as ValidatedCalendar);
    }
  }

  /** Bumps updatedAt and saves. */
  async update<E extends UserEntity>(
    entity: E,
    id: string,
    changes: Partial<Omit<EntityMap[E], 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>>,
  ): Promise<EntityMap[E]> {
    const current = await this.get(entity, id);
    if (!current) throw new Error(`${entity} ${id} not found`);
    const next = touch(current, changes as never, this.clock) as EntityMap[E];
    if (entity === 'guardias') return (await this.saveGuardia(next as Guardia)) as EntityMap[E];
    return this.save(entity, next);
  }

  async pendingChanges(): Promise<number> {
    return this.db.outbox.count();
  }

  /** Queued changes the server refused and that the next round will not send again yet. */
  async rejectedChanges(): Promise<number> {
    const items = await this.db.outbox.toArray();
    const waiting = waitingRejected(items, this.clock.now());
    return items.filter((item) => waiting.has(`${item.entity}:${item.id}`)).length;
  }
}
