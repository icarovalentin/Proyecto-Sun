import type { Entity, EntityMap, UserEntity } from '../src/db';
import type { PullPage, RemoteStore } from '../src/remote';

/** Mimics the Supabase tables: LWW guard on update and a server-clock cursor. */
export class MemoryRemote implements RemoteStore {
  private rows = new Map<Entity, Map<string, { row: unknown; seq: number }>>();
  private seq = 0;
  online = true;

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
      if (cur && Date.parse(r.updatedAt) <= Date.parse(cur.updatedAt)) return structuredClone(cur);
      t.set(r.id, { row: structuredClone(r), seq: ++this.seq });
      return structuredClone(r);
    });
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
