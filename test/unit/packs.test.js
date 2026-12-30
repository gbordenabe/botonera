import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { finished } from 'node:stream/promises';
import yazl from 'yazl';
import { openPack, packFileName, writePack } from '../../src/main/packs.js';
import { MAX_PACK_SOUND_BYTES } from '../../src/shared/limits.js';

const opened = [];

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'botonera-'));
  t.after(() => {
    // Windows no borra una carpeta con un archivo abierto adentro.
    for (const pack of opened.splice(0)) pack.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

/** Arma un .zip cualquiera. `patch` permite romper los bytes después, para imitar uno malicioso. */
async function zip(dir, entries, patch = (bytes) => bytes) {
  const file = path.join(dir, `${Object.keys(entries).length}-${Math.random()}.zip`);
  const pack = new yazl.ZipFile();
  for (const [name, content] of Object.entries(entries)) pack.addBuffer(Buffer.from(content), name);
  pack.end();
  await finished(pack.outputStream.pipe(fs.createWriteStream(file)));
  fs.writeFileSync(file, patch(fs.readFileSync(file)));
  return file;
}

/** Se cierra al terminar la prueba, antes de borrar su carpeta. */
async function open(t, file) {
  const pack = await openPack(file);
  opened.push(pack);
  return pack;
}

function exportable(dir, name, extra = {}) {
  const file = path.join(dir, `${Math.random()}.wav`);
  fs.writeFileSync(file, `RIFF${name}`);
  return { name, ext: 'wav', color: 'azul', shade: -0.3, volume: 0.5, board: 'Memes', path: file, ...extra };
}

test('lo exportado se vuelve a leer igual: audio, nombre, color, volumen y tablero', async (t) => {
  const dir = tempDir(t);
  const sounds = [exportable(dir, '¡Gol del Ñoño! 🎉'), exportable(dir, 'Risas', { board: 'Fútbol', color: 'rosa' })];
  const file = path.join(dir, 'audios.zip');
  const result = await writePack(file, sounds);
  assert.deepEqual(result, { saved: 2, missing: 0, bytes: fs.statSync(file).size });
  const pack = await open(t, file);
  assert.deepEqual(pack.sounds, sounds.map(({ path: _, ...sound }) => ({ ...sound, long: false })));
  for (const [index, sound] of sounds.entries()) assert.deepEqual(await pack.read(index), fs.readFileSync(sound.path));
});

test('el archivo se llama con la fecha y la hora en que se exporta', () => {
  assert.equal(packFileName(new Date(2026, 11, 29, 22, 23)), '29-12-2026-sonidos-botonera-22-23.zip');
  assert.equal(packFileName(new Date(2027, 0, 5, 9, 4)), '05-01-2027-sonidos-botonera-09-04.zip');
});

test('adentro, los nombres sirven para Windows y no se pisan', async (t) => {
  const dir = tempDir(t);
  const names = ['Gol', 'gol', 'a/b\\c:d?', '..', 'CON', 'Fin.'];
  const file = path.join(dir, 'audios.zip');
  await writePack(file, names.map((name) => exportable(dir, name, { board: '../Uno' })));
  const raw = fs.readFileSync(file).toString('utf8');
  for (const inside of ['Gol.wav', 'gol (2).wav', 'a_b_c_d_.wav', 'Sin nombre.wav', '_CON.wav', 'Fin.wav']) {
    assert.ok(raw.includes(`.._Uno/${inside}`), inside);
  }
  assert.deepEqual((await open(t, file)).sounds.map((sound) => sound.name), names);
});

test('al exportar, un audio que falta no frena al resto, y si falla no pisa el archivo anterior', async (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'audios.zip');
  const [good, gone] = [exportable(dir, 'Gol'), exportable(dir, 'Risas')];
  fs.rmSync(gone.path);
  assert.deepEqual((await writePack(file, [good, gone])).missing, 1);
  assert.equal((await open(t, file)).sounds.length, 1);
  await assert.rejects(writePack(path.join(dir, 'otro.zip'), [gone]), /falta el audio/);
  await assert.rejects(writePack(path.join(dir, 'no-existe', 'x.zip'), [good]), /No pude guardar/);
  const access = t.mock.method(fs.promises, 'access', async () => {});
  await assert.rejects(writePack(path.join(dir, 'otro.zip'), [good, gone]), /Se borró un sonido/);
  access.mock.restore();
  fs.mkdirSync(path.join(dir, 'ocupado.zip'));
  await assert.rejects(writePack(path.join(dir, 'ocupado.zip'), [good]), /No pude guardar/);
  assert.deepEqual(fs.readdirSync(dir).filter((name) => name.endsWith('.tmp')), []);
});

test('sirve un .zip cualquiera con audios, aunque no lo haya armado la app', async (t) => {
  const file = await zip(tempDir(t), {
    'Audios del grupo/Qué onda.MP3': 'ID3', 'Audios del grupo/notas.txt': 'x', 'suelto.wav': 'RIFF',
    '__MACOSX/._suelto.wav': 'x', 'Audios del grupo/.oculto.wav': 'x',
  });
  const { sounds } = await open(t, file);
  const plain = { color: null, shade: 0, volume: 1, board: null, long: false };
  assert.deepEqual(sounds, [{ name: 'Qué onda', ext: 'mp3', ...plain }, { name: 'suelto', ext: 'wav', ...plain }]);
});

test('sirve lo exportado aunque lo hayan descomprimido y vuelto a comprimir en una carpeta, con audios de más', async (t) => {
  const file = await zip(tempDir(t), {
    'Para Drive/botonera.json': JSON.stringify({ version: 1, sounds: [
      { file: 'Memes/Gol.wav', name: 'Gol del Diego', color: 'verde', volume: 0.3, board: 'Memes' },
      { file: 'Memes/borrado.wav', name: 'No está', color: 'verde', volume: 1, board: 'Memes' },
    ] }),
    'Para Drive/Memes/Gol.wav': 'RIFF',
    'Para Drive/nuevo.wav': 'RIFF',
  });
  assert.deepEqual((await open(t, file)).sounds.map(({ name, board, volume }) => [name, board, volume]),
    [['Gol del Diego', 'Memes', 0.3], ['nuevo', null, 1]]);
});

test('los datos raros de adentro se corrigen o se ignoran', async (t) => {
  const dir = tempDir(t);
  const audio = { 'a.wav': 'RIFF', 'b.wav': 'RIFF' };
  const odd = await zip(dir, { ...audio, 'botonera.json': JSON.stringify({ sounds: [
    { file: 'a.wav', name: 5, color: 'x', shade: 7, volume: 99, board: {} }, null, 7, { file: '__proto__' }, { file: 'b.wav', name: ' B  b ' },
  ] }) });
  assert.deepEqual((await open(t, odd)).sounds, [
    { name: 'a', ext: 'wav', color: null, shade: 0, volume: 1, board: null, long: false },
    { name: 'B b', ext: 'wav', color: null, shade: 0, volume: 1, board: null, long: false },
  ]);
  for (const json of ['{', 'null', '[]', '{"sounds": 5}']) {
    assert.equal((await open(t, await zip(dir, { ...audio, 'botonera.json': json }))).sounds.length, 2, json);
  }
});

test('los nombres con acentos del Explorador de Windows se leen bien', async (t) => {
  const file = await zip(tempDir(t), {
    'botonera.json': JSON.stringify({ sounds: [{ file: 'Xltimos/Yrbitro.wav', name: 'Árbitro', board: 'Últimos' }] }).replace('Xltimos/Yrbitro', 'Últimos/Árbitro'),
    'Xltimos/Yrbitro.wav': 'RIFF', 'Wndice Zpera.wav': 'RIFF',
  }, (bytes) => {
    // Como los escribe el Explorador: en cp850 y sin la marca de UTF-8.
    const text = bytes.toString('latin1').replaceAll('Xltimos/Yrbitro', '\xe9ltimos/\xb5rbitro').replaceAll('Wndice Zpera', '\xd6ndice \xe0pera');
    const patched = Buffer.from(text, 'latin1');
    const header = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
    for (let at = patched.indexOf(header); at !== -1; at = patched.indexOf(header, at + 1)) patched.writeUInt16LE(0, at + 8);
    return patched;
  });
  assert.deepEqual((await open(t, file)).sounds.map(({ name, board }) => [name, board]),
    [['Árbitro', 'Últimos'], ['Índice Ópera', null]]);
});

test('una ruta que intenta salir de la carpeta queda en un nombre común', async (t) => {
  const file = await zip(tempDir(t), { 'XX/XX/malo.wav': 'RIFF', 'QQ/abs.wav': 'RIFF' }, (bytes) => {
    const text = bytes.toString('latin1').replaceAll('XX/XX/', '../../').replaceAll('QQ/abs', 'C:/abs');
    return Buffer.from(text, 'latin1');
  });
  const pack = await open(t, file);
  assert.deepEqual(pack.sounds.map((sound) => sound.name), ['malo', 'abs']);
  assert.equal((await pack.read(0)).toString(), 'RIFF');
});

test('un audio enorme se marca como largo sin leerlo, y uno que miente su tamaño falla', async (t) => {
  const dir = tempDir(t);
  // Un minuto en la mejor calidad que existe: estéreo de 32 bits a 192 kHz.
  assert.ok(MAX_PACK_SOUND_BYTES > 60 * 192000 * 2 * 4);
  const big = await open(t, await zip(dir, { 'largo.wav': Buffer.alloc(MAX_PACK_SOUND_BYTES + 1), 'corto.wav': 'RIFF' }));
  assert.deepEqual(big.sounds.map((sound) => sound.long), [true, false]);
  await assert.rejects(big.read(0));
  const liar = await open(t, await zip(dir, { 'bomba.wav': Buffer.alloc(3e6), 'bien.wav': 'RIFF' }, (bytes) => {
    const central = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    bytes.writeUInt32LE(100, central + 24);
    return bytes;
  }));
  await assert.rejects(liar.read(0));
  assert.equal((await liar.read(1)).toString(), 'RIFF', 'uno dañado no frena al resto');
  const damaged = await open(t, await zip(dir, { 'mal.wav': 'RIFF' }, (bytes) => {
    bytes.writeUInt32LE(1, bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 16);
    return bytes;
  }));
  await assert.rejects(damaged.read(0), /dañado/);
});

test('lo que no se puede importar explica por qué', async (t) => {
  const dir = tempDir(t);
  const text = path.join(dir, 'texto.zip');
  fs.writeFileSync(text, 'esto no es un zip');
  await assert.rejects(openPack(text), /dañado o no es un \.zip/);
  await assert.rejects(openPack(await zip(dir, { 'notas.txt': 'x' })), /No tiene audios/);
  await assert.rejects(openPack(await zip(dir, { 'Carpeta/audios.zip': 'x', 'leeme.txt': 'x' })), /otros \.zip/);
  await assert.rejects(openPack(path.join(dir, 'no-existe.zip')), /No pude abrir/);
  const huge = Object.fromEntries(Array.from({ length: 170 }, (_, index) => [`${index}.wav`, 'x']));
  await assert.rejects(openPack(await zip(dir, huge, (bytes) => {
    const header = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
    for (let at = bytes.indexOf(header); at !== -1; at = bytes.indexOf(header, at + 1)) bytes.writeUInt32LE(MAX_PACK_SOUND_BYTES, at + 24);
    return bytes;
  })), /más de 4 GB/);
  const many = Object.fromEntries(Array.from({ length: 5001 }, (_, index) => [`${index}.wav`, 'x']));
  await assert.rejects(openPack(await zip(dir, many)), /más de 5000/);
});
