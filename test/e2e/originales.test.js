// Los audios enteros de los que salen los sonidos: se guardan, se vuelven a recortar y se borran.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assertCameFrom, openEditor } from './editor.js';
import {
  addFiles, closeSettings, fixture, hertzAt, inSettings, launch, newProfile, openSettings, pad, savedState, tempDir, waitForPads,
  writeLongVideo, writeLongWav,
} from './helpers.js';

const originals = (profile) => fs.readdirSync(path.join(profile, 'originales'));
const soundsOf = (profile) => savedState(profile).boards.flatMap((board) => board.sounds);
async function waitOriginals(page, profile, count) {
  for (let i = 0; i < 400 && originals(profile).length !== count; i += 1) await page.waitForTimeout(25);
  assert.equal(originals(profile).length, count);
}

test('al recortar un archivo queda guardado entero, una sola vez para todos sus tramos', async (t) => {
  const { page, profile, field, saveAll, problems } = await openEditor(t, 30);
  await field('start').fill('5');
  await field('end').fill('8');
  await page.click('#trim-dialog [data-add]');
  const sounds = (await saveAll(2)).map(({ sound }) => sound);
  const [original] = savedState(profile).originals;
  assert.equal(original.title, 'partido');
  assert.deepEqual(originals(profile), [`${original.id}.wav`]);
  assert.equal(fs.statSync(path.join(profile, 'originales', `${original.id}.wav`)).size, 44 + 30 * 48000 * 4);
  assert.deepEqual(sounds.map(({ cut }) => cut), [
    { original: original.id, start: 5, end: 8 }, { original: original.id, start: 8, end: 18 },
  ]);
  assert.deepEqual(problems, []);

  // Con el último sonido que salió de él, se va.
  for (const left of [1, 0]) {
    await pad(page, 'partido').first().getByText('Editar').click();
    await page.click('#sound-dialog [data-delete]');
    await page.click('#confirm-dialog button[value=ok]');
    await waitForPads(page, left);
    await waitOriginals(page, profile, left);
  }
});

test('un archivo que entra entero no se guarda dos veces, y cancelar no deja nada', async (t) => {
  const profile = newProfile(t);
  const { page } = await launch(t, profile);
  await addFiles(page, [fixture('bocina.wav')]);
  await addFiles(page, [fixture('risas.mp3'), fixture('grillo.ogg')]);
  await page.setInputFiles('#file-input', [fixture('gol.m4a')]);
  await page.waitForSelector('#trim-dialog[open]');
  await page.click('#trim-dialog [data-cancel]');
  await page.waitForFunction(() => document.querySelector('#add-sounds').textContent === 'Agregar sonidos');
  assert.deepEqual(originals(profile), []);
  assert.deepEqual(soundsOf(profile).map(({ cut }) => cut), [null, null, null]);
});

test('si el original no se puede guardar, el sonido queda igual y avisa', async (t) => {
  const { app, page, saveAll, field } = await openEditor(t, 20);
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('original:keep');
    ipcMain.handle('original:keep', async () => ({ ok: false, error: 'No hay lugar' }));
  });
  await field('end').fill('3');
  await page.click('#trim-dialog [data-add]');
  const sounds = await saveAll(2);
  assert.deepEqual(sounds.map(({ sound }) => sound.cut), [null, null]);
  const text = await page.textContent('#toasts');
  assert.match(text, /no pude guardar el audio original/);
  assert.equal(text.match(/no pude guardar/g).length, 1, 'avisa una sola vez');
});

const audioOf = (profile, sound) => fs.readFileSync(path.join(profile, 'audio', sound.file));
const field = (page, name) => page.locator(`#trim-dialog [name=${name}]`);
const range = async (page) => [await field(page, 'start').inputValue(), await field(page, 'end').inputValue()];

/** Abre «Recortar o alargar» desde Editar. */
async function recut(page, name) {
  await pad(page, name).getByText('Editar').click();
  await page.click('#sound-dialog [data-cut]');
  // Con 20 minutos de audio, un Mac Intel de GitHub muy cargado llegó a tardar más de 45 segundos.
  await page.waitForSelector('#trim-dialog[open]', { timeout: 150000 });
}

