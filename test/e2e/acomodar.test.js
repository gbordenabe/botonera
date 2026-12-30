// Pasar sonidos a otro tablero y cambiarles el lugar, arrastrando o con los botones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addFiles, fixture, launch, newBoard, newProfile, pad, savedState, waitForPads } from './helpers.js';

const names = (page) => page.locator('.pad-name').allTextContents();
const button = (page, name) => page.getByRole('button', { name, exact: true });
const key = (page, name) => pad(page, name).locator('.pad-key');
const boardButton = (page, name) => page.locator('#board-list button', { hasText: name });

/** «Mi tablero» con bocina, risas y gol, y «Otro» con grillo. Queda abierto el primero. */
async function twoBoards(t) {
  const profile = newProfile(t);
  const session = await launch(t, profile);
  const { page } = session;
  await addFiles(page, [fixture('bocina.wav'), fixture('risas.mp3'), fixture('gol.m4a')]);
  await newBoard(page, 'Otro');
  await addFiles(page, [fixture('grillo.ogg')]);
  await button(page, 'Mi tablero').click();
  await waitForPads(page, 3);
  const saved = () => savedState(profile).boards.map((board) => board.sounds.map((sound) => sound.name).join(' '));
  return { ...session, profile, saved };
}

/** Lleva el mouse apretado desde `from` hasta `to`, un punto { x, y } de 0 a 1 dentro de cada uno. */
async function dragTo(page, from, to, { x = 0.5, y = 0.5, hold } = {}) {
  await from.hover();
  await page.mouse.down();
  const box = await to.boundingBox();
  await page.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps: 6 });
  await hold?.();
  await page.mouse.up();
}

const waitNames = (page, expected) => page.waitForFunction((wanted) => (
  [...document.querySelectorAll('.pad-name')].map((node) => node.textContent).join(' ') === wanted
), expected, { timeout: 5000 });

test('arrastrar un sonido entre otros dos lo deja en ese lugar, también al reabrir', async (t) => {
  const { page, profile, saved, close, problems } = await twoBoards(t);
  await dragTo(page, key(page, 'gol'), pad(page, 'bocina'), {
    x: 0.2,
    async hold() {
      assert.equal(await pad(page, 'bocina').getAttribute('data-drop'), 'before', 'se ve dónde va a caer');
      assert.equal(await page.locator('.pad.dragging').count(), 1);
    },
  });
  await waitNames(page, 'gol bocina risas');
  assert.equal(await page.locator('[data-drop], .dragging').count(), 0);
  await dragTo(page, key(page, 'gol'), pad(page, 'risas'), { x: 0.8 });
  await waitNames(page, 'bocina risas gol');
  await dragTo(page, key(page, 'risas'), pad(page, 'bocina'), { x: 0.2 });
  await waitNames(page, 'risas bocina gol');
  assert.equal(await page.locator('.pad.playing').count(), 0, 'acomodar no hace sonar nada');
  assert.deepEqual(saved(), ['risas bocina gol', 'grillo']);
  assert.deepEqual(problems, []);
  await close();
  const again = await launch(t, profile);
  await waitForPads(again.page, 3);
  assert.deepEqual(await names(again.page), ['risas', 'bocina', 'gol']);
});

