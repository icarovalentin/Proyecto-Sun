import type { Entity, EntityMap, UserEntity } from '../src/db';
import { sameContent } from '../src/sync';
import type { PullPage, RemoteStore } from '../src/remote';

/** Server stamps keep microseconds, which Date drops. */
const micros = (iso: string) =>
  Date.parse(iso) * 1000 + Number((/\.\d{3}(\d{1,3})/.exec(iso)?.[1] ?? '').padEnd(3, '0'));

/** Mirrors keep_deletion: a deleted guardia only comes back as it was deleted. */
function editsDeleted(cur: EntityMap['guardias'], next: EntityMap['guardias']) {
  return !!cur.deletedAt && !next.deletedAt && !sameContent({ ...cur, deletedAt: null }, next);
}

/** Mimics the Supabase tables: LWW guard on update and a server-clock cursor. */
export class MemoryRemote implements RemoteStore {
  private rows = new Map<Entity, Map<string, { row: unknown; seq: number }>>();
  private seq = 0;
  online = true;
  /** False: the database before the keep_deletion migration. */
  keepsDeletions = true;

  private table(e: Entity) {
    let t = this.rows.get(e);
    if (!t) this.rows.set(e, (t = new Map()));
    return t;
  }

  async push<E extends UserEntity>(entity: E, rows: EntityMap[E][]): Promise<EntityMap[E][]> {
    if (!this.online) throw new Error('offline');
    const t = this.table(entity);
    // Like SupabaseRemote: a payment's removal reaches the server before new marks.
    const ordered =
      entity === 'cobros'
        ? [...rows].sort((a, b) => Number(!!b.deletedAt) - Number(!!a.deletedAt))
        : rows;
    return ordered.map((r) => {
      const cur = t.get(r.id)?.row as EntityMap[E] | undefined;
      const server = (row: EntityMap[E]) => ({
        ...structuredClone(row),
        updatedAt: new Date(row.updatedAt).toISOString(),
      });
      if (cur && micros(r.updatedAt) <= micros(cur.updatedAt)) return server(cur);
      if (
        this.keepsDeletions &&
        entity === 'guardias' &&
        cur &&
        editsDeleted(cur as EntityMap['guardias'], r as EntityMap['guardias'])
      )
        return server(cur);
      const row = structuredClone(r);
      if (entity === 'cobros') this.onePaymentPerBatch(row as EntityMap['cobros']);
      t.set(r.id, { row, seq: ++this.seq });
      return structuredClone(row);
    });
  }

  /** Mirrors sync_cobro: one active payment per batch, the newest wins. */
  private onePaymentPerBatch(incoming: EntityMap['cobros']) {
    const t = this.table('cobros');
    const others = [...t.values()].filter((x) => {
      const c = x.row as EntityMap['cobros'];
      return (
        c.id !== incoming.id &&
        c.institutionId === incoming.institutionId &&
        c.period === incoming.period
      );
    });
    const active = others.find((x) => !(x.row as EntityMap['cobros']).deletedAt);
    if (active) {
      const row = active.row as EntityMap['cobros'];
      if (Date.parse(incoming.updatedAt) > Date.parse(row.updatedAt)) {
        t.set(row.id, {
          row: {
            ...row,
            deletedAt: incoming.deletedAt ?? incoming.updatedAt,
            updatedAt: incoming.updatedAt,
          },
          seq: ++this.seq,
        });
      } else if (!incoming.deletedAt) {
        incoming.deletedAt = row.updatedAt;
      }
    } else if (!incoming.deletedAt) {
      const removedAt = Math.max(
        ...others.map((x) => Date.parse((x.row as EntityMap['cobros']).updatedAt)),
      );
      if (Date.parse(incoming.updatedAt) <= removedAt) {
        incoming.deletedAt = new Date(removedAt).toISOString();
      }
    }
  }

  async current<E extends UserEntity>(entity: E, ids: readonly string[]): Promise<EntityMap[E][]> {
    if (!this.online) throw new Error('offline');
    return this.all(entity)
      .filter((row) => ids.includes(row.id))
      .map((row) => structuredClone(row));
  }

  async pull<E extends Entity>(
    entity: E,
    since: string | null,
    limit: number,
  ): Promise<PullPage<E>> {
    if (!this.online) throw new Error('offline');
    const after = since ? Number(since) : 0;
    const list = [...this.table(entity).values()]
      .filter((x) => x.seq > after)
      .sort((a, b) => a.seq - b.seq)
      .slice(0, limit);
    return {
      rows: list.map((x) => structuredClone(x.row) as EntityMap[E]),
      cursor: list.length ? String(list.at(-1)!.seq) : since,
    };
  }

  /** Server-side write (e.g. holidays edited in the dashboard). */
  seed<E extends Entity>(entity: E, row: EntityMap[E]) {
    this.table(entity).set(row.id, { row: structuredClone(row), seq: ++this.seq });
  }

  all<E extends Entity>(entity: E): EntityMap[E][] {
    return [...this.table(entity).values()].map((x) => x.row as EntityMap[E]);
  }
}
