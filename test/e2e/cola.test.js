// La cola: el clic derecho y la línea donde se ve lo que espera.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { addFiles, fixture, launch, newProfile, pad, tempDir, waitForPads, writeLongWav } from './helpers.js';

const key = (page, name) => pad(page, name).locator('.pad-key');
const rightClick = (page, name) => key(page, name).click({ button: 'right' });
const chip = (page, name) => page.locator('#queue-line .chip', { hasText: name });
const playingNames = (page) => page.locator('.pad.playing .pad-name').allTextContents();
const waitPlaying = (page, names, timeout = 6000) => page.waitForFunction((expected) => (
  [...document.querySelectorAll('.pad.playing .pad-name')].map((node) => node.textContent).join() === expected
), names, { timeout });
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
  const { app, page } = await openWithSounds(t);
  // Así «grillo» queda en la segunda fila, y la línea le tapa el borde de abajo.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1040, 640));
  await page.waitForFunction(() => window.innerHeight < 645);
  await rightClick(page, 'largo');
  await waitPlaying(page, 'largo');
  const before = await key(page, 'grillo').boundingBox();
  for (const name of ['risas', 'grillo', 'risas', 'bocina']) {
    // Con las coordenadas, como una persona: `click` desplaza el tablero si el sonido no se ve entero.
    const { x, y } = await key(page, name).boundingBox();
    await page.mouse.click(x + 20, y + 15, { button: 'right' });
  }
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

const run = (page, name) => page.getByRole('button', { name: `Reproducir en cola: ${name}`, exact: true });

/** Un tablero con `count` partes de medio segundo, de la última a la primera, y un sonido de otra cosa en el medio. */
async function openWithParts(t, count, first = 1) {
  const dir = tempDir(t);
  const session = await launch(t, newProfile(t));
  const names = Array.from({ length: count }, (_, i) => `parte ${first + count - 1 - i}`);
  const files = names.map((name) => path.join(dir, `${name}.wav`));
  for (const file of files) writeLongWav(file, 0.5);
  await addFiles(session.page, [...files.slice(0, 3), fixture('risas.mp3'), ...files.slice(3)]);
  // Lo que va sonando, en orden, y si en algún momento hubo dos juntos.
  await session.page.evaluate(() => {
    window.heard = [];
    window.most = 0;
    setInterval(() => {
      const names = [...document.querySelectorAll('.pad.playing .pad-name')].map((node) => node.textContent);
      window.most = Math.max(window.most, names.length);
      if (names.length && names.join() !== window.heard.at(-1)) window.heard.push(names.join());
    }, 10);
  });
  return session;
}

test('reproducir en cola suena esa parte y todas las que siguen, por número', async (t) => {
  const { page, problems } = await openWithParts(t, 5, 8);
  await run(page, 'parte 8').click();
  await waitLine(page, '1 parte 9, 2 parte 10, 3 parte 11, 4 parte 12');
  // Con la computadora ocupada, cada una puede tardar bastante más de lo que dura.
  await waitPlaying(page, 'parte 12', 20000);
  await waitPlaying(page, '');
  assert.deepEqual(await page.evaluate(() => window.heard), ['parte 8', 'parte 9', 'parte 10', 'parte 11', 'parte 12']);
  assert.equal(await page.evaluate(() => window.most), 1);
  assert.deepEqual(problems, []);
});

test('se puede empezar por el medio, va detrás de lo que suena, y no repite la que ya está sonando', async (t) => {
  const { page } = await openWithParts(t, 4);
  const long = path.join(tempDir(t), 'largo.wav');
  writeLongWav(long, 9);
  await addFiles(page, [long]);
  await key(page, 'largo').click();
  await waitPlaying(page, 'largo');
  await pad(page, 'parte 3').hover();
  await run(page, 'parte 3').click();
  await waitLine(page, '1 parte 3, 2 parte 4');

  // La que suena es larga y tiene partes después.
  await pad(page, 'largo').getByText('Editar').click();
  await page.fill('#sound-dialog [name=name]', 'parte 0');
  await page.click('#sound-dialog .dialog-actions .primary');
  await page.click('#queue-line [data-clear]');
  await run(page, 'parte 0').click();
  await waitLine(page, '1 parte 1, 2 parte 2, 3 parte 3, 4 parte 4');
});

test('en la ventana mínima, una cola larga se desplaza de costado sin correr el resto', async (t) => {
  const { app, page } = await openWithParts(t, 30);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(820, 600));
  await page.waitForFunction(() => window.innerWidth < 900);
  await page.evaluate(() => document.querySelector('.pad-series.first').click());
  await page.waitForSelector('#queue-line .chip');
  const fits = () => page.evaluate(() => ['.work', '#queue-line', '.console', '[data-clear]']
    .every((selector) => document.querySelector(selector).getBoundingClientRect().right <= window.innerWidth));
  assert.equal(await fits(), true);
  const scrolled = () => page.locator('#queue-line ol').evaluate((node) => node.scrollLeft);
  await page.locator('#queue-line ol').hover();
  await page.mouse.wheel(0, 300);
  for (let i = 0; i < 40 && !(await scrolled()); i += 1) await page.waitForTimeout(25);
  assert.ok(await scrolled() > 0, 'la rueda la desplaza');
});

test('el botón está siempre en la primera, en las del medio al pasar el mouse, y en los demás no', async (t) => {
  const { page } = await openWithParts(t, 3);
  const opacity = (name) => run(page, name).evaluate((node) => getComputedStyle(node).opacity);
  await page.hover('h1');
  assert.equal(await opacity('parte 1'), '1');
  assert.equal(await opacity('parte 2'), '0');
  await pad(page, 'parte 2').hover();
  assert.equal(await opacity('parte 2'), '1');
  for (const name of ['parte 3', 'risas']) assert.equal(await run(page, name).count(), 0);
  // Llegando con el teclado también se ve.
  await page.hover('h1');
  await run(page, 'parte 2').focus();
  assert.equal(await opacity('parte 2'), '1');

  await page.click('#select');
  assert.equal(await run(page, 'parte 1').count(), 0, 'eligiendo varios no estorba');
});
