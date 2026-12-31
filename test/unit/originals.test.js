import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../../src/main/store.js';

const FIXTURES = path.join(import.meta.dirname, '..', 'e2e', 'fixtures');
const GHOST = '11111111-1111-4111-8111-111111111111';
const wav = { name: 'Gol', ext: 'wav', duration: 2, bytes: new Uint8Array([82, 73, 70, 70]) };
const whole = { title: 'Partido', ext: 'mp3', bytes: new Uint8Array([1, 2, 3, 4, 5]) };

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'botonera-originales-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = openStore(dir);
  return {
    dir,
    store,
    board: store.state.boards[0].id,
    files: () => fs.readdirSync(path.join(dir, 'originales')).sort(),
    sounds: () => store.state.boards.flatMap((board) => board.sounds),
  };
}

const cut = (original, start = 1, end = 3) => ({ original, start, end });

test('el original queda guardado con el sonido, y sigue al reabrir', async (t) => {
  const { dir, store, board, files } = setup(t);
  const id = await store.keepOriginal({ ...whole, link: 'https://youtu.be/dQw4w9WgXcQ', video: 'youtube:dQw4w9WgXcQ', duration: 5 });
  store.addSound(board, { ...wav, cut: cut(id) });
  assert.deepEqual(files(), [`${id}.mp3`]);
  const again = openStore(dir);
  assert.deepEqual(again.state, store.state);
  assert.deepEqual(again.state.boards[0].sounds[0].cut, { original: id, start: 1, end: 3 });
  assert.deepEqual(again.state.originals, [{
    id, ext: 'mp3', title: 'Partido', link: 'https://youtu.be/dQw4w9WgXcQ', video: 'youtube:dQw4w9WgXcQ', duration: 5, convert: false, recorded: false,
  }]);
  const read = await again.readOriginal(id);
  assert.deepEqual({ ...read, bytes: [...read.bytes] }, { bytes: [1, 2, 3, 4, 5], ext: 'mp3', convert: false, offset: 0 });
});

test('se borra recién con el último sonido que salió de él', async (t) => {
  const { store, board, files } = setup(t);
  const id = await store.keepOriginal(whole);
  const other = store.createBoard('Otro');
  const [first, second] = [board, board].map((where) => store.addSound(where, { ...wav, cut: cut(id) }));
  store.addSound(other.id, { ...wav, cut: cut(id) });
  store.deleteSounds([first.id]);
  store.deleteBoard(other.id);
  assert.deepEqual(files(), [`${id}.mp3`]);
  store.deleteSounds([second.id]);
  assert.deepEqual(files(), []);
  assert.deepEqual(store.state.originals, []);
});

test('si no se guardó ningún sonido de él, soltarlo lo borra', async (t) => {
  const { store, board, files } = setup(t);
  const unused = await store.keepOriginal(whole);
  store.releaseOriginal(unused);
  assert.deepEqual(files(), []);
  await assert.rejects(store.readOriginal(unused), /ya no lo tengo/);

  const used = await store.keepOriginal(whole);
  store.addSound(board, { ...wav, cut: cut(used) });
  store.releaseOriginal(used);
  store.releaseOriginal(GHOST);
  assert.deepEqual(files(), [`${used}.mp3`]);
});

test('el mismo archivo agregado dos veces se guarda una sola', async (t) => {
  const { store, board, files } = setup(t);
  const first = await store.keepOriginal(whole);
  assert.equal(await store.keepOriginal({ ...whole, title: 'Con otro nombre' }), first, 'todavía sin sonidos');
  store.addSound(board, { ...wav, cut: cut(first) });
  assert.equal(await store.keepOriginal(whole), first);
  // Pesa lo mismo, pero es otro.
  assert.notEqual(await store.keepOriginal({ ...whole, bytes: new Uint8Array([1, 2, 3, 4, 6]) }), first);
  assert.equal(files().length, 2);
});

