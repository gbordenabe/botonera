import test from 'node:test';
import assert from 'node:assert/strict';
import { createShortcuts } from '../../src/main/shortcuts.js';

/** Imita el registro de Windows: un atajo ocupado por otro programa no se puede registrar. */
function fakeSystem(taken = []) {
  const active = new Map();
  return {
    active,
    register(accelerator, callback) {
      if (taken.includes(accelerator) || active.has(accelerator)) return false;
      active.set(accelerator, callback);
      return true;
    },
    unregister: (accelerator) => active.delete(accelerator),
    unregisterAll: () => active.clear(),
  };
}

const state = (activeBoardId = 'a') => ({
  activeBoardId,
  boards: [
    { id: 'a', sounds: [{ id: 's1', shortcut: 'Ctrl+1' }, { id: 's2', shortcut: null }, { id: 's3', shortcut: 'F6' }] },
    { id: 'b', sounds: [{ id: 's4', shortcut: 'Ctrl+1' }] },
  ],
  settings: { stopShortcut: 'Ctrl+Shift+F9' },
});

test('registra solo los atajos del tablero abierto y el de cortar todo', () => {
  const system = fakeSystem();
  const fired = [];
  const shortcuts = createShortcuts(system, (id) => fired.push(id));
  shortcuts.apply(state('a'));
  assert.deepEqual([...system.active.keys()].sort(), ['Ctrl+1', 'Ctrl+Shift+F9', 'F6']);
  system.active.get('Ctrl+1')();
  shortcuts.apply(state('b'));
  assert.deepEqual([...system.active.keys()].sort(), ['Ctrl+1', 'Ctrl+Shift+F9']);
  system.active.get('Ctrl+1')();
  system.active.get('Ctrl+Shift+F9')();
  assert.deepEqual(fired, ['s1', 's4', 'stop']);
});

test('informa los atajos que otro programa tiene ocupados', () => {
  const shortcuts = createShortcuts(fakeSystem(['F6']), () => {});
  shortcuts.apply(state('a'));
  assert.deepEqual(shortcuts.busy(), ['F6']);
});

test('mientras está suspendido no hay ninguno activo y al volver se restauran', () => {
  const system = fakeSystem();
  const shortcuts = createShortcuts(system, () => {});
  shortcuts.apply(state('a'));
  shortcuts.suspend();
  assert.equal(system.active.size, 0);
  shortcuts.apply(state('b'));
  assert.equal(system.active.size, 0);
  shortcuts.resume();
  assert.deepEqual([...system.active.keys()].sort(), ['Ctrl+1', 'Ctrl+Shift+F9']);
});

test('isFree prueba el atajo sin dejarlo registrado', () => {
  const system = fakeSystem(['F7']);
  const shortcuts = createShortcuts(system, () => {});
  shortcuts.apply(state('a'));
  assert.equal(shortcuts.isFree('F7'), false);
  assert.equal(shortcuts.isFree('F8'), true);
  assert.equal(shortcuts.isFree('F6'), true);
  assert.deepEqual([...system.active.keys()].sort(), ['Ctrl+1', 'Ctrl+Shift+F9', 'F6']);
});

test('un registro que lanza una excepción cuenta como ocupado', () => {
  const system = { ...fakeSystem(), register() { throw new Error('inválido'); } };
  const shortcuts = createShortcuts(system, () => {});
  shortcuts.apply(state('b'));
  assert.deepEqual(shortcuts.busy().sort(), ['Ctrl+1', 'Ctrl+Shift+F9']);
});
