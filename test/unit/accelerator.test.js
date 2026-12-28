import test from 'node:test';
import assert from 'node:assert/strict';
import { fromKeyEvent, isValidAccelerator, acceleratorLabel } from '../../src/shared/accelerator.js';

const key = (code, ...mods) => fromKeyEvent({
  code,
  ctrlKey: mods.includes('ctrl'),
  altKey: mods.includes('alt'),
  shiftKey: mods.includes('shift'),
  metaKey: mods.includes('meta'),
});

test('letras y números con Ctrl o Alt son válidos', () => {
  assert.equal(key('KeyG', 'ctrl').accelerator, 'Ctrl+G');
  assert.equal(key('Digit1', 'alt').accelerator, 'Alt+1');
  assert.equal(key('KeyG', 'shift', 'ctrl').accelerator, 'Ctrl+Shift+G');
});

test('letras sin modificador, o solo con Shift, se rechazan', () => {
  assert.equal(key('KeyG').status, 'invalid');
  assert.equal(key('KeyG', 'shift').status, 'invalid');
  assert.match(key('KeyG').reason, /Ctrl o Alt/);
});

test('teclas F y numérico van sin modificador', () => {
  assert.equal(key('F6').accelerator, 'F6');
  assert.equal(key('F6', 'shift').accelerator, 'Shift+F6');
  assert.equal(key('Numpad4').accelerator, 'num4');
  assert.equal(key('NumpadAdd').accelerator, 'numadd');
  assert.equal(key('NumpadDecimal', 'ctrl').accelerator, 'Ctrl+numdec');
});

test('F12, Alt+F4 y Shift con el numérico se rechazan', () => {
  assert.match(key('F12', 'ctrl').reason, /F12/);
  assert.match(key('F4', 'alt').reason, /cierra/);
  assert.match(key('Numpad4', 'shift').reason, /Shift/);
});

test('un modificador solo queda incompleto y las teclas no admitidas se rechazan', () => {
  assert.equal(key('ControlLeft', 'ctrl').status, 'incomplete');
  assert.equal(key('Tab', 'alt').status, 'invalid');
  assert.equal(key('NumpadEnter').status, 'invalid');
  assert.equal(key('KeyG', 'meta', 'ctrl').status, 'invalid');
});

test('avisa cuando el atajo pisa AltGr o un atajo muy usado', () => {
  assert.match(key('KeyQ', 'ctrl', 'alt').warning, /AltGr/);
  assert.match(key('KeyC', 'ctrl').warning, /copiar/);
  assert.equal(key('Digit1', 'ctrl').warning, undefined);
  assert.equal(key('F6', 'ctrl', 'alt').warning, undefined);
});

test('isValidAccelerator acepta solo la forma que genera la app', () => {
  for (const ok of ['Ctrl+G', 'Ctrl+Alt+Shift+1', 'F6', 'num0', 'numdiv', 'Shift+F24', 'Alt+PageUp']) {
    assert.equal(isValidAccelerator(ok), true, ok);
  }
  for (const bad of ['G', 'Shift+G', 'F12', 'F25', 'Alt+F4', 'Shift+num1', 'Shift+Ctrl+G', 'Ctrl+', 'Ctrl+Tab', '', null, 7, 'Ctrl+Ctrl+G']) {
    assert.equal(isValidAccelerator(bad), false, String(bad));
  }
});

test('acceleratorLabel muestra nombres legibles', () => {
  assert.equal(acceleratorLabel('Ctrl+Shift+num4'), 'Ctrl + Shift + Num 4');
  assert.equal(acceleratorLabel('numadd'), 'Num +');
  assert.equal(acceleratorLabel('Alt+PageUp'), 'Alt + Re Pág');
});
