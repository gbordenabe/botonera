// La cola: el clic derecho y la línea donde se ve lo que espera.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { addFiles, fixture, launch, newProfile, pad, tempDir, waitForPads, writeLongWav } from './helpers.js';

const key = (page, name) => pad(page, name).locator('.pad-key');
const rightClick = (page, name) => key(page, name).click({ button: 'right' });
const chip = (page, name) => page.locator('#queue-line .chip', { hasText: name });
const playingNames = (page) => page.locator('.pad.playing .pad-name').allTextContents();
const waitPlaying = (page, names) => page.waitForFunction((expected) => (
  [...document.querySelectorAll('.pad.playing .pad-name')].map((node) => node.textContent).join() === expected
), names);
/** Lo que dice la línea, en orden: «1 risas, 2 gol». Vacía si no se ve. */
const line = (page) => page.evaluate(() => {
  if (!document.querySelector('#queue-line').checkVisibility()) return '';
  return [...document.querySelectorAll('#queue-line .chip')]
    .map((node) => `${node.querySelector('.chip-turn').textContent} ${node.querySelector('.chip-name').textContent}`).join(', ');
});
const waitLine = async (page, expected) => {
  for (let i = 0; i < 40 && await line(page) !== expected; i += 1) await page.waitForTimeout(25);
  assert.equal(await line(page), expected);
};

/** Lleva un turno, con el mouse apretado, hasta ese punto. El arrastre arranca recién con los primeros pasos. */
async function dragChip(page, name, x, y) {
  await chip(page, name).hover();
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 6 });
  await page.mouse.move(x + 1, y);
}

/** «largo» dura 9 segundos: alcanza para armar la cola mientras suena. Los demás son cortos. */
async function openWithSounds(t) {
  const long = path.join(tempDir(t), 'largo.wav');
  writeLongWav(long, 9);
  const session = await launch(t, newProfile(t));
  await addFiles(session.page, [long, fixture('bocina.wav'), fixture('risas.mp3'), fixture('grillo.ogg')]);
  return session;
}

test('clic derecho: suena si no hay nada, espera si suena otro, y para al que está sonando', async (t) => {
  const { page, problems } = await openWithSounds(t);
  assert.equal(await page.getAttribute('#queue', 'aria-pressed'), 'false', 'anda con la cola apagada');
  await rightClick(page, 'largo');
  await waitPlaying(page, 'largo');
  await rightClick(page, 'bocina');
  await rightClick(page, 'risas');
  await waitLine(page, '1 bocina, 2 risas');
  assert.deepEqual(await playingNames(page), ['largo'], 'los demás esperan');

  await rightClick(page, 'largo');
  await waitPlaying(page, 'bocina');
  await waitLine(page, '1 risas');
  await waitPlaying(page, 'risas');
  assert.equal(await line(page), '', 'sin nadie esperando no se ve');

  // El clic de siempre sigue sonando encima, y clic derecho corta solo ese.
  await page.click('#stop-all');
  await key(page, 'largo').click();
  await key(page, 'bocina').click();
  await waitPlaying(page, 'largo,bocina');
  await rightClick(page, 'largo');
  await waitPlaying(page, 'bocina');

  // Uno que se escucha solo yo también se para.
  await page.click('#stop-all');
  await pad(page, 'largo').getByText('Solo yo').click();
  await waitPlaying(page, 'largo');
  await rightClick(page, 'largo');
  await waitPlaying(page, '');
  assert.deepEqual(problems, []);
});

test('mientras se eligen varios, el clic derecho no hace nada', async (t) => {
  const { page } = await openWithSounds(t);
  await page.click('#select');
  await rightClick(page, 'bocina');
  await page.waitForTimeout(200);
  assert.deepEqual(await playingNames(page), []);
  assert.equal(await page.textContent('#selection-count'), '0 elegidos');
});

