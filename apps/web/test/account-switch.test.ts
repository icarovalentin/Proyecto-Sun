import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_TIMES } from '@sun/core';
import { SunDatabase } from '@sun/data';
import { MemoryRemote } from '../../../packages/data/test/memory-remote';
import { openAccountStore } from '../src/data/accountStorage';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';

afterEach(async () => {
  for (const name of ['sun:guest', `sun:account:${A}`, `sun:account:${B}`]) {
    await new SunDatabase(name).delete();
  }
});

describe('switch between accounts and guest keeps data and sync isolated (F3-1)', () => {
  it('each account syncs only to its own remote; switching never crosses data', async () => {
    const alice = openAccountStore(A);
    const bob = openAccountStore(B);
    await alice.init();
    await bob.init();

    await alice.saveInstitution({
      name: 'IPS Ingavi',
      color: '#0F9D8A',
      rates: {
        diurna: { semana: 75_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 10,
    });
    await bob.saveInstitution({
      name: 'Migone',
      color: '#5B6CFF',
      rates: {
        diurna: { semana: 80_000, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 5,
    });

    const remoteA = new MemoryRemote();
    const remoteB = new MemoryRemote();
    await alice.syncWithRemote(remoteA);
    await bob.syncWithRemote(remoteB);

    expect(remoteA.all('institutions').map((i) => i.name)).toEqual(['IPS Ingavi']);
    expect(remoteB.all('institutions').map((i) => i.name)).toEqual(['Migone']);

    // Switching back to the previous account restores its own data and remote.
    const aliceAgain = openAccountStore(A);
    await aliceAgain.init();
    expect((await aliceAgain.refresh()).institutions[0]?.name).toBe('IPS Ingavi');
    expect(await aliceAgain.db.outbox.count()).toBe(0);

    // Pull from the other account's remote does not leak rows into this account.
    await bob.syncWithRemote(remoteA);
    expect(remoteA.all('institutions').map((i) => i.name)).toEqual(['IPS Ingavi']);
  });

  it('guest workspace stays separate from every account, including after eviction', async () => {
    const guest = openAccountStore(null);
    const alice = openAccountStore(A);
    await guest.init();
    await alice.init();

    await guest.saveInstitution({
      name: 'Guest local',
      color: '#111111',
      rates: {
        diurna: { semana: 10, finde: null, feriado: null },
        nocturna: { semana: null, finde: null, feriado: null },
      },
      times: DEFAULT_TIMES,
      diaPago: 1,
    });
    const remoteGuest = new MemoryRemote();
    await guest.syncWithRemote(remoteGuest);
    expect(remoteGuest.all('institutions').map((i) => i.name)).toEqual(['Guest local']);

    // A different remote (as the server would give per account) never carries guest rows.
    const remoteAlice = new MemoryRemote();
    await alice.syncWithRemote(remoteAlice);
    expect(remoteAlice.all('institutions')).toEqual([]);
    expect(alice.getSnapshot().institutions).toHaveLength(0);
    expect(await alice.db.institutions.count()).toBe(0);

    const guestAgain = openAccountStore(null);
    expect((await guestAgain.init()).institutions[0]?.name).toBe('Guest local');
  });
});
