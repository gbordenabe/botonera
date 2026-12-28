import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../../src/main/store.js';

const wav = { name: 'Gol', ext: 'wav', duration: 2, bytes: new Uint8Array([82, 73, 70, 70]) };

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'botonera-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('la primera vez arranca con un tablero vacío y sin avisos', (t) => {
  const store = openStore(tempDir(t));
  assert.equal(store.notice, null);
  assert.equal(store.state.boards.length, 1);
  assert.equal(store.state.activeBoardId, store.state.boards[0].id);
});

test('lo guardado sigue al reabrir, con el audio copiado adentro', (t) => {
  const dir = tempDir(t);
  const store = openStore(dir);
  const board = store.createBoard('Fútbol');
  const sound = store.addSound(board.id, wav);
  store.updateSound(sound.id, { color: 'verde', volume: 0.4 });
  store.setSoundShortcut(sound.id, 'Ctrl+1');
  store.updateSettings({ micVolume: 1.4, micMuted: true });

  const again = openStore(dir);
  assert.deepEqual(again.state, store.state);
  assert.equal(again.state.activeBoardId, board.id);
  assert.deepEqual([...again.readSound(sound.id)], [...wav.bytes]);
});

test('borrar un sonido o un tablero borra también sus audios', (t) => {
  const dir = tempDir(t);
  const store = openStore(dir);
  const board = store.createBoard('Memes');
  const first = store.addSound(board.id, wav);
  store.addSound(board.id, wav);
  const files = () => fs.readdirSync(path.join(dir, 'audio')).length;
  assert.equal(files(), 2);
  store.deleteSound(first.id);
  assert.equal(files(), 1);
  store.deleteBoard(board.id);
  assert.equal(files(), 0);
});

test('el último tablero no se puede borrar y borrar el abierto abre otro', (t) => {
  const store = openStore(tempDir(t));
  const [only] = store.state.boards;
  assert.throws(() => store.deleteBoard(only.id), /al menos un tablero/);
  const other = store.createBoard('Otro');
  store.deleteBoard(other.id);
  assert.equal(store.state.activeBoardId, only.id);
});

test('si el JSON está dañado usa el respaldo y avisa', (t) => {
  const dir = tempDir(t);
  const store = openStore(dir);
  store.createBoard('Uno');
  store.createBoard('Dos');
  fs.writeFileSync(path.join(dir, 'botonera.json'), '{"boards": [');
  const again = openStore(dir);
  assert.equal(again.notice, 'backup');
  assert.ok(again.state.boards.some((b) => b.name === 'Uno'));
  assert.equal(openStore(dir).notice, null);
});

test('si el JSON y el respaldo están dañados arranca de cero, avisa y conserva el dañado', (t) => {
  const dir = tempDir(t);
  openStore(dir).createBoard('Uno');
  fs.writeFileSync(path.join(dir, 'botonera.json'), 'nada');
  fs.writeFileSync(path.join(dir, 'botonera.json.bak'), 'nada');
  const again = openStore(dir);
  assert.equal(again.notice, 'reset');
  assert.equal(again.state.boards.length, 1);
  assert.ok(fs.readdirSync(dir).some((name) => name.startsWith('botonera.dañado')));
});

test('un archivo que no se puede leer no se da por dañado: falla y no toca nada', (t) => {
  const dir = tempDir(t);
  openStore(dir).createBoard('Uno');
  const file = path.join(dir, 'botonera.json');
  const before = fs.readdirSync(dir).sort();
  const locked = Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
  const read = t.mock.method(fs, 'readFileSync', () => { throw locked; });
  assert.throws(() => openStore(dir), /EBUSY/);
  read.mock.restore();
  assert.deepEqual(fs.readdirSync(dir).sort(), before);
  assert.ok(fs.readFileSync(file, 'utf8').includes('Uno'));
});

test('si no se puede guardar, avisa y no queda nada a medias', (t) => {
  const dir = tempDir(t);
  const store = openStore(dir);
  const board = store.createBoard('Memes');
  const before = structuredClone(store.state);
  const denied = Object.assign(new Error('EPERM'), { code: 'EPERM' });
  const rename = t.mock.method(fs, 'renameSync', () => { throw denied; });
  assert.throws(() => store.addSound(board.id, wav), /No pude guardar/);
  assert.throws(() => store.renameBoard(board.id, 'Otro'), /No pude guardar/);
  assert.throws(() => store.updateSettings({ micVolume: 0.2 }), /No pude guardar/);
  rename.mock.restore();
  assert.deepEqual(store.state, before);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'audio')), []);
  assert.deepEqual(openStore(dir).state, before);
});

test('un bloqueo pasajero al guardar se reintenta solo', (t) => {
  const dir = tempDir(t);
  const store = openStore(dir);
  const real = fs.renameSync;
  let failures = 2;
  const rename = t.mock.method(fs, 'renameSync', (...args) => {
    if (failures-- > 0) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
    return real(...args);
  });
  store.createBoard('Uno');
  rename.mock.restore();
  assert.ok(openStore(dir).state.boards.some((item) => item.name === 'Uno'));
});

test('ids inexistentes dan error', (t) => {
  const store = openStore(tempDir(t));
  const ghost = '11111111-1111-4111-8111-111111111111';
  assert.throws(() => store.addSound(ghost, wav));
  assert.throws(() => store.updateSound(ghost, {}));
  assert.throws(() => store.readSound(ghost));
  assert.throws(() => store.activateBoard(ghost));
});

test('atajo repetido: choca en el mismo tablero y con cortar todo, no entre tableros', (t) => {
  const store = openStore(tempDir(t));
  const a = store.createBoard('A');
  const one = store.addSound(a.id, wav);
  const two = store.addSound(a.id, { ...wav, name: 'Risas' });
  store.setSoundShortcut(one.id, 'Ctrl+1');
  assert.equal(store.shortcutOwner('Ctrl+1', two.id), 'Gol');
  assert.equal(store.shortcutOwner('Ctrl+1', one.id), null);
  assert.equal(store.shortcutOwner('Ctrl+Shift+F9', two.id), 'Cortar todo');
  const b = store.createBoard('B');
  const three = store.addSound(b.id, wav);
  assert.equal(store.shortcutOwner('Ctrl+1', three.id), null);
  assert.equal(store.shortcutOwner('Ctrl+1', 'stop'), 'Gol');
});
