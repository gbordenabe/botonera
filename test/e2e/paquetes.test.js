// Exportar e importar sonidos en un .zip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { finished } from 'node:stream/promises';
import yazl from 'yazl';
import {
  FIXTURES, addFiles, fixture, inSettings, launch, newBoard, newProfile, pad, savedState, tempDir, waitForPads, writeLongWav,
} from './helpers.js';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
/** Cada tablero con sus sonidos y la huella de cada audio guardado. */
const contents = (profile) => savedState(profile).boards.map((board) => [
  board.name,
  board.sounds.map(({ name, color, shade, volume, file }) => [name, color, shade, volume, hash(path.join(profile, 'audio', file))]),
]);
/** Reemplaza la ventana de guardar del sistema. Sin ruta es como cancelar. */
const saveTo = (app, file) => app.evaluate(({ dialog }, filePath) => {
  dialog.showSaveDialog = async () => ({ canceled: !filePath, filePath });
}, file);

async function zip(file, entries) {
  const pack = new yazl.ZipFile();
  for (const [name, content] of Object.entries(entries)) pack.addBuffer(content, name);
  pack.end();
  await finished(pack.outputStream.pipe(fs.createWriteStream(file)));
  return file;
}

/** Un mp3 de 9 s sin nada que diga cuánto dura: arranca liviano, y por eso parece que dura más de un minuto. */
function variableMp3() {
  const frame = (index, kbps) => {
    const bytes = Buffer.alloc(Math.floor((144000 * kbps) / 48000));
    bytes.set([0xff, 0xfb, (index << 4) | 0x04, 0xc0]);
    return bytes;
  };
  return Buffer.concat([...Array(80).fill(frame(1, 32)), ...Array(300).fill(frame(14, 320))]);
}

const lastToast = (page, text) => page.waitForFunction(
  (expected) => [...document.querySelectorAll('.toast')].some((item) => item.textContent.includes(expected)), text, { timeout: 20000 },
);
async function importZip(page, files, expected) {
  await page.setInputFiles('#pack-input', files);
  await lastToast(page, expected);
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((item) => item.remove()));
}

test('exportar todo e importarlo en otra computadora deja los mismos audios, y repetirlo no agrega nada', async (t) => {
  const file = path.join(tempDir(t), 'Audios.zip');
  const origin = newProfile(t);
  const first = await launch(t, origin);
  await addFiles(first.page, FIXTURES.map(fixture));
  await newBoard(first.page, 'Fútbol');
  // Como la primera parte de un audio dividido: más clara que su color.
  await first.page.evaluate(([board, bytes]) => window.botonera.addSound(board, {
    name: 'gol', ext: 'm4a', duration: 1, bytes: Uint8Array.from(bytes), color: 'rosa', shade: -1,
  }), [savedState(origin).activeBoardId, [...fs.readFileSync(fixture('gol.m4a'))]]);
  const [{ sounds: [bocina, risas, grillo] }, { sounds: [gol] }] = savedState(origin).boards;
  assert.equal(gol.shade, -1);
  await first.page.evaluate(async ([changed, archived, shortcut, repeated]) => {
    await window.botonera.updateSounds([changed], { name: '¡Qué bocinazo! 🎺', color: 'verde', volume: 0.4, favorite: true });
    await window.botonera.updateSounds([archived], { archived: true });
    await window.botonera.setShortcut(shortcut, 'Ctrl+Alt+Shift+F6');
    await window.botonera.deleteSounds([repeated]);
  }, [bocina.id, risas.id, grillo.id, savedState(origin).boards[0].sounds[3].id]);
  await saveTo(first.app, file);
  await inSettings(first.page, 'Importar y exportar', () => first.page.click('#export-all'));
  await lastToast(first.page, 'Guardé 4 sonidos en «Audios.zip»');
  assert.deepEqual(first.problems, []);
  const sent = contents(origin).map(([name, sounds]) => [name, sounds.filter(([sound]) => sound !== 'risas')]);
  await first.close();

  const target = newProfile(t);
  const { page, problems } = await launch(t, target);
  await importZip(page, [file], 'Agregué 4 sonidos.');
  await waitForPads(page, 3);
  assert.deepEqual(contents(target), sent);
  assert.ok(savedState(target).boards.flatMap((board) => board.sounds)
    .every((sound) => sound.shortcut === null && !sound.favorite && !sound.archived));
  assert.equal(gol.name, 'gol');
  await pad(page, 'bocinazo').locator('.pad-key').click();
  await page.waitForSelector('.pad.playing');

  await importZip(page, [file, file], 'No había nada nuevo: ya tenías los 8 sonidos.');
  assert.deepEqual(contents(target), sent);
  assert.deepEqual(problems, []);
});