/** Cambia los bordes, guarda, y espera a que el sonido sea otro. */
async function save(page, profile, start, end) {
  const before = soundsOf(profile).map(({ id }) => id).join();
  await field(page, 'start').fill(String(start));
  await field(page, 'start').press('Enter');
  await field(page, 'end').fill(String(end));
  await field(page, 'end').press('Enter');
  await page.click('#trim-dialog button[value=ok]');
  for (let i = 0; i < 400 && soundsOf(profile).map(({ id }) => id).join() === before; i += 1) await page.waitForTimeout(25);
}

test('un sonido recortado se puede alargar, y conserva lugar, nombre, atajo y todo lo demás', async (t) => {
  const { app, page, profile, field: edit, save: saveNew, problems, close } = await openEditor(t, 30);
  await edit('start').fill('5');
  await edit('end').fill('8');
  await saveNew();
  await addFiles(page, [fixture('risas.mp3'), fixture('grillo.ogg')]);
  const { id } = soundsOf(profile)[0];
  await page.evaluate(async (soundId) => {
    await window.botonera.updateSounds([soundId], { name: 'gol', color: 'verde', volume: 0.5, favorite: true });
    await window.botonera.setShortcut(soundId, 'Ctrl+Alt+Shift+F7');
  }, id);
  await page.reload();
  await page.waitForSelector('html[data-ready]');
  const [before] = soundsOf(profile);

  await recut(page, 'gol');
  assert.deepEqual(await range(page), ['5,00', '8,00'], 'se ve el tramo que tiene ahora');
  assert.match(await page.textContent('#trim-dialog [data-intro]'), /«partido» dura 30,00 s/);
  for (const hidden of ['[data-add]', '.switch', '[name=name]', '[data-again]', '[data-range-list]']) {
    assert.equal(await page.locator(`#trim-dialog ${hidden}`).isVisible(), false, hidden);
  }
  assert.equal(await page.textContent('#trim-dialog h2'), 'Recortar o alargar');
  assert.equal(await page.textContent('#trim-dialog button[value=ok]'), 'Guardar cambios');
  await save(page, profile, 4, 12);
  const [after, ...others] = soundsOf(profile);
  assert.deepEqual(after, {
    ...before, id: after.id, file: `${after.id}.wav`, duration: 8, cut: { ...before.cut, start: 4, end: 12 },
  });
  assert.deepEqual(others.map(({ name }) => name), ['risas', 'grillo']);
  assertCameFrom(audioOf(profile, after), 4, 8);
  assert.equal(fs.readdirSync(path.join(profile, 'audio')).length, 3, 'el audio de antes no queda');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.key), `edit-${after.id}`);

  // El atajo hace sonar el nuevo.
  await app.evaluate(({ BrowserWindow }, target) => BrowserWindow.getAllWindows()[0].webContents.send('shortcut:fired', target), after.id);
  await page.waitForSelector('.pad.playing');
  assert.deepEqual(problems, []);
  await close();
  const again = await launch(t, profile);
  await waitForPads(again.page, 3);
  assert.deepEqual(await again.page.locator('.pad-name').allTextContents(), ['gol', 'risas', 'grillo']);
});

test('uno sin original se puede acortar y después volver atrás', async (t) => {
  const profile = newProfile(t);
  const file = path.join(tempDir(t), 'corto.wav');
  writeLongWav(file, 6);
  const { page, problems } = await launch(t, profile);
  await addFiles(page, [file, fixture('risas.mp3')]);
  await recut(page, 'corto');
  assert.deepEqual(await range(page), ['0,00', '6,00']);
  assert.match(await page.textContent('#trim-dialog [data-intro]'), /solo se puede acortar/);
  await save(page, profile, 1, 3);
  assertCameFrom(audioOf(profile, soundsOf(profile)[0]), 1, 2);
  assert.equal(originals(profile).length, 1);

  await recut(page, 'corto');
  assert.deepEqual(await range(page), ['1,00', '3,00']);
  assert.doesNotMatch(await page.textContent('#trim-dialog [data-intro]'), /solo se puede acortar/);
  await save(page, profile, 0, 6);
  assert.deepEqual(audioOf(profile, soundsOf(profile)[0]), fs.readFileSync(file));
  assert.deepEqual(problems, []);
});

