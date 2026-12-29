import test from 'node:test';
import assert from 'node:assert/strict';
import { trayMenu } from '../../src/main/tray.js';

function setup({ autostart } = {}) {
  const done = [];
  const act = (name) => () => done.push(name);
  const items = trayMenu({ open: act('abrir'), stop: act('detener'), quit: act('salir'), autostart });
  const labels = items.map((item) => item.label ?? '—');
  return { done, items, labels, find: (label) => items.find((item) => item.label?.startsWith(label)) };
}

test('desde el ícono se abre, se detiene el audio y se sale', () => {
  const { done, find, labels } = setup();
  find('Abrir Botonera').click();
  find('Detener audio actual').click();
  find('Salir').click();
  assert.deepEqual(done, ['abrir', 'detener', 'salir']);
  assert.ok(!labels.some((label) => /Windows/.test(label)), labels.join());
});

test('arrancar con Windows se prende y se apaga, y muestra cómo está', () => {
  let on = false;
  const autostart = { isOn: () => on, set: (value) => { on = value; } };
  const item = () => setup({ autostart }).find('Arrancar con Windows');
  assert.equal(item().checked, false);
  item().click({ checked: true });
  assert.equal(on, true);
  assert.equal(item().checked, true);
  item().click({ checked: false });
  assert.equal(on, false);
});
