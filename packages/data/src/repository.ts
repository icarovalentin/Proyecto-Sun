import {
  alive,
  isGuardiaLocked,
  softDelete,
  systemClock,
  touch,
  type Clock,
  type Cobro,
  type Guardia,
  type IsoDate,
} from '@sun/core';
import {
  ACCOUNT_DELETION_KEY,
  type EntityMap,
  type MetaItem,
  type SunDatabase,
  type UserEntity,
} from './db';

/** R12: a guardia of a paid batch cannot be changed until the cobro is removed. */
export class LockedError extends Error {
  constructor(public readonly guardiaId: string) {
    super(`Guardia ${guardiaId} belongs to a paid batch`);
    this.name = 'LockedError';
  }
}

export class IncompleteGuardiasReceiptError extends Error {}

export const guardiasBatchReceiptKey = (key: string) => `idemp:guardias:${key}`;
export const guardiasBatchCommitKey = (key: string) => `commit:guardias:${key}`;

/**
 * Offline-first repository: every write lands on the device first and is queued in the
 * outbox in the same transaction, so nothing is lost without signal.
 */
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

  /** Saves a record as given (callers build it with the core factories) and queues it. */
  async save<E extends UserEntity>(entity: E, record: EntityMap[E]): Promise<EntityMap[E]> {
    const saved =
      entity === 'profiles' && this.db.accountId ? { ...record, id: this.db.accountId } : record;
    await this.db.transaction(
      'rw',
      [this.db.entityTable(entity), this.db.outbox, this.db.meta],
      async () => {
        if (this.db.accountId && (await this.db.meta.get(ACCOUNT_DELETION_KEY))) {
          throw new Error('account_deleted');
        }
        await this.db.entityTable(entity).put(saved);
        await this.db.outbox.add({ entity, id: saved.id, queuedAt: this.clock.now() });
      },
    );
    return saved;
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
        for (const guardia of guardias) {
          await this.db.guardias.put(guardia);
          await this.db.outbox.add({ entity: 'guardias', id: guardia.id, queuedAt });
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
        return [...guardias];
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
}
