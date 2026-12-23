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
    // v5 adds cobroPhotos (V12-1); v6 repeats it so either change can ship first.
    this.version(6).stores({
      cobroPhotos: 'cobroId',
      pagos: 'id, [institutionId+period], updatedAt',
    });
  }

  entityTable<E extends Entity>(entity: E): Table<EntityMap[E], string> {
    return this[entity] as unknown as Table<EntityMap[E], string>;
  }
}
