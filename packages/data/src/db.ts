import Dexie, { type Table } from 'dexie';
import type {
  Cobro,
  Guardia,
  Holiday,
  Institution,
  Pago,
  Profile,
  ValidatedCalendar,
} from '@sun/core';

export interface EntityMap {
  profiles: Profile;
  institutions: Institution;
  guardias: Guardia;
  cobros: Cobro;
  pagos: Pago;
  holidays: Holiday;
  validatedCalendars: ValidatedCalendar;
}
export type Entity = keyof EntityMap;

/** Entities the user writes, in push order (parents before children). */
export const USER_ENTITIES = [
  'profiles',
  'institutions',
  'guardias',
  'cobros',
  'pagos',
  'validatedCalendars',
] as const;
export type UserEntity = (typeof USER_ENTITIES)[number];
/**
 * Entities whose server table may not exist yet (its migration waits to be applied). Sync leaves
 * them out unless the app turns them on; their local changes wait in the outbox meanwhile.
 */
export const OPTIONAL_ENTITIES: readonly Entity[] = ['pagos'];
/** Everything pulled from the server. */
export const ALL_ENTITIES: readonly Entity[] = [...USER_ENTITIES, 'holidays'];

/** A pending local change waiting to be pushed. */
export interface OutboxItem {
  seq?: number;
  entity: UserEntity;
  id: string;
  queuedAt: string;
  /**
   * The person brought back a record this device knew was deleted. Without it, a live version of a
   * guardia deleted on another device is an edit made without knowing, and the deletion stays.
   */
  restores?: true;
  /**
   * When the server last refused this row. It stays queued and counted, but it no longer holds back
   * the other changes: it is sent again after an edit or after REJECTED_RETRY_MS.
   */
  rejectedAt?: string;
}

/** A local version that lost a last-write-wins merge ("recuperados"). */
export interface TrashItem {
  seq?: number;
  entity: Entity;
  record: EntityMap[Entity];
  lostAt: string;
  /**
   * Why it is here: lost a sync merge to another device, replaced by a backup import, or (cobros)
   * set aside when the person chose the other payment in the Papelera. Older items have none.
   */
  source?: 'sync' | 'import' | 'swap';
  /**
   * F3-4, payments only: the payment that took this one's place. The card lasts only while that
   * payment is the batch's active one.
   */
  keptId?: string;
}

export interface MetaItem {
  key: string;
  value: string;
}

export const ACCOUNT_DELETION_KEY = 'account:deleted';

/**
 * V12-1: photo of the payment receipt for one cobro. Kept only on this device and in the JSON
 * backup; it is not synced (no outbox), so cobros stay small on the server.
 */
export interface CobroPhoto {
  cobroId: string;
  /** JPEG data URL, already reduced (longest side 1600 px). */
  dataUrl: string;
  width: number;
  height: number;
  createdAt: string;
}

/** The device database (IndexedDB through Dexie). Same schema on web and in the Android WebView. */
export class SunDatabase extends Dexie {
  profiles!: Table<Profile, string>;
  institutions!: Table<Institution, string>;
  guardias!: Table<Guardia, string>;
  cobros!: Table<Cobro, string>;
  pagos!: Table<Pago, string>;
  holidays!: Table<Holiday, string>;
  validatedCalendars!: Table<ValidatedCalendar, string>;
  outbox!: Table<OutboxItem, number>;
  trash!: Table<TrashItem, number>;
  meta!: Table<MetaItem, string>;
  cobroPhotos!: Table<CobroPhoto, string>;

  static forAccount(accountId: string): SunDatabase {
    return new SunDatabase(`sun:account:${accountId}`, accountId);
  }

  constructor(
    name = 'sun',
    readonly accountId: string | null = null,
  ) {
    super(name);
    this.version(4).stores({
      profiles: 'id',
      institutions: 'id, updatedAt',
      guardias: 'id, institutionId, date, updatedAt, tipo',
      cobros: 'id, [institutionId+period], updatedAt',
      holidays: 'id, [countryCode+date]',
      // Use simple index for fake-indexeddb compatibility; compound index with 3 fields not supported
      validatedCalendars: 'id, userId, country, year, updatedAt',
      outbox: '++seq, [entity+id]',
      trash: '++seq, entity',
      meta: 'key',
    });
    this.version(5).stores({ cobroPhotos: 'cobroId' });
    // v6 adds pagos (V2-3) and repeats cobroPhotos, so a database at v5 or one that skipped it
    // both end with the two tables.
    this.version(6).stores({
      cobroPhotos: 'cobroId',
      pagos: 'id, [institutionId+period], updatedAt',
    });
  }

  entityTable<E extends Entity>(entity: E): Table<EntityMap[E], string> {
    return this[entity] as unknown as Table<EntityMap[E], string>;
  }
}
