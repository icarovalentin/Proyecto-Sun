import Dexie, { type Table } from 'dexie';
import type { Cobro, Guardia, Holiday, Institution, Profile, ValidatedCalendar } from '@sun/core';

export interface EntityMap {
  profiles: Profile;
  institutions: Institution;
  guardias: Guardia;
  cobros: Cobro;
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
  'validatedCalendars',
] as const;
export type UserEntity = (typeof USER_ENTITIES)[number];
/** Everything pulled from the server. */
export const ALL_ENTITIES: readonly Entity[] = [...USER_ENTITIES, 'holidays'];

/** A pending local change waiting to be pushed. */
export interface OutboxItem {
  seq?: number;
  entity: UserEntity;
  id: string;
  queuedAt: string;
}

/** A local version that lost a last-write-wins merge ("recuperados"). */
export interface TrashItem {
  seq?: number;
  entity: Entity;
  record: EntityMap[Entity];
  lostAt: string;
  /** Why it is here: lost a sync merge to another device, or replaced by a backup import. Older items have none. */
  source?: 'sync' | 'import';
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
  }

  entityTable<E extends Entity>(entity: E): Table<EntityMap[E], string> {
    return this[entity] as unknown as Table<EntityMap[E], string>;
  }
}
