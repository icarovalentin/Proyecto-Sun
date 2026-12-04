# Teste de regressão: navegação durante desfazer

Execute Vite local em `apps/web` na porta 4179; rode o bloco com `openbot_browser.run_script`. A fixture cria bancos fictícios isolados. Este teste de navegador não integra Vitest.

```js
await navigate('http://127.0.0.1:4179/test/browser/undo-integration.html');
await evaluate(() => {
  window.qa.pause();
  let d = new DataTransfer();
  d.setData('text/plain', window.qa.shifts.find((x) => x.date === '2026-12-03').id);
  document
    .querySelector('[data-date="2026-12-05"]')
    .dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: d }));
});
await waitFor('Deshacer');
await evaluate(() =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === 'Deshacer').click(),
);
await evaluate(() => {
  let d = new DataTransfer();
  d.setData('text/plain', window.qa.shifts.find((x) => x.date === '2026-12-04').id);
  document
    .querySelector('[data-date="2026-12-06"]')
    .dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: d }));
});
await waitFor(() => window.qa.shifts.some((x) => x.date === '2026-12-06'));
let before = await evaluate(() =>
  document.querySelector('[role=dialog]')?.getAttribute('aria-label'),
);
await evaluate(() => window.qa.resume());
await waitFor(() => window.qa.settled === 1);
let x = await evaluate(() => ({
  after: document.querySelector('[role=dialog]')?.getAttribute('aria-label'),
  shifts: window.qa.shifts,
  offer: [...document.querySelectorAll('button')].some((b) => b.textContent === 'Deshacer'),
}));
if (
  before !== 'Domingo, 6 dic' ||
  x.after !== before ||
  !x.offer ||
  !x.shifts.some((g) => g.date === '2026-12-03')
)
  throw Error(JSON.stringify({ before, ...x }));
return { before, ...x };
```
