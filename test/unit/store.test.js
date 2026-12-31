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
  store.updateSounds([sound.id], { color: 'verde', volume: 0.4, favorite: true });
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
  store.deleteSounds([first.id]);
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
  assert.throws(() => store.updateSounds([ghost], {}));
  assert.throws(() => store.readSound(ghost));
  assert.throws(() => store.activateBoard(ghost));
});

test('atajo repetido: choca con cualquier tablero y con el de detener, no con un archivado', (t) => {
  const store = openStore(tempDir(t));
  const a = store.createBoard('A');
  const one = store.addSound(a.id, wav);
  store.setSoundShortcut(one.id, 'Ctrl+1');
  const b = store.createBoard('B');
  const two = store.addSound(b.id, { ...wav, name: 'Risas' });
  assert.equal(store.shortcutOwner('Ctrl+1', two.id), 'Gol');
  assert.equal(store.shortcutOwner('Ctrl+1', one.id), null);
  assert.equal(store.shortcutOwner('Ctrl+1', 'stop'), 'Gol');
  assert.equal(store.shortcutOwner(store.state.settings.stopShortcut, two.id), 'Detener audio actual');
  store.updateSounds([one.id], { archived: true });
  assert.equal(store.shortcutOwner('Ctrl+1', two.id), null);
  assert.equal(store.shortcutOwner('Ctrl+1', 'stop'), null);
});

test('la tecla de grabar viene vacía, se guarda, y no la puede usar nadie más', (t) => {
  const dir = tempDir(t);
  const store = openStore(dir);
  assert.equal(store.state.settings.recordShortcut, null);
  store.setCommandShortcut('record', 'Ctrl+Alt+R');
  const { id } = store.addSound(store.state.activeBoardId, wav);
  assert.equal(store.shortcutOwner('Ctrl+Alt+R', id), 'Empezar o terminar de grabar');
  assert.equal(store.shortcutOwner('Ctrl+Alt+R', 'stop'), 'Empezar o terminar de grabar');
  assert.equal(store.shortcutOwner('Ctrl+Alt+R', 'record'), null);
  assert.equal(store.shortcutOwner(store.state.settings.stopShortcut, 'record'), 'Detener audio actual');
  assert.equal(openStore(dir).state.settings.recordShortcut, 'Ctrl+Alt+R');
  store.setCommandShortcut('record', null);
  assert.equal(store.shortcutOwner('Ctrl+Alt+R', id), null);
});

test('al desarchivar se recupera el atajo, salvo que ya lo use otro', (t) => {
  const store = openStore(tempDir(t));
  const { id } = store.createBoard('A');
  const [one, two, three] = ['uno', 'dos', 'tres'].map((name) => store.addSound(id, { ...wav, name }));
  const shortcutOf = (sound) => store.state.boards.at(-1).sounds.find((item) => item.id === sound.id).shortcut;
  store.setSoundShortcut(one.id, 'Ctrl+1');
  store.setSoundShortcut(two.id, 'Ctrl+2');
  store.updateSounds([one.id, two.id], { archived: true });
  store.setSoundShortcut(three.id, 'Ctrl+1');
  store.updateSounds([one.id, two.id], { archived: false });
  assert.deepEqual([one, two, three].map(shortcutOf), [null, 'Ctrl+2', 'Ctrl+1']);

  store.updateSounds([two.id], { archived: true });
  store.setCommandShortcut('stop', 'Ctrl+2');
  store.updateSounds([two.id], { archived: false });
  assert.equal(shortcutOf(two), null);
});

