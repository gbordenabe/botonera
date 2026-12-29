import test from 'node:test';
import assert from 'node:assert/strict';
import { acceleratorLabel, fromKeyEvent, isValidAccelerator, takenReason } from '../../src/shared/accelerator.js';

const press = (mac) => (code, ...mods) => fromKeyEvent({
  code,
  ctrlKey: mods.includes('ctrl'),
  altKey: mods.includes('alt'),
  shiftKey: mods.includes('shift'),
  metaKey: mods.includes('meta'),
}, mac);
const key = press(false);
const macKey = press(true);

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
  assert.match(key('KeyG', 'meta', 'ctrl').reason, /Windows/);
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
  // Cmd existe solo en Mac.
  for (const cmd of ['Cmd+1', 'Cmd+Shift+0', 'Cmd+Ctrl+Alt+Shift+F6', 'Cmd+num4']) {
    assert.equal(isValidAccelerator(cmd, true), true, cmd);
    assert.equal(isValidAccelerator(cmd), false, cmd);
  }
  for (const bad of ['Shift+Cmd+1', 'Cmd', 'Cmd+Shift+num1', 'Meta+1']) assert.equal(isValidAccelerator(bad, true), false, bad);
});

test('acceleratorLabel muestra nombres legibles', () => {
  assert.equal(acceleratorLabel('Ctrl+Shift+num4'), 'Ctrl + Shift + Num 4');
  assert.equal(acceleratorLabel('numadd'), 'Num +');
  assert.equal(acceleratorLabel('Alt+PageUp'), 'Alt + Re Pág');
});

test('en Mac las teclas se llaman como en su teclado, y se puede usar Cmd', () => {
  assert.equal(acceleratorLabel('Ctrl+Alt+Shift+F7', true), 'Control + Option + Shift + F7');
  assert.equal(acceleratorLabel('Cmd+Shift+0', true), 'Cmd + Shift + 0');
  assert.equal(macKey('Digit1', 'ctrl', 'alt').accelerator, 'Ctrl+Alt+1');
  assert.equal(macKey('Digit0', 'shift', 'meta').accelerator, 'Cmd+Shift+0');
  assert.equal(macKey('MetaLeft', 'meta').status, 'incomplete');
});

test('en Mac ningún mensaje nombra teclas ni cosas de Windows', () => {
  const messages = [
    macKey('KeyG').reason,
    macKey('Tab', 'meta').reason,
    macKey('Numpad4', 'shift').reason,
    macKey('F12').reason,
    macKey('F4', 'alt').reason,
    macKey('KeyQ', 'alt').warning,
    macKey('KeyC', 'meta').warning,
    takenReason('Alt+1', true),
    takenReason('Ctrl+1', true),
  ];
  for (const message of messages) {
    assert.ok(message, messages.indexOf(message));
    assert.doesNotMatch(message, /Windows|AltGr|Ctrl|\bAlt\b|Bloq/);
  }
  assert.match(macKey('KeyG').reason, /Cmd, Control u Option/);
});

test('en Mac Option escribe símbolos: solo avisa cuando va sin Cmd ni Control', () => {
  assert.match(macKey('Digit2', 'alt').warning, /@/);
  assert.match(macKey('KeyQ', 'alt', 'shift').warning, /@/);
  assert.equal(macKey('KeyQ', 'ctrl', 'alt').warning, undefined);
  assert.equal(macKey('KeyQ', 'meta', 'alt').warning, undefined);
  assert.equal(macKey('KeyC', 'ctrl').warning, undefined);
});

test('en Mac avisa si le saca a los demás programas un atajo muy usado', () => {
  assert.match(macKey('KeyC', 'meta').warning, /Cmd \+ C.*copiar/);
  assert.match(macKey('KeyQ', 'meta').warning, /Cmd \+ Q.*cerrar/);
  assert.equal(macKey('KeyC', 'meta', 'shift').warning, undefined);
  assert.equal(macKey('Digit1', 'meta').warning, undefined);
});

test('en Mac avisa que las teclas F pueden necesitar fn', () => {
  assert.match(macKey('F6').warning, /fn/);
  assert.equal(key('F6').warning, undefined);
});

test('si el sistema no deja usar un atajo, en Mac sugiere otra tecla cuando iba solo con Option', () => {
  assert.equal(takenReason('Ctrl+1', false), 'Ese atajo lo tiene ocupado otro programa o Windows.');
  assert.match(takenReason('Alt+1', true), /Sumale Cmd o Control/);
  assert.match(takenReason('Alt+Shift+1', true), /Sumale Cmd o Control/);
  assert.doesNotMatch(takenReason('Ctrl+Alt+1', true), /Sumale/);
  assert.doesNotMatch(takenReason('Cmd+Alt+1', true), /Sumale/);
});