test('cancelar, o guardar sin cambiar nada, deja el sonido igual', async (t) => {
  const { page, profile, field: edit, save: saveNew } = await openEditor(t, 20);
  await edit('end').fill('4');
  await saveNew();
  const before = savedState(profile);
  for (const button of ['[data-cancel]', 'button[value=ok]']) {
    await recut(page, 'partido');
    await page.click(`#trim-dialog ${button}`);
    await page.waitForTimeout(250);
    assert.deepEqual(savedState(profile), before, button);
  }
  // Lo próximo que se agregue vuelve a tener el editor de siempre.
  await page.setInputFiles('#file-input', [fixture('gol.m4a')]);
  await page.waitForSelector('#trim-dialog[open]');
  assert.equal(await page.textContent('#trim-dialog h2'), 'Recortar audio');
  for (const shown of ['[data-add]', '.switch', '[name=name]']) {
    assert.equal(await page.locator(`#trim-dialog ${shown}`).isVisible(), true, shown);
  }
  assert.equal(await page.textContent('#trim-dialog button[value=ok]'), 'Guardar sonido');
});

test('si está sonando se corta, y si estaba esperando suena el nuevo', async (t) => {
  const profile = newProfile(t);
  const dir = tempDir(t);
  const files = ['uno', 'dos'].map((name) => path.join(dir, `${name}.wav`));
  for (const file of files) writeLongWav(file, 9);
  const { page, problems } = await launch(t, profile);
  await addFiles(page, files);
  const playing = (name) => page.waitForFunction((expected) => (
    [...document.querySelectorAll('.pad.playing .pad-name')].map((node) => node.textContent).join() === expected
  ), name);
  const [uno, dos] = ['uno', 'dos'].map((name) => pad(page, name).locator('.pad-key'));
  await uno.click();
  await playing('uno');
  await dos.click({ button: 'right' });
  await recut(page, 'dos');
  await save(page, profile, 0, 1);
  assert.equal(await page.locator('#queue-line .chip').count(), 1, 'sigue esperando');
  await recut(page, 'uno');
  await save(page, profile, 0, 2);
  await playing('dos');
  await playing('');
  assert.deepEqual(problems, []);
});

test('de un video largo se abren los 20 minutos que rodean al tramo, y se alarga justo desde ahí', async (t) => {
  const profile = newProfile(t);
  const [id, original] = [randomUUID(), randomUUID()];
  for (const folder of ['audio', 'originales']) fs.mkdirSync(path.join(profile, folder));
  const period = writeLongVideo(path.join(profile, 'originales', `${original}.m4a`), 50);
  fs.copyFileSync(fixture('bocina.wav'), path.join(profile, 'audio', `${id}.wav`));
  const state = savedState(profile);
  // Dentro de la repetición 90, del segundo 3 al 5.
  const start = 90 * period + 3;
  state.boards[0].sounds = [{ id, name: 'relato', file: `${id}.wav`, duration: 2, cut: { original, start, end: start + 2 } }];
  state.originals = [{ id: original, ext: 'm4a', title: 'Final', duration: 3000 }];
  fs.writeFileSync(path.join(profile, 'botonera.json'), JSON.stringify(state));

  const { page, problems } = await launch(t, profile);
  await waitForPads(page, 1);
  await recut(page, 'relato');
  const [from] = (await range(page)).map((text) => {
    const [minutes, seconds] = text.split(':');
    return Number(minutes) * 60 + Number(seconds.replace(',', '.'));
  });
  assert.ok(Math.abs(from - 600) < 5, `el tramo queda en el medio: ${from}`);
  await save(page, profile, from.toFixed(2), (from + 4).toFixed(2));
  const [sound] = soundsOf(profile);
  assert.ok(Math.abs(sound.cut.start - start) < 0.02, `${sound.cut.start} en vez de ${start}`);
  assert.equal(sound.duration, 4);
  const wav = audioOf(profile, sound);
  for (const second of [0, 1, 2, 3]) {
    const expected = 300 + 100 * (3 + second);
    const hertz = hertzAt(wav, second + 0.25);
    assert.ok(Math.abs(hertz - expected) < 40, `segundo ${second}: ${hertz} Hz en vez de ${expected}`);
  }
  assert.deepEqual(problems, []);
});