test('de la línea se saca uno solo, se vacía sin cortar lo que suena, y los sonidos no se mueven de lugar', async (t) => {
  const { page } = await openWithSounds(t);
  await rightClick(page, 'largo');
  await waitPlaying(page, 'largo');
  const before = await key(page, 'grillo').boundingBox();
  for (const name of ['risas', 'grillo', 'risas', 'bocina']) await rightClick(page, name);
  await waitLine(page, '1 risas, 2 grillo, 3 risas, 4 bocina');
  assert.deepEqual(await key(page, 'grillo').boundingBox(), before, 'si se corrieran, el próximo clic caería en otro');

  await chip(page, 'risas').first().getByRole('button').click();
  await waitLine(page, '1 grillo, 2 risas, 3 bocina');
  // Con el teclado: Supr saca, y el foco queda en el que ocupa su lugar.
  await chip(page, 'grillo').focus();
  await page.keyboard.press('Delete');
  await waitLine(page, '1 risas, 2 bocina');
  assert.match(await page.evaluate(() => document.activeElement.textContent), /risas/);

  await page.getByRole('button', { name: 'Vaciar' }).click();
  await waitLine(page, '');
  assert.deepEqual(await playingNames(page), ['largo']);
});

test('el orden se cambia arrastrando o con las flechas, y suena en ese orden', async (t) => {
  const { page, problems } = await openWithSounds(t);
  await rightClick(page, 'largo');
  await waitPlaying(page, 'largo');
  for (const name of ['bocina', 'risas', 'grillo']) await rightClick(page, name);
  await waitLine(page, '1 bocina, 2 risas, 3 grillo');

  const first = await chip(page, 'bocina').boundingBox();
  await dragChip(page, 'grillo', first.x + 4, first.y + first.height / 2);
  await page.waitForSelector('#queue-line .chip[data-drop=before]');
  assert.equal(await chip(page, 'bocina').getAttribute('data-drop'), 'before', 'se ve dónde va a caer');
  await page.mouse.up();
  await waitLine(page, '1 grillo, 2 bocina, 3 risas');
  assert.equal(await page.locator('#queue-line [data-drop], #queue-line .dragging').count(), 0);

  // Soltarlo en otro lado no cambia nada, ni en la cola ni en el tablero.
  const other = await key(page, 'bocina').boundingBox();
  await dragChip(page, 'risas', other.x + 20, other.y + 20);
  await page.mouse.up();
  await page.waitForTimeout(150);
  assert.equal(await line(page), '1 grillo, 2 bocina, 3 risas');
  assert.deepEqual(await page.locator('.pad-name').allTextContents(), ['largo', 'bocina', 'risas', 'grillo']);

  await chip(page, 'risas').focus();
  await page.keyboard.press('ArrowLeft');
  await waitLine(page, '1 grillo, 2 risas, 3 bocina');
  assert.match(await page.evaluate(() => document.activeElement.textContent), /risas/, 'el foco lo acompaña');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await waitLine(page, '1 grillo, 2 bocina, 3 risas');

  await rightClick(page, 'largo');
  await waitPlaying(page, 'grillo');
  await waitPlaying(page, 'bocina');
  await waitPlaying(page, 'risas');
  assert.deepEqual(problems, []);
});

test('si el que se está arrastrando arranca, no queda nada trabado', async (t) => {
  const { page, problems } = await openWithSounds(t);
  await rightClick(page, 'largo');
  await waitPlaying(page, 'largo');
  for (const name of ['bocina', 'risas']) await rightClick(page, name);
  const last = await chip(page, 'risas').boundingBox();
  await dragChip(page, 'bocina', last.x + last.width - 4, last.y + last.height / 2);
  await page.waitForSelector('#queue-line .chip.dragging');
  await page.evaluate(() => document.querySelector('.pad.playing .pad-key')
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
  await waitPlaying(page, 'bocina');
  await page.mouse.up();
  await waitLine(page, '1 risas');
  await waitPlaying(page, 'risas');
  // Se puede seguir arrastrando y agregando archivos.
  await page.click('#stop-all');
  await addFiles(page, [fixture('gol.m4a'), fixture('aplausos.flac')]);
  await waitForPads(page, 6);
  assert.deepEqual(problems, []);
});