test('exportar lo elegido lleva solo eso, y cancelar no hace nada ni pierde lo elegido', async (t) => {
  const dir = tempDir(t);
  const { app, page } = await launch(t, newProfile(t));
  await saveTo(app, path.join(dir, 'nada.zip'));
  await inSettings(page, 'Importar y exportar', () => page.click('#export-all'));
  await lastToast(page, 'Todavía no hay sonidos para exportar');
  await addFiles(page, [fixture('bocina.wav'), fixture('risas.mp3'), fixture('grillo.ogg')]);
  for (const name of ['bocina', 'grillo']) await pad(page, name).locator('.pad-key').click({ modifiers: ['ControlOrMeta'] });
  await saveTo(app, '');
  await button(page, 'Exportar').click();
  await page.waitForTimeout(200);
  assert.equal(await page.textContent('#selection-count'), '2 elegidos');
  assert.deepEqual(fs.readdirSync(dir), []);
  await saveTo(app, path.join(dir, 'dos.zip'));
  await button(page, 'Exportar').click();
  await lastToast(page, 'Guardé 2 sonidos en «dos.zip»');
  assert.equal(await page.locator('#selection-bar').isVisible(), false);
  const other = newProfile(t);
  const second = await launch(t, other);
  await importZip(second.page, [path.join(dir, 'dos.zip')], 'Agregué 2 sonidos.');
  assert.deepEqual(savedState(other).boards[0].sounds.map((sound) => sound.name), ['bocina', 'grillo']);
});

test('mientras exporta se puede seguir eligiendo, y un doble clic no exporta dos veces', async (t) => {
  const dir = tempDir(t);
  const { app, page } = await launch(t, newProfile(t));
  await addFiles(page, [fixture('bocina.wav'), fixture('risas.mp3'), fixture('grillo.ogg')]);
  await app.evaluate(({ dialog }, filePath) => {
    global.asked = 0;
    dialog.showSaveDialog = async (_window, { defaultPath }) => {
      global.asked += 1;
      global.suggested = defaultPath;
      await new Promise((resolve) => setTimeout(resolve, 700));
      return { canceled: false, filePath };
    };
  }, path.join(dir, 'uno.zip'));
  await pad(page, 'bocina').locator('.pad-key').click({ modifiers: ['ControlOrMeta'] });
  await page.evaluate(() => {
    const exportButton = document.querySelector('[data-bulk=export]');
    exportButton.click();
    exportButton.click();
  });
  assert.equal(await page.isDisabled('[data-bulk=remove]'), true);
  await pad(page, 'risas').locator('.pad-key').click();
  await lastToast(page, 'Guardé 1 sonido en «uno.zip»');
  assert.equal(await app.evaluate(() => global.asked), 1);
  assert.match(await app.evaluate(() => global.suggested), /^\d\d-\d\d-20\d\d-sonidos-botonera-\d\d-\d\d\.zip$/);
  assert.equal(await page.textContent('#selection-count'), '2 elegidos', 'lo que se eligió después sigue elegido');
  assert.equal(await page.isDisabled('[data-bulk=remove]'), false);
});

test('mientras importa se puede seguir usando la app: no se mueve la lista ni se pierden clics', async (t) => {
  const dir = tempDir(t);
  const { app, page } = await launch(t, newProfile(t), {
    init: () => {
      const { decodeAudioData } = BaseAudioContext.prototype;
      BaseAudioContext.prototype.decodeAudioData = async function slow(bytes) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        return decodeAudioData.call(this, bytes);
      };
    },
  });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(820, 600));
  await newBoard(page, 'Otro');
  await addFiles(page, [fixture('risas.mp3'), fixture('bocina.wav'), fixture('gol.m4a'), fixture('grillo.ogg')]);
  const entries = {};
  for (let index = 0; index < 18; index += 1) {
    writeLongWav(path.join(dir, 'a.wav'), 0.5 + index / 100);
    entries[`${index}.wav`] = fs.readFileSync(path.join(dir, 'a.wav'));
  }
  const file = await zip(path.join(dir, 'muchos.zip'), entries);
  await page.setInputFiles('#pack-input', [file]);
  await page.waitForFunction(() => document.querySelector('#notices').textContent.includes('Importando 2 de 18…'));
  assert.equal(await page.isDisabled('#delete-board'), true);
  assert.equal(await page.isDisabled('#rename-board'), true);

  // Se toca el primero, que queda con el foco, y se baja a buscar otro.
  await pad(page, 'risas').locator('.pad-key').click();
  const pads = await page.locator('.pad').count();
  const top = await page.evaluate(() => {
    const board = document.querySelector('#board');
    board.scrollTo(0, 150);
    return board.scrollTop;
  });
  assert.ok(top > 100, String(top));
  await page.waitForFunction((before) => document.querySelectorAll('.pad').length > before, pads);
  assert.ok(await page.evaluate(() => document.querySelector('#board').scrollTop) >= top);

  // Apretar y soltar despacio, con un redibujo de por medio.
  await page.click('#stop-all');
  await page.evaluate(() => document.querySelector('#board').scrollTo(0, 0));
  const { x, y } = await pad(page, 'bocina').locator('.pad-key').boundingBox();
  await page.mouse.move(x + 20, y + 20);
  await page.mouse.down();
  await page.waitForTimeout(1300);
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('.pad.playing .pad-name')?.textContent === 'bocina', null, { timeout: 1500 });
  await lastToast(page, 'Agregué 18 sonidos.');
  await waitForPads(page, 22);
  assert.equal(await page.locator('.notice', { hasText: 'Importando' }).count(), 0);
  assert.equal(await page.isDisabled('#delete-board'), false);
});

