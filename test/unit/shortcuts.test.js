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

const state = ({ archived = false } = {}) => ({
  activeBoardId: 'a',
  boards: [
    { id: 'a', sounds: [{ id: 's1', shortcut: 'Ctrl+1' }, { id: 's2', shortcut: null }] },
    { id: 'b', sounds: [{ id: 's3', shortcut: 'F6', archived }] },
  ],
  settings: { stopShortcut: 'Ctrl+Shift+F9' },
});

test('la tecla de grabar se registra solo si eligieron una', () => {
  const system = fakeSystem();
  const fired = [];
  const shortcuts = createShortcuts(system, (id) => fired.push(id));
  const chosen = state();
  chosen.settings.recordShortcut = 'Ctrl+Alt+R';
  shortcuts.apply(chosen);
  system.active.get('Ctrl+Alt+R')();
  assert.deepEqual(fired, ['record']);
  chosen.settings.recordShortcut = null;
  shortcuts.apply(chosen);
  assert.deepEqual([...system.active.keys()].sort(), ['Ctrl+1', 'Ctrl+Shift+F9', 'F6']);
});

test('registra los atajos de todos los tableros y el de detener, menos los archivados', () => {
  const system = fakeSystem();
  const fired = [];
  const shortcuts = createShortcuts(system, (id) => fired.push(id));
  shortcuts.apply(state());
  assert.deepEqual([...system.active.keys()].sort(), ['Ctrl+1', 'Ctrl+Shift+F9', 'F6']);
  for (const accelerator of ['Ctrl+1', 'F6', 'Ctrl+Shift+F9']) system.active.get(accelerator)();
  assert.deepEqual(fired, ['s1', 's3', 'stop']);
  shortcuts.apply(state({ archived: true }));
  assert.deepEqual([...system.active.keys()].sort(), ['Ctrl+1', 'Ctrl+Shift+F9']);
});

test('informa los atajos que otro programa tiene ocupados', () => {
  const shortcuts = createShortcuts(fakeSystem(['F6']), () => {});
  shortcuts.apply(state());
  assert.deepEqual(shortcuts.busy(), ['F6']);
});

test('mientras está suspendido no hay ninguno activo y al volver se restauran', () => {
  const system = fakeSystem();
  const shortcuts = createShortcuts(system, () => {});
  shortcuts.apply(state());
  shortcuts.suspend();
  assert.equal(system.active.size, 0);
  shortcuts.apply(state({ archived: true }));
  assert.equal(system.active.size, 0);
  shortcuts.resume();
  assert.deepEqual([...system.active.keys()].sort(), ['Ctrl+1', 'Ctrl+Shift+F9']);
});

test('isFree prueba el atajo sin dejarlo registrado', () => {
  const system = fakeSystem(['F7']);
  const shortcuts = createShortcuts(system, () => {});
  shortcuts.apply(state());
  assert.equal(shortcuts.isFree('F7'), false);
  assert.equal(shortcuts.isFree('F8'), true);
  assert.equal(shortcuts.isFree('F6'), true);
  assert.deepEqual([...system.active.keys()].sort(), ['Ctrl+1', 'Ctrl+Shift+F9', 'F6']);
});

test('un registro que lanza una excepción cuenta como ocupado', () => {
  const system = { ...fakeSystem(), register() { throw new Error('inválido'); } };
  const shortcuts = createShortcuts(system, () => {});
  shortcuts.apply(state({ archived: true }));
  assert.deepEqual(shortcuts.busy().sort(), ['Ctrl+1', 'Ctrl+Shift+F9']);
});