test('tocar un sonido con el mouse en movimiento lo hace sonar igual, y volver a su lugar no', async (t) => {
  const { page, saved } = await twoBoards(t);
  const box = await key(page, 'bocina').boundingBox();
  await page.mouse.move(box.x + 30, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 70, box.y + 50, { steps: 4 });
  await page.mouse.up();
  await page.waitForSelector('.pad.playing');
  assert.equal(await page.locator('.pad.playing .pad-name').textContent(), 'bocina');
  await page.click('#stop-all');

  // Se arrepintió: lo llevó a otro lado y lo trajo de vuelta.
  await page.mouse.move(box.x + 30, box.y + 40);
  await page.mouse.down();
  const other = await pad(page, 'gol').boundingBox();
  await page.mouse.move(other.x + 60, other.y + 40, { steps: 4 });
  await page.mouse.move(box.x + 50, box.y + 40, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.pad.playing').count(), 0);
  assert.deepEqual(saved(), ['bocina risas gol', 'grillo']);
  await key(page, 'bocina').click();
  await page.waitForSelector('.pad.playing');
});

test('soltar un sonido sobre otro tablero lo muda con todo lo suyo, y sigue sonando', async (t) => {
  const { page, profile, saved } = await twoBoards(t);
  await pad(page, 'bocina').locator('.star').click();
  await page.waitForSelector('.star[aria-pressed=true]');
  const [before] = savedState(profile).boards[0].sounds;
  await key(page, 'bocina').click();
  await page.waitForSelector('.pad.playing');
  await dragTo(page, key(page, 'bocina'), boardButton(page, 'Otro'), {
    hold: async () => assert.equal(await page.locator('#board-list .drop-target').textContent(), 'Otro'),
  });
  await waitNames(page, 'risas gol');
  assert.match(await page.locator('.toast').last().textContent(), /Moví «bocina» a «Otro»/);
  assert.deepEqual(saved(), ['risas gol', 'grillo bocina']);
  assert.deepEqual(savedState(profile).boards[1].sounds[1], before);
  assert.equal(await page.textContent('#board-name'), 'Mi tablero', 'no cambia de tablero solo');
  await boardButton(page, 'Otro').click();
  await waitNames(page, 'grillo bocina');
  assert.equal(await page.locator('.pad.playing .pad-name').textContent(), 'bocina');

  // Sobre el tablero que ya está abierto no hay nada que hacer.
  await dragTo(page, key(page, 'grillo'), boardButton(page, 'Otro'), {
    hold: async () => assert.equal(await page.locator('.drop-target').count(), 0),
  });
  assert.deepEqual(saved(), ['risas gol', 'grillo bocina']);
});

test('si se arrastra uno de los elegidos van todos, y uno que no está elegido va solo', async (t) => {
  const { page, saved } = await twoBoards(t);
  await key(page, 'gol').click({ modifiers: ['ControlOrMeta'] });
  await key(page, 'risas').click();
  await dragTo(page, key(page, 'gol'), pad(page, 'bocina'), {
    x: 0.2, hold: async () => assert.equal(await page.locator('.pad.dragging').count(), 2),
  });
  await waitNames(page, 'risas gol bocina');
  assert.equal(await page.textContent('#selection-count'), '2 elegidos', 'se pueden seguir acomodando');
  await dragTo(page, key(page, 'bocina'), boardButton(page, 'Otro'));
  await waitNames(page, 'risas gol');
  assert.equal(await page.textContent('#selection-count'), '2 elegidos');
  await dragTo(page, key(page, 'risas'), boardButton(page, 'Otro'));
  await waitForPads(page, 0);
  assert.match(await page.locator('.toast').last().textContent(), /Moví 2 sonidos a «Otro»/);
  assert.equal(await page.locator('#selection-bar').isVisible(), false);
  assert.deepEqual(saved(), ['', 'grillo bocina risas gol']);
});

test('desde Favoritos se pasa a otro tablero pero no se cambia el orden, y en Archivados no se arrastra', async (t) => {
  const { page, saved } = await twoBoards(t);
  await button(page, 'Seleccionar').click();
  await button(page, 'Elegir todos').click();
  await page.click('[data-bulk=favorite]');
  await page.waitForFunction(() => document.querySelector('#favorites-tab').textContent.includes('3'));
  await page.click('#favorites-tab');
  await waitForPads(page, 3);
  await dragTo(page, key(page, 'gol'), pad(page, 'bocina'), {
    x: 0.2, hold: async () => assert.equal(await page.locator('[data-drop]').count(), 0),
  });
  await dragTo(page, key(page, 'risas'), boardButton(page, 'Otro'));
  await page.waitForFunction(() => /Moví «risas»/.test(document.querySelector('#toasts').textContent));
  assert.deepEqual(saved(), ['bocina gol', 'grillo risas']);
  assert.equal(await page.locator('.pad').count(), 3, 'sigue siendo favorito');
  await dragTo(page, key(page, 'risas'), boardButton(page, 'Otro'));
  await page.waitForFunction(() => /«risas» ya está en «Otro»/.test(document.querySelector('#toasts').textContent));

  await button(page, 'Seleccionar').click();
  await button(page, 'Elegir todos').click();
  await button(page, 'Archivar').click();
  await page.click('#archive-tab');
  await waitForPads(page, 3);
  assert.equal(await page.locator('.pad-key[draggable=true]').count(), 0);
});

test('sin arrastrar: Mover pasa los elegidos y Editar cambia el tablero de uno', async (t) => {
  const { page, saved } = await twoBoards(t);
  await key(page, 'gol').click({ modifiers: ['ControlOrMeta'] });
  await key(page, 'bocina').click();
  await button(page, 'Mover').click();
  assert.deepEqual(await page.locator('#move-dialog [data-list] button').allTextContents(), ['Otro']);
  await page.click('#move-dialog [data-cancel]');
  assert.equal(await page.textContent('#selection-count'), '2 elegidos', 'cancelar no pierde lo elegido');
  await button(page, 'Mover').click();
  await page.click('#move-dialog [data-list] button');
  await waitNames(page, 'risas');
  assert.deepEqual(saved(), ['risas', 'grillo bocina gol'], 'en el orden en que se veían');
  assert.equal(await page.locator('#selection-bar').isVisible(), false);

  await pad(page, 'risas').getByText('Editar').click();
  const board = page.locator('#sound-dialog [name=board]');
  assert.deepEqual(await board.locator('option').allTextContents(), ['Mi tablero', 'Otro']);
  await board.selectOption('Otro');
  await waitForPads(page, 0);
  assert.deepEqual(saved(), ['', 'grillo bocina gol risas']);
  await page.fill('#sound-dialog [name=name]', 'carcajada');
  await page.press('#sound-dialog [name=name]', 'Tab');
  await page.click('#sound-dialog [data-cancel]');
  assert.deepEqual(saved(), ['', 'grillo bocina gol carcajada'], 'se puede seguir editando');
});

test('con un solo tablero, Mover dice cómo crear otro', async (t) => {
  const { page } = await launch(t, newProfile(t));
  await addFiles(page, [fixture('bocina.wav')]);
  await key(page, 'bocina').click({ modifiers: ['ControlOrMeta'] });
  await button(page, 'Mover').click();
  assert.match(await page.innerText('#move-dialog'), /Nuevo tablero/);
  assert.equal(await page.locator('#move-dialog [data-list] button').count(), 0);
});
