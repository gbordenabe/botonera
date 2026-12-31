import test from 'node:test';
import assert from 'node:assert/strict';
import { AT_LOGIN, createAutostart, startsHidden, trayMenu } from '../../src/main/tray.js';

function setup({ startup } = {}) {
  const done = [];
  const act = (name) => () => done.push(name);
  const items = trayMenu({ open: act('abrir'), stop: act('detener'), quit: act('salir'), startup });
  const labels = items.map((item) => item.label ?? '—');
  return { done, items, labels, find: (label) => items.find((item) => item.label?.startsWith(label)) };
}

test('desde el ícono se abre, se detiene el audio y se sale', () => {
  const { done, find, labels } = setup();
  find('Abrir Botonera').click();
  find('Detener audio actual').click();
  find('Salir').click();
  assert.deepEqual(done, ['abrir', 'detener', 'salir']);
  assert.ok(!labels.some((label) => /Windows|minimizada/.test(label)), labels.join());
});

test('las dos opciones de arranque se cambian desde el ícono, y muestran cómo están', () => {
  const now = { on: false, hidden: true };
  const startup = {
    isOn: () => now.on, set: (value) => { now.on = value; }, isHidden: () => now.hidden, setHidden: (value) => { now.hidden = value; },
  };
  const item = (label) => setup({ startup }).find(label);
  assert.equal(item('Iniciar con Windows').checked, false);
  assert.equal(item('Arrancar minimizada').enabled, false, 'solo cuenta cuando la inicia Windows');
  item('Iniciar con Windows').click({ checked: true });
  assert.deepEqual(now, { on: true, hidden: true });
  assert.deepEqual([item('Iniciar con Windows').checked, item('Arrancar minimizada').checked, item('Arrancar minimizada').enabled], [true, true, true]);
  item('Arrancar minimizada').click({ checked: false });
  item('Iniciar con Windows').click({ checked: false });
  assert.deepEqual(now, { on: false, hidden: false });
});

test('arranca escondida solo si la inicia el sistema y así lo eligieron', () => {
  const [login, byHand] = [['Botonera.exe', AT_LOGIN], ['Botonera.exe']];
  assert.equal(startsHidden({ argv: login, startHidden: true }), true);
  assert.equal(startsHidden({ argv: login, startHidden: false }), false);
  assert.equal(startsHidden({ argv: byHand, startHidden: true }), false, 'si la abren a mano, es para verla');
  assert.equal(startsHidden({ argv: [...byHand, '--updated'], startHidden: true }), false, 'después de actualizarse también');
  // Mac no pasa argumentos: lo cuenta aparte.
  assert.equal(startsHidden({ argv: byHand, startHidden: true, openedAtLogin: true }), true);
  assert.equal(startsHidden({ argv: byHand, startHidden: false, openedAtLogin: true }), false);
});

/** Imita lo que hace Electron. `refuse` es un sistema que no acepta el cambio. */
function fakeApp({ refuse = false, disabled = false } = {}) {
  const calls = [];
  let saved = null;
  return {
    calls,
    setLoginItemSettings(options) {
      calls.push(options);
      if (!refuse) saved = options.openAtLogin ? options : null;
    },
    getLoginItemSettings: ({ path, args } = {}) => {
      const openAtLogin = saved !== null && saved.path === path && String(saved.args) === String(args);
      return { openAtLogin, executableWillLaunchAtLogin: openAtLogin && !disabled };
    },
  };
}

test('en Windows se anota con la marca que dice que la inició el sistema', () => {
  const app = fakeApp();
  const autostart = createAutostart(app, 'C:/Botonera.exe', false);
  assert.equal(autostart.isOn(), false);
  assert.equal(autostart.set(true), true);
  // El mismo comando que anotaban las versiones anteriores: quien ya lo tenía no pierde nada.
  assert.deepEqual(app.calls, [{ path: 'C:/Botonera.exe', args: ['--oculta'], openAtLogin: true }]);
  assert.equal(autostart.isOn(), true);
  assert.equal(autostart.set(false), true);
  assert.equal(autostart.isOn(), false);
});

test('si la apagaron desde el Administrador de tareas, no figura como prendida', () => {
  const autostart = createAutostart(fakeApp({ disabled: true }), 'C:/Botonera.exe', false);
  assert.equal(autostart.set(true), false);
  assert.equal(autostart.isOn(), false);
});

test('en Mac va sin argumentos, y si el sistema no lo acepta se sabe', () => {
  const app = fakeApp();
  assert.equal(createAutostart(app, '/Applications/Botonera.app', true).set(true), true);
  assert.deepEqual(app.calls, [{ openAtLogin: true }]);
  assert.equal(createAutostart(fakeApp({ refuse: true }), '', true).set(true), false);
});
