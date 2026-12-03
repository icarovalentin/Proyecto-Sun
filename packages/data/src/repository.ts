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
import { ACCOUNT_DELETION_KEY, type EntityMap, type SunDatabase, type UserEntity } from './db';

/** R12: a guardia of a paid batch cannot be changed until the cobro is removed. */
export class LockedError extends Error {
  constructor(public readonly guardiaId: string) {
    super(`Guardia ${guardiaId} belongs to a paid batch`);
    this.name = 'LockedError';
  }
}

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