test('liberar espacio muestra qué salió de cada original y borra solo los elegidos', async (t) => {
  const profile = newProfile(t);
  const dir = tempDir(t);
  const { page, problems } = await launch(t, profile);
  const empty = await inSettings(page, 'Espacio', (section) => section.textContent());
  assert.match(empty, /No hay nada para borrar/);
  for (const [name, seconds] of [['corta', 12], ['larga', 30], ['media', 20]]) {
    const file = path.join(dir, `${name}.wav`);
    writeLongWav(file, seconds);
    await page.setInputFiles('#file-input', [file]);
    await page.waitForSelector('#trim-dialog[open]', { timeout: 15000 });
    await field(page, 'end').fill('2');
    await field(page, 'end').press('Enter');
    await page.click('#trim-dialog button[value=ok]');
    await waitForPads(page, soundsOf(profile).length || 1);
    await page.waitForFunction((expected) => [...document.querySelectorAll('.pad-name')].some((node) => node.textContent === expected), name);
  }
  assert.equal(originals(profile).length, 3);

  await openSettings(page, 'Espacio');
  const rows = page.locator('#space-panel li');
  await rows.first().waitFor();
  assert.deepEqual(await rows.locator('strong').allTextContents(), ['larga', 'media', 'corta'], 'el más pesado primero');
  assert.match(await rows.first().textContent(), /archivo.*6 MB.*Mi tablero: larga/s);
  assert.match(await page.textContent('#space-total'), /ocupan 12 MB/);
  const confirm = page.locator('#space-panel button.danger');
  assert.equal(await confirm.isDisabled(), true);
  const all = page.getByLabel('Elegir todos');
  await all.check();
  assert.equal(await confirm.textContent(), 'Borrar 3 originales (12 MB)');
  await rows.nth(1).getByRole('checkbox').uncheck();
  assert.equal(await all.isChecked(), false);
  assert.equal(await confirm.textContent(), 'Borrar 2 originales (8 MB)');

  // Se avisa lo que se pierde, y se puede volver atrás.
  await confirm.click();
  await page.waitForSelector('#confirm-dialog[open]');
  assert.match(await page.textContent('#confirm-dialog p'), /siguen sonando igual.*no los vas a poder alargar/);
  await page.click('#confirm-dialog [data-cancel]');
  assert.equal(originals(profile).length, 3);
  await confirm.click();
  await page.click('#confirm-dialog button[value=ok]');
  await page.waitForFunction(() => document.querySelectorAll('#space-panel li').length === 1);
  assert.match(await page.textContent('#space-total'), /ocupan 4 MB/);
  assert.equal(originals(profile).length, 1);
  assert.deepEqual(soundsOf(profile).map(({ name, cut }) => [name, Boolean(cut)]), [['corta', false], ['larga', false], ['media', true]]);
  assert.match(await page.textContent('#toasts'), /Liberé 8 MB/);

  // Siguen sonando, y se pueden acortar.
  await closeSettings(page);
  await pad(page, 'larga').locator('.pad-key').click();
  await page.waitForSelector('.pad.playing');
  await recut(page, 'larga');
  assert.deepEqual(await range(page), ['0,00', '2,00']);
  assert.match(await page.textContent('#trim-dialog [data-intro]'), /solo se puede acortar/);
  await page.click('#trim-dialog [data-cancel]');

  await openSettings(page, 'Espacio');
  await all.check();
  await confirm.click();
  await page.click('#confirm-dialog button[value=ok]');
  await page.waitForFunction(() => /No hay nada para borrar/.test(document.querySelector('#space-total').textContent));
  assert.deepEqual(originals(profile), []);
  assert.deepEqual(problems, []);
});