test('un .zip cualquiera: agrega lo que sirve y cuenta repetidos, largos y dañados', async (t) => {
  const dir = tempDir(t);
  const profile = newProfile(t);
  const { page, problems } = await launch(t, profile);
  await addFiles(page, [fixture('bocina.wav')]);
  await newBoard(page, 'Último');
  writeLongWav(path.join(dir, 'largo.wav'), 62);
  writeLongWav(path.join(dir, 'justo.wav'), 60);
  const read = (name) => fs.readFileSync(name);
  const file = await zip(path.join(dir, 'Audios-2026.zip'), {
    'Audios/Qué golazo, Ñoño.m4a': read(fixture('gol.m4a')),
    'Audios/la misma bocina.wav': read(fixture('bocina.wav')),
    'Audios/largo.wav': read(path.join(dir, 'largo.wav')),
    'Audios/justo.wav': read(path.join(dir, 'justo.wav')),
    'Audios/variable.mp3': variableMp3(),
    'Audios/roto.mp3': Buffer.from('esto no es un audio'),
    'Audios/leeme.txt': Buffer.from('hola'),
  });
  await importZip(page, [file],
    'Agregué 3 sonidos. 1 ya lo tenías. 1 dura más de 1 minuto: agregalo suelto para recortarlo. 1 no se pudo leer.');
  assert.deepEqual(savedState(profile).boards.map((board) => board.sounds.map((sound) => sound.name)),
    [['bocina'], ['Qué golazo, Ñoño', 'justo', 'variable']]);
  assert.equal(await page.locator('dialog[open]').count(), 0, 'no abre el editor');
  assert.equal(await page.isDisabled('#import-packs'), false);

  const broken = path.join(dir, 'roto.zip');
  fs.writeFileSync(broken, 'x');
  await page.setInputFiles('#pack-input', [broken]);
  await lastToast(page, '«roto.zip»: Está dañado o no es un .zip.');
  assert.deepEqual(problems, []);
});

test('se puede arrastrar un .zip junto con audios sueltos, y lo que suena sigue sonando', async (t) => {
  const dir = tempDir(t);
  const profile = newProfile(t);
  const { page } = await launch(t, profile);
  await addFiles(page, [fixture('bocina.wav')]);
  const file = await zip(path.join(dir, 'grupo.zip'), { 'risas.mp3': fs.readFileSync(fixture('risas.mp3')) });
  await pad(page, 'bocina').locator('.pad-key').click();
  const session = await page.context().newCDPSession(page);
  const { x, y } = await page.locator('#board').boundingBox();
  const data = { items: [], files: [file, fixture('gol.m4a')], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop']) {
    await session.send('Input.dispatchDragEvent', { type, x: x + 60, y: y + 200, data });
  }
  await page.waitForSelector('#trim-dialog[open]', { timeout: 15000 });
  await page.click('#trim-dialog button[value=ok]');
  await waitForPads(page, 3);
  assert.equal(await page.locator('.pad.playing').count(), 1);
  assert.deepEqual(savedState(profile).boards[0].sounds.map((sound) => sound.name).sort(), ['bocina', 'gol', 'risas']);
});

test('la ventana no puede abrir una ruta cualquiera ni guardar sin un .zip abierto', async (t) => {
  const profile = newProfile(t);
  const { page } = await launch(t, profile);
  const before = savedState(profile);
  const results = await page.evaluate(async (board) => {
    const api = window.botonera;
    const attempts = [
      () => api.openPack('C:/Windows/win.ini'),
      () => api.openPack(new File(['x'], 'x.zip')),
      () => api.readPackSound(0),
      () => api.addPackSound(0, board, { name: 'x', ext: 'mp3', duration: 1, bytes: Uint8Array.from([0xff, 0xfb, 0x90, 0, 0, 0, 0, 0, 0, 0]) }),
      () => api.exportPack(['../x']),
    ];
    const list = [];
    for (const attempt of attempts) list.push(await Promise.resolve().then(attempt).then(() => 'aceptado', (error) => error.message));
    return list;
  }, before.activeBoardId);
  assert.ok(results.every((message) => message !== 'aceptado' && !/not a function/.test(message)), results.join(' | '));
  assert.deepEqual(savedState(profile), before);
});
