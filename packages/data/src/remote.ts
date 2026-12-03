import type { Entity, EntityMap, UserEntity } from './db';

export interface PullPage<E extends Entity> {
  rows: EntityMap[E][];
  /** Opaque server cursor to pass as `since` next time; null when nothing came back. */
  cursor: string | null;
}

/** The server side of sync. Supabase in production, an in-memory fake in tests. */
export interface RemoteStore {
  /** The canonical server versions, if returned by the adapter. */
  push<E extends UserEntity>(entity: E, rows: EntityMap[E][]): Promise<EntityMap[E][] | void>;
  /** Rows changed on the server after `since`, oldest first, at most `limit`. */
  pull<E extends Entity>(entity: E, since: string | null, limit: number): Promise<PullPage<E>>;
}
