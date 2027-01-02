import type { Entity, EntityMap, UserEntity } from './db';

export interface PullPage<E extends Entity> {
  rows: EntityMap[E][];
  /** Opaque server cursor to pass as `since` next time; null when nothing came back. */
  cursor: string | null;
}

/**
 * The server refused the data itself (a broken rule, a row of another account, a value out of
 * range), so sending the same rows again gives the same answer. Anything else (no signal, session,
 * server down) stays a plain error and the whole round is tried again.
 */
export class PushRejectedError extends Error {
  constructor(
    entity: Entity,
    readonly code: string,
  ) {
    super(`push ${entity}: rejected by the server (${code})`);
    this.name = 'PushRejectedError';
  }
}

/** The server side of sync. Supabase in production, an in-memory fake in tests. */
export interface RemoteStore {
  /**
   * The canonical server versions, if returned by the adapter. Rejects with PushRejectedError when
   * the data is the problem; pushing rows that already arrived must be harmless.
   */
  push<E extends UserEntity>(entity: E, rows: EntityMap[E][]): Promise<EntityMap[E][] | void>;
  /** The server's versions of these records, without changing them; unknown ids are left out. */
  current?<E extends UserEntity>(entity: E, ids: readonly string[]): Promise<EntityMap[E][]>;
  /** Rows changed on the server after `since`, oldest first, at most `limit`. */
  pull<E extends Entity>(entity: E, since: string | null, limit: number): Promise<PullPage<E>>;
}
