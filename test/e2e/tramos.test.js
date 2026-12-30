// «Elegir tramos»: sacar de un mismo audio varios sonidos que no están seguidos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { savedState } from './helpers.js';
import { assertCameFrom, assertNear, openEditor, toNumber } from './editor.js';

/** El editor con dos tramos: «risa», de 5 a 8, y «partido 2», de 1:15 a 1:19. Queda activo el segundo. */
async function openRanges(t, seconds = 120) {
  const session = await openEditor(t, seconds);
  const { page, field } = session;
  const add = () => page.getByRole('button', { name: 'Agregar otro tramo' }).click();
  const row = (number) => page.locator('.range').nth(number - 1);
  async function setRange(start, end) {
    for (const [name, value] of [['start', start], ['end', end]]) {
      await field(name).fill(value);
      await field(name).press('Enter');
    }
  }
  /** Lo que se ve de cada tramo: su nombre y de dónde a dónde va. */
  const rows = () => page.locator('.range').evaluateAll((nodes) => nodes.map((node) => (
    `${node.querySelector('input').value}: ${node.querySelector('[data-range]').textContent}`
  )));
  await setRange('5', '8');
  await field('name').fill('risa');
  await add();
  await setRange('1:15', '1:19');
  return { ...session, add, row, rows, setRange };
}

test('de un audio se sacan dos sonidos separados, cada uno con su nombre', async (t) => {
  const { row, rows, field, saveButton, saveAll, problems } = await openRanges(t);
  assert.deepEqual(await rows(), ['risa: 5,00 a 8,00', 'partido 2: 1:15,00 a 1:19,00']);
  assert.equal(await field('name').isVisible(), false, 'cada uno tiene su nombre al lado');
  await row(2).locator('input').fill('grito');
  assert.equal(await saveButton.textContent(), 'Guardar 2 sonidos');
  const saved = await saveAll(2);
  assert.deepEqual(saved.map(({ sound }) => [sound.name, sound.duration]), [['risa', 3], ['grito', 4]]);
  assertCameFrom(saved[0].wav, 5, 3);
  assertCameFrom(saved[1].wav, 75, 4);
  assert.equal(saved[0].sound.color, saved[1].sound.color);
  assert.ok(saved[0].sound.shade < saved[1].sound.shade, 'como las partes de un mismo audio');
  assert.deepEqual(problems, []);
});

test('se vuelve a un tramo desde su fila o su marca, y mover uno no toca a los demás', async (t) => {
  const { page, add, row, rows, range, setRange, drag } = await openRanges(t);
  const overview = await page.locator('[data-overview]').boundingBox();
  const clickOverview = (seconds) => page.mouse.click(overview.x + (overview.width * seconds) / 120, overview.y + 20);
  await clickOverview(100);
  assert.match((await rows())[1], /1:38,\d\d a 1:42,\d\d/, 'un clic en la vista general lleva el tramo ahí');
  assert.equal((await rows())[0], 'risa: 5,00 a 8,00');

  await row(1).locator('[data-range]').click();
  assert.deepEqual(await range(), ['5,00', '8,00']);
  assert.equal(await row(1).getAttribute('aria-current'), 'true');
  await clickOverview(100);
  assert.match((await range())[0], /^1:38/, 'volvió al segundo por su marca, sin mover el primero');
  assert.equal((await rows())[0], 'risa: 5,00 a 8,00');

  // El nuevo aparece en un lugar libre, y desde la onda también se cambia de tramo.
  await row(1).locator('[data-range]').click();
  await add();
  assert.deepEqual(await range(), ['8,00', '18,00']);
  await setRange('12', '14');
  const wave = await page.locator('[data-wave]').boundingBox();
  await page.mouse.click(wave.x + (wave.width * 6) / 30, wave.y + 60);
  assert.deepEqual(await range(), ['5,00', '8,00']);
  await drag(8, 10, 5);
  assertNear((await range()).map(toNumber), [5, 10]);
  assert.match((await rows())[2], /12,00 a 14,00/);
});

