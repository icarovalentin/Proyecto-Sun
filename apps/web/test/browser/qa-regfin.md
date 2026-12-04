# Cobrança — regressão monetária no navegador

Fixture de dados fictícios; execute Vite em 127.0.0.1:4428. O script usa `openbot_browser.run_script` na aba isolada. Não use dados reais nem rode sync/RPC.

```js
await navigate('http://127.0.0.1:4428/test/browser/qa-regfin.html?view=lote');
await waitFor('Marcar cobrado');
await click(role('button', 'Marcar cobrado'));
for (const v of ['1.5', '1,5', '1 5', '1₲5', '-10', '1..000', '9007199254740992', '0']) {
  await type(role('textbox', 'MONTO RECIBIDO'), v, { mode: 'replace' });
  await click(role('button', 'Marcar cobrado').nth(1));
  await waitFor('Ingresá un monto válido mayor que cero.');
  const x = await evaluate(() => ({
    value: document.querySelector('input[inputmode=numeric]').value,
    count: window.qa.cobros.length,
  }));
  if (x.value !== v || x.count !== 0) throw Error(JSON.stringify({ v, ...x }));
}
await type(role('textbox', 'MONTO RECIBIDO'), '1.000', { mode: 'replace' });
await click(role('button', 'Marcar cobrado').nth(1));
await waitFor('Desmarcar cobro');
const paid = await evaluate(async () => {
  const g = window.qa.initial;
  let locked = false;
  try {
    await window.qa.store.saveGuardia(
      g.institutionId,
      { date: g.date, start: g.start, end: g.end, note: 'x' },
      g.id,
    );
  } catch (e) {
    locked = e.constructor.name === 'LockedError';
  }
  return { amount: window.qa.cobros[0]?.amountReceived, locked };
});
if (paid.amount !== 1000 || !paid.locked) throw Error(JSON.stringify(paid));
await click(role('button', 'Desmarcar cobro'));
await click(role('button', 'Desmarcar cobro').nth(1));
await waitFor('Marcar cobrado');
const unlocked = await evaluate(async () => {
  const g = window.qa.initial;
  const x = await window.qa.store.saveGuardia(
    g.institutionId,
    { date: g.date, start: g.start, end: g.end, note: 'editado' },
    g.id,
  );
  return x.note === 'editado' && window.qa.cobros.length === 0;
});
if (!unlocked) throw Error('lote não desbloqueou');
```

Reabra a fixture limpa e repita a cobrança com `₲ 1.000`; deve registrar 1000. Teste também `1 5` e `1₲5` na lista acima.

O IndexedDB fictício permanece na origem local. A fixture não comprova sync remoto, Android físico ou leitor de tela.