test('los cambios y borrados de a varios se guardan juntos: o todos o ninguno', (t) => {
  const dir = tempDir(t);
  const store = openStore(dir);
  const { id } = store.createBoard('A');
  const all = ['uno', 'dos', 'tres'].map((name) => store.addSound(id, { ...wav, name }));
  const ids = all.map((sound) => sound.id);
  const sounds = () => store.state.boards.at(-1).sounds;
  const audios = () => fs.readdirSync(path.join(dir, 'audio')).length;
  const ghost = '11111111-1111-4111-8111-111111111111';

  const rename = t.mock.method(fs, 'renameSync', fs.renameSync);
  store.updateSounds(ids, { favorite: true });
  assert.equal(rename.mock.callCount(), 1);
  assert.deepEqual(sounds().map((sound) => sound.favorite), [true, true, true]);
  assert.throws(() => store.updateSounds([ids[0], ghost], { favorite: false }), /ya no existe/);
  assert.throws(() => store.deleteSounds([ids[0], ghost]), /ya no existe/);
  assert.equal(sounds()[0].favorite, true);
  assert.equal(audios(), 3);

  rename.mock.resetCalls();
  store.deleteSounds(ids.slice(0, 2));
  assert.equal(rename.mock.callCount(), 1);
  assert.deepEqual(sounds().map((sound) => sound.name), ['tres']);
  assert.equal(audios(), 1);
});

test('mover sonidos los pasa a otro tablero o los cambia de lugar, con todo lo suyo', (t) => {
  const dir = tempDir(t);
  const store = openStore(dir);
  const [from, to] = ['A', 'B'].map((name) => store.createBoard(name).id);
  const [one, two, three, four] = ['uno', 'dos', 'tres', 'cuatro'].map((name) => store.addSound(from, { ...wav, name }).id);
  const five = store.addSound(to, { ...wav, name: 'cinco' }).id;
  const names = (id) => store.state.boards.find((board) => board.id === id).sounds.map((sound) => sound.name).join(' ');
  store.updateSounds([three], { favorite: true, volume: 0.4, color: 'verde' });
  store.setSoundShortcut(three, 'Ctrl+3');
  const before = store.state.boards.at(-2).sounds[2];
  store.activateBoard(from);

  store.moveSounds([three], to);
  assert.deepEqual([names(from), names(to)], ['uno dos cuatro', 'cinco tres']);
  assert.deepEqual(store.state.boards.at(-1).sounds[1], before);
  assert.deepEqual([...store.readSound(three)], [...wav.bytes]);
  assert.equal(store.state.activeBoardId, from, 'sigue abierto el mismo');

  store.moveSounds([four, one], to, five);
  assert.deepEqual([names(from), names(to)], ['dos', 'cuatro uno cinco tres']);
  store.moveSounds([three], to, four);
  store.moveSounds([four], to);
  assert.equal(names(to), 'tres uno cinco cuatro');
  assert.deepEqual(openStore(dir).state, store.state);

  // O todos o ninguno.
  const ghost = '11111111-1111-4111-8111-111111111111';
  assert.throws(() => store.moveSounds([two, ghost], to), /ya no existe/);
  assert.throws(() => store.moveSounds([two], ghost), /tablero ya no existe/);
  assert.throws(() => store.moveSounds([two], to, ghost), /ya no existe/);
  assert.deepEqual([names(from), names(to)], ['dos', 'tres uno cinco cuatro']);
});

const audio = (text) => new Uint8Array(Buffer.from(`RIFF${text}`));

test('un audio repetido se reconoce por el contenido, con otro nombre, archivado o de antes de abrir', async (t) => {
  const dir = tempDir(t);
  const before = openStore(dir);
  const { id } = before.state.boards[0];
  const old = before.addSound(id, { ...wav, bytes: audio('viejo') });
  const store = openStore(dir);
  assert.equal(await store.hasAudio(audio('viejo')), true);
  assert.equal(await store.hasAudio(audio('nuevo')), false);
  const added = store.addSound(id, { ...wav, name: 'Otro nombre', bytes: audio('nuevo') });
  store.updateSounds([added.id], { archived: true });
  assert.equal(await store.hasAudio(audio('nuevo')), true);
  store.deleteSounds([added.id]);
  assert.equal(await store.hasAudio(audio('nuevo')), false);
  fs.rmSync(path.join(dir, 'audio', old.file));
  assert.equal(await openStore(dir).hasAudio(audio('viejo')), false, 'si falta el audio, se puede volver a importar');
});