test('quitar tramos vuelve al editor de siempre, y cancelar no guarda nada', async (t) => {
  const { page, profile, add, row, rows, field, range, saveButton } = await openRanges(t);
  await add();
  assert.equal(await saveButton.textContent(), 'Guardar 3 sonidos');
  await row(1).getByRole('button', { name: 'Quitar' }).click();
  assert.equal((await rows()).length, 2);
  await row(2).getByRole('button', { name: 'Quitar' }).click();
  assert.equal(await page.locator('.range').first().isVisible(), false);
  assert.deepEqual(await range(), ['1:15,00', '1:19,00']);
  assert.equal(await field('name').inputValue(), 'partido 2');
  assert.equal(await saveButton.textContent(), 'Guardar sonido');
  await add();
  await page.click('#trim-dialog [data-cancel]');
  await page.waitForFunction(() => document.querySelector('#add-sounds').textContent === 'Agregar sonidos');
  assert.equal(savedState(profile).boards[0].sounds.length, 0);
  assert.equal(await page.locator('.range, .range-mark').count(), 0, 'las filas retienen el audio');
});

test('cada tramo se escucha por separado', async (t) => {
  const { page, row } = await openRanges(t);
  const playing = () => page.locator('.range').evaluateAll((nodes) => nodes.map((node) => node.querySelector('[data-listen]').textContent === 'Detener'));
  const waitPlaying = (expected) => page.waitForFunction((wanted) => (
    [...document.querySelectorAll('.range [data-listen]')].map((node) => node.textContent === 'Detener').join() === wanted
  ), expected.join());
  await row(1).locator('[data-listen]').click();
  await waitPlaying([true, false]);
  assert.equal(await page.locator('#sounds-meter').evaluate((n) => Number(n.style.getPropertyValue('--level'))), 0);
  await row(2).locator('[data-listen]').click();
  await waitPlaying([false, true]);
  await row(2).locator('[data-listen]').click();
  await waitPlaying([false, false]);
  assert.deepEqual(await playing(), [false, false]);
});

test('pasar por «Dividir todo» no pierde los tramos, y sin nombre se guarda con el del audio', async (t) => {
  const { page, row, rows, field, saveButton, saveAll } = await openRanges(t);
  const before = await rows();
  await page.getByLabel('Dividir todo').check();
  assert.equal(await field('name').isVisible(), true);
  assert.equal(await page.locator('.range').first().isVisible(), false);
  assert.match(await saveButton.textContent(), /Guardar 12 sonidos/);
  await page.getByLabel('Elegir tramos').check();
  assert.deepEqual(await rows(), before);
  assert.equal(await field('name').isVisible(), false);
  await row(2).locator('input').fill('  ');
  await row(2).locator('input').press('Enter');
  assert.equal(await page.locator('#trim-dialog[open]').count(), 1, 'Enter en un nombre no guarda todo de golpe');
  const saved = await saveAll(2);
  assert.deepEqual(saved.map(({ sound }) => sound.name), ['risa', 'partido 2']);
});

test('en la ventana mínima, con muchos tramos, los botones de guardar siguen a la vista', async (t) => {
  const { app, page, add, saveButton } = await openRanges(t);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(820, 600));
  await page.waitForFunction(() => window.innerWidth < 900);
  for (let i = 0; i < 5; i += 1) await add();
  assert.equal(await saveButton.textContent(), 'Guardar 7 sonidos');
  const bottom = await saveButton.evaluate((node) => node.getBoundingClientRect().bottom);
  assert.ok(bottom <= await page.evaluate(() => window.innerHeight), `queda en ${bottom}`);
  assert.equal(await page.locator('#trim-dialog').evaluate((node) => node.scrollHeight > node.clientHeight), false);
  const cut = await page.locator('.range').evaluateAll((nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth).length);
  assert.equal(cut, 0);
  await page.locator('.range').last().locator('input').click({ timeout: 2000 });
});
