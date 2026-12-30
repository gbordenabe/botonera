// Los audios enteros de los que salen los sonidos: se guardan, se vuelven a recortar y se borran.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { openEditor } from './editor.js';
import { addFiles, fixture, launch, newProfile, pad, savedState, waitForPads } from './helpers.js';

const originals = (profile) => fs.readdirSync(path.join(profile, 'originales'));
const soundsOf = (profile) => savedState(profile).boards.flatMap((board) => board.sounds);
async function waitOriginals(page, profile, count) {
  for (let i = 0; i < 40 && originals(profile).length !== count; i += 1) await page.waitForTimeout(25);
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
