# Gesto na barra inferior — teste React no navegador

Com Vite local em `apps/web` na porta 4183, abrir `/test/browser/undo-integration.html` no navegador, em 320×568. A fixture usa apenas bancos fictícios. Rodar o bloco com `openbot_browser.run_script`; não faz parte do Vitest.

```js
await waitFor(() => document.querySelector('.sol-screen-swipe-panel') !== null);
let sample = await evaluate(() => {
  const bar = document.querySelector('.sol-bottom-nav');
  const target = bar.querySelector('a[href="#/calendario"]');
  const y = bar.getBoundingClientRect().top + 30;
  const fire = (type, x, on) => {
    const touch = new Touch({ identifier: 7, target, clientX: x, clientY: y });
    const event = new TouchEvent(type, {
      bubbles: true,
      cancelable: true,
      touches: on ? [touch] : [],
      changedTouches: [touch],
    });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  fire('touchstart', 240, true);
  fire('touchmove', 100, true);
  const panel = document.querySelector('.sol-screen-swipe-panel').style.transform;
  const indicator = document.querySelector('.sol-nav-swipe-indicator').style.transform;
  const prevented = fire('touchend', 100, false);
  return { panel, indicator, prevented };
});
await waitFor(() => location.hash === '#/equipos');
if (!sample.panel || !sample.indicator || !sample.prevented) throw Error(JSON.stringify(sample));
return sample;
```

## Formulário alterado durante o assentamento

Reabrir a fixture em nova página móvel e executar em `openbot_browser.run_script`:

```js
await waitFor(() => !!document.querySelector('.sol-screen-swipe-panel'));
await evaluate(() => {
  const bar = document.querySelector('.sol-bottom-nav');
  const target = bar.querySelector('a[href="#/calendario"]');
  const y = bar.getBoundingClientRect().top + 30;
  for (const [type, x, on] of [
    ['touchstart', 240, true],
    ['touchmove', 80, true],
    ['touchend', 80, false],
  ]) {
    const touch = new Touch({ identifier: 1, target, clientX: x, clientY: y });
    target.dispatchEvent(
      new TouchEvent(type, {
        bubbles: true,
        cancelable: true,
        touches: on ? [touch] : [],
        changedTouches: [touch],
      }),
    );
  }
  const marker = document.createElement('div');
  marker.dataset.sunDirty = 'true';
  marker.id = 'test-dirty';
  document.body.append(marker);
  window.testFinished = false;
  setTimeout(() => (window.testFinished = true), 350);
});
await waitFor(() => window.testFinished);
const result = await evaluate(() => ({
  route: location.hash,
  dirty: !!document.querySelector('#test-dirty'),
  panel: document.querySelector('.sol-screen-swipe-panel').style.transform,
}));
if (result.route.includes('equipos') || !result.dirty || result.panel)
  throw Error(JSON.stringify(result));
return result;
```

## Foco alterado durante a animação

Reabrir a fixture em nova página móvel e executar:

```js
await waitFor(() => !!document.querySelector('.sol-screen-swipe-panel'));
await evaluate(() => {
  const bar = document.querySelector('.sol-bottom-nav');
  const target = bar.querySelector('a[href="#/calendario"]');
  const y = bar.getBoundingClientRect().top + 30;
  for (const [type, x, on] of [
    ['touchstart', 240, true],
    ['touchmove', 80, true],
    ['touchend', 80, false],
  ]) {
    const touch = new Touch({ identifier: 1, target, clientX: x, clientY: y });
    target.dispatchEvent(
      new TouchEvent(type, {
        bubbles: true,
        cancelable: true,
        touches: on ? [touch] : [],
        changedTouches: [touch],
      }),
    );
  }
  document.querySelector('button.sol-hoy-btn').focus();
  window.testFinished = false;
  setTimeout(() => (window.testFinished = true), 350);
});
await waitFor(() => window.testFinished);
const result = await evaluate(() => ({
  route: location.hash,
  focus: document.activeElement?.textContent,
  panel: document.querySelector('.sol-screen-swipe-panel').style.transform,
}));
if (result.route.includes('equipos') || result.focus !== 'Hoy' || result.panel)
  throw Error(JSON.stringify(result));
return result;
```

## Multitoque após início horizontal

Reabrir a fixture em nova página móvel e executar:

```js
await waitFor(() => !!document.querySelector('.sol-screen-swipe-panel'));
const result = await evaluate(() => {
  const bar = document.querySelector('.sol-bottom-nav');
  const target = bar.querySelector('a[href="#/calendario"]');
  const y = bar.getBoundingClientRect().top + 30;
  const touch = (id, x) => new Touch({ identifier: id, target, clientX: x, clientY: y });
  const fire = (type, touches, changed) => {
    const event = new TouchEvent(type, {
      bubbles: true,
      cancelable: true,
      touches,
      changedTouches: changed,
    });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const first = touch(1, 240),
    moved = touch(1, 150),
    second = touch(2, 190);
  fire('touchstart', [first], [first]);
  fire('touchmove', [moved], [moved]);
  const panel = document.querySelector('.sol-screen-swipe-panel').style.transform;
  fire('touchstart', [moved, second], [second]);
  const end1 = fire('touchend', [second], [moved]),
    end2 = fire('touchend', [], [second]);
  return { panel, end1, end2, route: location.hash };
});
if (!result.panel || !result.end1 || !result.end2 || result.route.includes('equipos'))
  throw Error(JSON.stringify(result));
await click(role('link', 'Finanzas'));
return { ...result, nextClick: await evaluate(() => location.hash) };
```