test('un sonido con un original que no existe se guarda igual, sin original', (t) => {
  const { store, board, sounds } = setup(t);
  store.addSound(board, { ...wav, cut: cut(GHOST) });
  assert.equal(sounds()[0].cut, null);
});

const recording = { title: 'Grabación 31-12-2026 22:23', bytes: new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]), duration: 90 };

test('una grabación queda guardada aunque no se haga ningún sonido, y sigue al reabrir', async (t) => {
  const { dir, store, board, files } = setup(t);
  const id = await store.keepRecording(recording);
  store.releaseUnused();
  store.releaseOriginal(id);
  store.renameBoard(board, 'Otro nombre');
  const again = openStore(dir);
  assert.deepEqual(files(), [`${id}.webm`]);
  assert.deepEqual(again.state.originals, [{
    id, ext: 'webm', title: recording.title, link: null, video: null, duration: 90, convert: true, recorded: true,
  }]);
  const read = await again.readOriginal(id);
  assert.deepEqual({ ...read, bytes: [...read.bytes] }, { bytes: [...recording.bytes], ext: 'webm', convert: true, offset: 0 });
});

test('una grabación queda hasta que se borra, aunque se borren todos sus sonidos', async (t) => {
  const { store, board, files, sounds } = setup(t);
  const id = await store.keepRecording(recording);
  const [first, second] = [0, 1].map(() => store.addSound(board, { ...wav, cut: cut(id) }));
  store.deleteSounds([first.id, second.id]);
  assert.deepEqual(files(), [`${id}.webm`]);
  store.addSound(board, { ...wav, cut: cut(id) });
  store.deleteOriginals([id]);
  assert.deepEqual(files(), []);
  assert.deepEqual(store.state.originals, []);
  assert.equal(sounds()[0].cut, null, 'el sonido sigue, sin original');
});

test('si la grabación no se puede guardar, avisa y no deja nada a medias', async (t) => {
  const { dir, store, files } = setup(t);
  // Una carpeta con el nombre del temporal: escribir los datos falla.
  fs.mkdirSync(path.join(dir, 'botonera.json.tmp'));
  await assert.rejects(store.keepRecording(recording), /No pude guardar/);
  assert.deepEqual(files(), []);
  assert.deepEqual(store.state.originals, []);
});

test('si no hay lugar para el original, avisa y no deja nada a medias', async (t) => {
  const { dir, store, board, files, sounds } = setup(t);
  const full = Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' });
  const write = t.mock.method(fs.promises, 'writeFile', async (file) => {
    fs.writeFileSync(file, 'a medias');
    throw full;
  });
  await assert.rejects(store.keepOriginal(whole), /No pude guardar/);
  write.mock.restore();
  assert.deepEqual(files(), []);
  store.addSound(board, wav);
  assert.equal(sounds().length, 1);
  assert.equal(openStore(dir).state.originals.length, 0);
});

test('al abrir se borran los que quedaron sueltos, y nada más', async (t) => {
  const { dir, store, board, files } = setup(t);
  const id = await store.keepOriginal(whole);
  store.addSound(board, { ...wav, cut: cut(id) });
  await store.keepOriginal({ ...whole, bytes: new Uint8Array([9]) });
  assert.equal(files().length, 2);
  openStore(dir);
  assert.deepEqual(files(), [`${id}.mp3`]);
});

test('si los datos se recuperaron de una copia no se borra ninguno, tampoco las veces siguientes', async (t) => {
  const { dir, store, board, files } = setup(t);
  const id = await store.keepOriginal(whole);
  store.addSound(board, { ...wav, cut: cut(id) });
  fs.writeFileSync(path.join(dir, 'botonera.json'), '{ roto');
  // La copia es de antes de agregar ese sonido.
  assert.equal(openStore(dir).notice, 'backup');
  assert.deepEqual(files(), [`${id}.mp3`]);
  assert.equal(openStore(dir).notice, null);
  assert.deepEqual(files(), [`${id}.mp3`]);
});