test('lo importado va al tablero del mismo nombre, que se crea si falta, sin cambiar el que está abierto', (t) => {
  const dir = tempDir(t);
  const store = openStore(dir);
  const open = store.state.activeBoardId;
  const item = { ...wav, color: 'rosa', volume: 0.4 };
  store.importSound({ ...item, board: 'Memes', boardId: open });
  store.importSound({ ...item, board: 'Memes', boardId: open, name: 'Risas', color: null });
  store.importSound({ ...item, board: null, boardId: open, name: 'Suelto' });
  assert.deepEqual(store.state.boards.map((board) => [board.name, board.sounds.map((sound) => sound.name)]),
    [['Mi tablero', ['Suelto']], ['Memes', ['Gol', 'Risas']]]);
  const [first, second] = store.state.boards[1].sounds;
  assert.deepEqual([first.color, first.volume, first.shortcut, first.favorite], ['rosa', 0.4, null, false]);
  assert.equal(second.color, 'violeta', 'sin color toma el que sigue');
  assert.equal(store.state.activeBoardId, open);
  assert.deepEqual(openStore(dir).state, store.state);

  const rename = t.mock.method(fs, 'renameSync', () => { throw new Error('lleno'); });
  assert.throws(() => store.importSound({ ...item, board: 'Nuevo', boardId: open }), /No pude guardar/);
  rename.mock.restore();
  assert.equal(store.state.boards.length, 2);
  assert.equal(fs.readdirSync(path.join(dir, 'audio')).length, 3);
});

test('para exportar entrega todo menos lo archivado, o justo lo elegido', (t) => {
  const store = openStore(tempDir(t));
  const { id } = store.createBoard('Memes');
  const one = store.addSound(id, { ...wav, name: 'uno', color: 'azul', shade: -1 });
  const two = store.addSound(id, { ...wav, name: 'dos' });
  assert.deepEqual([two.color, two.shade], ['celeste', 0]);
  store.updateSounds([two.id], { archived: true });
  const [only, ...rest] = store.soundsToExport(null);
  assert.equal(rest.length, 0);
  assert.deepEqual([...fs.readFileSync(only.path)], [...wav.bytes]);
  assert.equal(only.path.includes(one.file), true);
  assert.deepEqual({ ...only, path: '' }, { name: 'uno', ext: 'wav', color: 'azul', shade: -1, volume: 1, board: 'Memes', path: '' });
  assert.deepEqual(store.soundsToExport([two.id]).map((sound) => sound.name), ['dos']);
});

test('un audio que otro programa tiene tomado no frena el borrado del resto', (t) => {
  const dir = tempDir(t);
  const store = openStore(dir);
  const { id } = store.createBoard('A');
  const sounds = ['uno', 'dos', 'tres', 'cuatro'].map((name) => store.addSound(id, { ...wav, name }));
  const audios = () => fs.readdirSync(path.join(dir, 'audio'));
  const real = fs.rmSync;
  const remove = t.mock.method(fs, 'rmSync', (file, options) => {
    if (file.endsWith(sounds[0].file) || file.endsWith(sounds[2].file)) throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
    return real(file, options);
  });
  store.deleteSounds([sounds[0].id, sounds[1].id]);
  assert.deepEqual(store.state.boards.at(-1).sounds.map((sound) => sound.name), ['tres', 'cuatro']);
  assert.ok(!audios().includes(sounds[1].file));
  store.deleteBoard(id);
  assert.equal(store.state.boards.length, 1);
  assert.deepEqual(audios().sort(), [sounds[0].file, sounds[2].file].sort());
  remove.mock.restore();
});

test('la pestaña abierta se recuerda, y Archivados se cierra sola al quedar vacía', (t) => {
  const dir = tempDir(t);
  const store = openStore(dir);
  const [board] = store.state.boards;
  assert.equal(store.state.view, 'board');
  const sound = store.addSound(board.id, wav);
  store.showView('favorites');
  assert.equal(openStore(dir).state.view, 'favorites');
  store.activateBoard(board.id);
  assert.equal(store.state.view, 'board');
  store.updateSounds([sound.id], { archived: true });
  store.showView('archive');
  assert.equal(store.state.view, 'archive');
  store.updateSounds([sound.id], { archived: false });
  assert.equal(store.state.view, 'board');
  store.showView('favorites');
  store.createBoard('Otro');
  assert.equal(store.state.view, 'board');
});
