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

function institution(name: string, color: string, diaPago: number) {
  return {
    name,
    color,
    rates: {
      diurna: { semana: 75_000, finde: null, feriado: null },
      nocturna: { semana: null, finde: null, feriado: null },
    },
    times: DEFAULT_TIMES,
    diaPago,
  };
}

/**
 * Fronteira de isolamento de SunStore/openAccountStore. No app real o
 * isolamento remoto vem do SunContext (remote por conta) + JWT/RLS no
 * SupabaseRemote; aqui validamos que o banco local e o outbox de cada conta
 * (e do guest) nunca se cruzam, mesmo com itens pendentes offline.
 */
describe('switch between accounts and guest keeps data and sync isolated (F3-1)', () => {
  it('each account keeps only its own rows and outbox after switching back', async () => {
    const alice = openAccountStore(A);
    const bob = openAccountStore(B);
    await alice.init();
    await bob.init();

    await alice.saveInstitution(institution('IPS Ingavi', '#0F9D8A', 10));
    await bob.saveInstitution(institution('Migone', '#5B6CFF', 5));

    const remoteA = new MemoryRemote();
    const remoteB = new MemoryRemote();
    await alice.syncWithRemote(remoteA);
    await bob.syncWithRemote(remoteB);
    expect(remoteA.all('institutions').map((i) => i.name)).toEqual(['IPS Ingavi']);
    expect(remoteB.all('institutions').map((i) => i.name)).toEqual(['Migone']);

    // Back to A: only Alice's own row, outbox empty (its push already flushed).
    const aliceAgain = openAccountStore(A);
    await aliceAgain.init();
    const aliceRows = (await aliceAgain.refresh()).institutions.map((i) => i.name);
    expect(aliceRows).toEqual(['IPS Ingavi']);
    expect(aliceRows).not.toContain('Migone');
    expect(await aliceAgain.db.outbox.count()).toBe(0);

    // Back to B: only Bob's own row, nothing crossed over.
    const bobAgain = openAccountStore(B);
    await bobAgain.init();
    const bobRows = (await bobAgain.refresh()).institutions.map((i) => i.name);
    expect(bobRows).toEqual(['Migone']);
    expect(await bobAgain.db.outbox.count()).toBe(0);
  });

  it('a pending offline change stays in its account outbox across the switch', async () => {
    const alice = openAccountStore(A);
    const bob = openAccountStore(B);
    await alice.init();
    await bob.init();

    await alice.saveInstitution(institution('IPS Ingavi', '#0F9D8A', 10));
    await bob.saveInstitution(institution('Migone', '#5B6CFF', 5));
    const remoteA = new MemoryRemote();
    const remoteB = new MemoryRemote();
    await alice.syncWithRemote(remoteA);
    await bob.syncWithRemote(remoteB);

    // Alice writes offline: outbox pending, nothing pushed yet.
    await alice.saveInstitution(institution('IPS offline', '#222222', 20));
    expect(await alice.db.outbox.count()).toBe(1);

    // Switch to B: Bob's db and outbox stay isolated.
    const bobAgain = openAccountStore(B);
    await bobAgain.init();
    expect((await bobAgain.refresh()).institutions.map((i) => i.name)).toEqual(['Migone']);
    expect(await bobAgain.db.outbox.count()).toBe(0);
    await bobAgain.syncWithRemote(remoteB);
    expect(remoteB.all('institutions').map((i) => i.name)).toEqual(['Migone']);

    // Back to A: the offline change and outbox are preserved, sync only to remoteA.
    const aliceAgain = openAccountStore(A);
    await aliceAgain.init();
    const aliceRows = (await aliceAgain.refresh()).institutions.map((i) => i.name);
    expect(aliceRows).toEqual(['IPS Ingavi', 'IPS offline']);
    expect(await aliceAgain.db.outbox.count()).toBe(1);
    await aliceAgain.syncWithRemote(remoteA);
    expect(remoteA.all('institutions').map((i) => i.name)).toEqual(['IPS Ingavi', 'IPS offline']);
    expect(await aliceAgain.db.outbox.count()).toBe(0);
  });

  it('guest workspace stays separate from an account, before and after account sync', async () => {
    const guest = openAccountStore(null);
    const alice = openAccountStore(A);
    await guest.init();
    await alice.init();

    await guest.saveInstitution(institution('Guest local', '#111111', 1));

    // Guest rows never appear in Alice's local db or outbox, before her first sync.
    expect(await alice.db.institutions.count()).toBe(0);
    expect(await alice.db.outbox.count()).toBe(0);

    const remoteAlice = new MemoryRemote();
    await alice.syncWithRemote(remoteAlice);
    expect(remoteAlice.all('institutions')).toEqual([]);
    expect(await alice.db.institutions.count()).toBe(0);
    expect(await alice.db.outbox.count()).toBe(0);

    // The guest workspace itself still restores its own data.
    const guestAgain = openAccountStore(null);
    expect((await guestAgain.init()).institutions[0]?.name).toBe('Guest local');
  });
});
