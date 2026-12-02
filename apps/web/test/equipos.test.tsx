import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SunDatabase } from '@sun/data';
import { SunApp } from '../src/App';
import { SunStore } from '../src/data/store';

let seq = 0;
const dbs: SunDatabase[] = [];

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

describe('EquiposScreen (F1-10)', () => {
  it('renders Solsticio AEquipos card, feature list and persists notify interest offline', async () => {
    const dbName = `sun-equipos-test-${++seq}`;
    const db = new SunDatabase(dbName);
    dbs.push(db);
    const store = new SunStore({ db });
    await store.refresh();
    await store.savePrefs({ onboardingDone: true });

    const initialHtml = renderToStaticMarkup(<SunApp initialRoute="equipos" store={store} />);
    expect(initialHtml).toContain('Próximamente · plan pago');
    expect(initialHtml).toContain('Equipos');
    expect(initialHtml).toContain('Calendario compartido del servicio');
    expect(initialHtml).toContain('Cambiá guardias con un toque');
    expect(initialHtml).toContain('Las guardias llegan solas a tu calendario');
    expect(initialHtml).toContain('Avisame cuando esté');
    expect(initialHtml).toContain('aria-pressed="false"');

    await store.savePrefs({ equiposNotify: true });

    // Reopen fresh DB & store instance to prove local persistence
    const dbReload = new SunDatabase(dbName);
    dbs.push(dbReload);
    const reloaded = new SunStore({ db: dbReload });
    await reloaded.refresh();

    expect(reloaded.getSnapshot().prefs.equiposNotify).toBe(true);
    const notifiedHtml = renderToStaticMarkup(<SunApp initialRoute="equipos" store={reloaded} />);
    expect(notifiedHtml).toContain('Te vamos a avisar');
    expect(notifiedHtml).toContain('aria-pressed="true"');
  });

  it('shows the Solsticio onboarding on a fresh device and leaves it once done (F1-7)', async () => {
    const db = new SunDatabase(`sun-onb-test-${++seq}`);
    dbs.push(db);
    const store = new SunStore({ db });
    await store.refresh();

    const fresh = renderToStaticMarkup(<SunApp store={store} />);
    expect(fresh).toContain('Tus guardias y lo que te deben, en un solo lugar.');
    expect(fresh).toContain('Empezar');

    await store.savePrefs({ onboardingDone: true });
    const after = renderToStaticMarkup(<SunApp initialRoute="equipos" store={store} />);
    expect(after).not.toContain('Empezar');
    expect(after).toContain('Avisame cuando esté');
  });
});