test('si alguien borró el archivo del original, el sonido sigue y queda sin original', async (t) => {
  const { dir, store, board } = setup(t);
  const id = await store.keepOriginal(whole);
  const { id: soundId } = store.addSound(board, { ...wav, cut: cut(id) });
  fs.rmSync(path.join(dir, 'originales', `${id}.mp3`));
  const again = openStore(dir);
  assert.deepEqual(again.state.originals, []);
  assert.equal(again.state.boards[0].sounds[0].cut, null);
  assert.equal(again.readSound(soundId).length, 4);
});

test('los datos de la 1.8.0 abren igual, y lo que no se entiende no se lleva al sonido', async (t) => {
  const { dir, store, board } = setup(t);
  const sound = store.addSound(board, wav);
  const file = path.join(dir, 'botonera.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  const old = structuredClone(saved);
  delete old.originals;
  delete old.boards[0].sounds[0].cut;
  fs.writeFileSync(file, JSON.stringify(old));
  assert.deepEqual(openStore(dir).state, store.state);
  for (const bad of ['x', { original: 5 }, { original: sound.id, start: 3, end: 1 }]) {
    saved.boards[0].sounds[0].cut = bad;
    saved.originals = [{ id: '../../x', ext: 'mp3' }, { id: GHOST, ext: '../a' }, null];
    fs.writeFileSync(file, JSON.stringify(saved));
    const { state } = openStore(dir);
    assert.equal(state.boards[0].sounds[0].cut, null);
    assert.deepEqual(state.originals, []);
  }
});

test('de un original larguísimo se lee solo el pedazo, y dice en qué segundo empieza', async (t) => {
  const { dir, store } = setup(t);
  // Dura 24 segundos en fragmentos de unos 2, pero dice que son más de 20 minutos.
  const file = path.join(dir, 'audio.m4a');
  fs.copyFileSync(path.join(FIXTURES, 'fragmentado.m4a'), file);
  const id = await store.keepOriginal({ title: 'Final', ext: 'm4a', duration: 8000, file });
  assert.equal(fs.existsSync(file), false, 'se muda, no se copia');
  const { bytes, offset } = await store.readOriginal(id, 9);
  assert.ok(offset > 6 && offset <= 9, String(offset));
  assert.ok(bytes.length < fs.statSync(path.join(FIXTURES, 'fragmentado.m4a')).size);
  assert.equal((await store.readOriginal(id, 0)).offset, 0);
});

test('encuentra lo que ya se bajó por el link o por el video', async (t) => {
  const { store, board } = setup(t);
  const bring = async (link, video) => {
    const id = await store.keepOriginal({ ...whole, bytes: new TextEncoder().encode(link), link, video });
    store.addSound(board, { ...wav, cut: cut(id) });
    return id;
  };
  const tube = await bring('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=43', 'youtube:dQw4w9WgXcQ');
  const tiktok = await bring('https://www.tiktok.com/@a/video/1', 'tiktok:1');
  const file = await store.keepOriginal(whole);
  store.addSound(board, { ...wav, cut: cut(file) });

  assert.equal(store.findOriginal({ link: 'https://youtu.be/dQw4w9WgXcQ?si=x' })?.id, tube);
  assert.equal(store.findOriginal({ link: 'https://www.tiktok.com/@a/video/1' })?.id, tiktok);
  assert.equal(store.findOriginal({ link: 'https://www.tiktok.com/@a/video/2' }), null);
  assert.equal(store.findOriginal({ link: 'https://vm.tiktok.com/abc', video: 'tiktok:1' })?.id, tiktok);
  assert.equal(store.findOriginal({ link: 'https://x.com/a/status/1', video: null }), null, 'un archivo no tiene link ni video');
});

const replacement = { ext: 'wav', duration: 4, bytes: new Uint8Array([9, 9, 9]), start: 0, end: 4 };

test('volver a recortar cambia solo el audio: conserva lugar, nombre, atajo y todo lo demás', async (t) => {
  const { dir, store, board, sounds, files } = setup(t);
  const id = await store.keepOriginal(whole);
  store.addSound(board, { ...wav, name: 'antes' });
  const old = store.addSound(board, { ...wav, cut: cut(id) });
  store.addSound(board, { ...wav, name: 'después' });
  store.updateSounds([old.id], { color: 'verde', volume: 0.4, favorite: true });
  store.setSoundShortcut(old.id, 'Ctrl+1');
  const [, before] = sounds();
  const newId = store.replaceAudio(old.id, replacement);
  const [, after] = sounds();
  assert.notEqual(newId, old.id);
  assert.deepEqual(after, { ...before, id: newId, file: `${newId}.wav`, duration: 4, cut: { original: id, start: 0, end: 4 } });
  assert.deepEqual([...store.readSound(newId)], [9, 9, 9]);
  assert.equal(fs.readdirSync(path.join(dir, 'audio')).length, 3, 'el audio de antes se borra');
  assert.deepEqual(files(), [`${id}.mp3`]);
  assert.deepEqual(openStore(dir).state, store.state);
});

test('si no tenía original, lo es el audio que tenía, y se puede volver atrás', async (t) => {
  const { store, board, sounds, files } = setup(t);
  const { id } = store.addSound(board, wav);
  store.replaceAudio(id, { ...replacement, duration: 1, start: 0.5, end: 1.5 });
  const [sound] = sounds();
  const [original] = store.state.originals;
  assert.deepEqual(sound.cut, { original: original.id, start: 0.5, end: 1.5 });
  assert.deepEqual(original, { id: original.id, ext: 'wav', title: 'Gol', link: null, video: null, duration: 2, convert: false, recorded: false });
  assert.deepEqual([...(await store.readOriginal(original.id)).bytes], [...wav.bytes]);
  store.replaceAudio(sound.id, { ...replacement, start: 0, end: 2 });
  assert.equal(files().length, 1, 'el original sigue siendo el mismo');
  assert.equal(sounds()[0].cut.original, original.id);
});

test('si no se puede guardar el recorte nuevo, queda el sonido de antes', async (t) => {
  const { dir, store, board, files } = setup(t);
  const { id } = store.addSound(board, wav);
  const before = structuredClone(store.state);
  const denied = Object.assign(new Error('EPERM'), { code: 'EPERM' });
  const rename = t.mock.method(fs, 'renameSync', () => { throw denied; });
  assert.throws(() => store.replaceAudio(id, replacement), /No pude guardar/);
  rename.mock.restore();
  assert.deepEqual(store.state, before);
  assert.deepEqual([...store.readSound(id)], [...wav.bytes]);
  assert.deepEqual(files(), []);
  assert.equal(fs.readdirSync(path.join(dir, 'audio')).length, 1);
  assert.throws(() => store.replaceAudio(GHOST, replacement), /ya no existe/);
});

test('borrar originales libera el lugar y deja los sonidos como están', async (t) => {
  const { dir, store, board, sounds, files } = setup(t);
  const [first, second] = [await store.keepOriginal(whole), await store.keepOriginal({ ...whole, bytes: new Uint8Array([7, 7]) })];
  const { id } = store.addSound(board, { ...wav, cut: cut(first) });
  store.addSound(board, { ...wav, cut: cut(second) });
  assert.deepEqual(store.originalSizes(), { [first]: 5, [second]: 2 });
  store.deleteOriginals([first]);
  assert.deepEqual(files(), [`${second}.mp3`]);
  assert.deepEqual(sounds().map((sound) => sound.cut?.original ?? null), [null, second]);
  assert.equal(store.readSound(id).length, 4);
  assert.deepEqual(openStore(dir).state, store.state);
});

test('los originales no van en lo que se exporta', async (t) => {
  const { store, board } = setup(t);
  store.addSound(board, { ...wav, cut: cut(await store.keepOriginal(whole)) });
  assert.deepEqual(Object.keys(store.soundsToExport(null)[0]).sort(), ['board', 'color', 'ext', 'name', 'path', 'shade', 'volume']);
});
