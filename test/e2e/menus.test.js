// Lo que se ve de entrada, y cómo se llega a lo demás: Detener, los menús, Ajustes y los botones de cada sonido.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  addFiles, closeSettings, fixture, inSettings, launch, newProfile, openSettings, pad, savedState,
} from './helpers.js';
import { change, simulate } from './simulation.js';

const stop = (page) => page.locator('#stop-all');
const isLit = (page) => stop(page).isEnabled();
const waitLit = (page, lit) => page.waitForFunction((expected) => document.querySelector('#stop-all').disabled !== expected, lit);

test('Detener está apagado si no suena nada, y se enciende mientras hay algo que detener', async (t) => {
  const { app, page, problems } = await launch(t, newProfile(t, { stopShortcut: 'Ctrl+Alt+Shift+F1' }));
  await addFiles(page, [fixture('bocina.wav'), fixture('risas.mp3')]);
  const color = () => stop(page).evaluate((node) => getComputedStyle(node).backgroundColor);
  assert.equal(await isLit(page), false);
  const off = await color();
  // La tecla se ve en el mismo botón.
  assert.match(await stop(page).textContent(), /Detener audio actual.*F1/);

  await pad(page, 'bocina').locator('.pad-key').click();
  await waitLit(page, true);
  assert.notEqual(await color(), off);
  await pad(page, 'risas').locator('.pad-key').click({ button: 'right' });
  await page.waitForSelector('#queue-line .chip');
  await stop(page).click();
  await waitLit(page, false);
  assert.equal(await page.locator('.pad.playing, #queue-line .chip').count(), 0);

  // Lo que se escucha solo acá también se puede detener, y al terminar solo se apaga.
  await pad(page, 'risas').getByText('Solo yo').click();
  await waitLit(page, true);
  await waitLit(page, false);

  // La tecla anda igual que siempre.
  await pad(page, 'bocina').locator('.pad-key').click();
  await waitLit(page, true);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('shortcut:fired', 'stop'));
  await waitLit(page, false);
  assert.deepEqual(problems, []);
});

const exclusive = { skip: process.platform === 'darwin' && 'En Mac dos programas pueden usar la misma tecla' };
test('si otro programa tiene la tecla de detener, se avisa debajo del botón', exclusive, async (t) => {
  const profile = newProfile(t, { stopShortcut: 'Ctrl+Alt+Shift+F2' });
  // La primera se queda con la tecla, así que la segunda no la puede usar.
  const first = await launch(t, profile);
  assert.equal(await first.page.locator('#stop-shortcut').isVisible(), false);
  const { page } = await launch(t, newProfile(t, { stopShortcut: 'Ctrl+Alt+Shift+F2' }));
  assert.match(await page.textContent('#stop-shortcut'), /otro programa/);
  await page.click('#stop-shortcut');
  await page.locator('dialog[open]').getByText('Lo tiene ocupado otro programa').waitFor();
});

/** Qué hay en cada sección de Ajustes. */
const SECTIONS = {
  Audio: ['#mic-select', '#noise', '#monitor-select', '#cable-select', '#air-meter', '#rescan'],
  Aspecto: ['[name=pad-size]'],
  Atajos: ['.shortcut-field'],
  Arranque: ['[name=system]', '[name=hidden]'],
  'Importar y exportar': ['#import-packs', '#export-all'],
  Espacio: ['#space-total'],
  Versión: ['#version', '#check-updates', '#release-notes'],
};

test('lo que se usa de vez en cuando está en Ajustes, cada cosa en su sección', async (t) => {
  const { page, problems } = await launch(t, newProfile(t));
  const visible = (selector) => page.locator(selector).first().isVisible();
  for (const selector of Object.values(SECTIONS).flat()) assert.equal(await visible(selector), false, `${selector} no va en la pantalla`);
  for (const [name, controls] of Object.entries(SECTIONS)) {
    const section = await openSettings(page, name);
    assert.equal(await section.locator('h2').textContent(), name);
    for (const selector of controls) assert.equal(await visible(selector), true, `${selector} va en ${name}`);
    const others = Object.entries(SECTIONS).filter(([other]) => other !== name).flatMap(([, list]) => list);
    for (const selector of others) assert.equal(await visible(selector), false, `${selector} no va en ${name}`);
  }
  // Se vuelve a abrir donde se dejó.
  await closeSettings(page);
  await page.click('#settings');
  assert.equal(await visible('#version'), true);
  assert.deepEqual(problems, []);
});

test('irse de Atajos mientras se elige una tecla deja los atajos andando', async (t) => {
  const { app, page } = await launch(t, newProfile(t, { stopShortcut: 'Ctrl+Alt+Shift+F3' }));
  const isOn = () => app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Ctrl+Alt+Shift+F3'));
  const section = await openSettings(page, 'Atajos');
  await section.getByRole('button', { name: /^Cambiar/ }).first().click();
  await page.waitForSelector('.capturing');
  assert.equal(await isOn(), false);
  await openSettings(page, 'Versión');
  for (let i = 0; i < 40 && !(await isOn()); i += 1) await page.waitForTimeout(25);
  assert.equal(await isOn(), true);
  assert.equal(await page.locator('.capturing').count(), 0);
});

test('si se desconecta el micrófono, el aviso lleva a elegir otro', async (t) => {
  const { page } = await launch(t, newProfile(t, { mic: { id: 'otro', label: 'Micrófono de antes (USB)' } }), { init: simulate });
  const notice = page.locator('.notice').filter({ hasText: 'Se desconectó tu micrófono' });
  // Sin ningún otro no hay qué elegir. Al enchufar uno, sí.
  await change(page, { micOut: true });
  await notice.getByRole('button').waitFor({ state: 'detached' });
  await change(page, { micOut: false });
  await notice.getByRole('button', { name: 'Elegir otro' }).click();
  assert.equal(await page.locator('#mic-select').isVisible(), true);
  assert.match(await page.locator('#mic-select option:checked').textContent(), /Micrófono de antes.*desconectado/);
});

test('la consola tiene los tres volúmenes, cada uno con su medidor, y silenciar', async (t) => {
  const { page } = await launch(t, newProfile(t));
  const names = await page.locator('.console .channel h2').allTextContents();
  assert.deepEqual(names, ['Micrófono', 'Sonidos', 'Monitor']);
  for (const name of names) {
    const channel = page.locator('.channel').filter({ has: page.getByRole('heading', { name, exact: true }) });
    assert.deepEqual([await channel.getByRole('slider').count(), await channel.locator('.meter').count()], [1, 1], name);
  }
  await page.click('#mic-mute');
  assert.equal(await page.textContent('#mic-mute'), 'Activar mi voz');
});

const focused = (page) => page.evaluate(() => document.activeElement.id);

test('todas las formas de agregar sonidos están en un solo botón, y se usa con el teclado', async (t) => {
  const { page, problems } = await launch(t, newProfile(t));
  const menu = page.locator('#add-menu');
  assert.equal(await menu.isVisible(), false);
  await page.click('#add-sounds');
  // Sin grabaciones guardadas, no se ofrece sacar nada de una.
  assert.deepEqual(await menu.locator('button:visible strong').allTextContents(), ['Archivos de la computadora', 'Desde un link', 'Grabar lo que suena']);
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  assert.equal(await focused(page), 'add-sounds');

  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement.id === 'add-files');
  for (const [key, id] of [['ArrowDown', 'add-link'], ['ArrowDown', 'record'], ['ArrowDown', 'add-files'], ['ArrowUp', 'record'], ['Home', 'add-files'], ['End', 'record']]) {
    await page.keyboard.press(key);
    assert.equal(await focused(page), id, key);
  }
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#link-dialog[open]');
  assert.equal(await menu.isVisible(), false);
  await page.click('#link-dialog [data-cancel]');

  // Con un clic afuera también se cierra.
  await page.click('#add-sounds');
  await menu.waitFor();
  await page.click('#status');
  await menu.waitFor({ state: 'hidden' });
  assert.deepEqual(problems, []);
});

test('renombrar y borrar el tablero están en un menú al lado de su nombre', async (t) => {
  const { page } = await launch(t, newProfile(t));
  assert.equal(await page.locator('#rename-board').isVisible(), false);
  await page.click('#board-more');
  assert.equal(await page.isDisabled('#delete-board'), true, 'es el único que hay');
  await page.click('#rename-board');
  await page.fill('#name-dialog input', 'Goles');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#board-name').textContent === 'Goles');
  // En Favoritos no hay tablero para cambiar, ni dónde agregar.
  await page.click('#favorites-tab');
  await page.waitForFunction(() => document.querySelector('#board-name').textContent === 'Favoritos');
  assert.deepEqual([await page.locator('#board-more').isVisible(), await page.locator('#add-sounds').isVisible()], [false, false]);
});

test('con muchos tableros se desplaza la lista, y Ajustes sigue a la vista', async (t) => {
  const profile = newProfile(t);
  const state = savedState(profile);
  state.boards = Array.from({ length: 30 }, (_, i) => ({ id: randomUUID(), name: `Tablero ${i + 1}`, sounds: [] }));
  state.activeBoardId = state.boards[29].id;
  fs.writeFileSync(path.join(profile, 'botonera.json'), JSON.stringify(state));
  const { app, page } = await launch(t, profile);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(820, 600));
  await page.waitForFunction(() => window.innerWidth < 900);
  await page.reload();
  await page.waitForSelector('html[data-ready]');
  const inView = (selector) => page.locator(selector).evaluate((node) => {
    const { left, top, width, height } = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  });
  for (const selector of ['#how-to', '#settings']) assert.equal(await inView(selector), true, selector);
  assert.equal(await inView('.boards [aria-current]'), true, 'el tablero abierto se tiene que ver');
  await page.locator('#new-board').scrollIntoViewIfNeeded();
  assert.equal(await inView('#new-board'), true);
});

/** Los botones que se ven de un sonido. */
const shownActions = (page, name) => pad(page, name).locator('.pad-actions button').evaluateAll(
  (nodes) => nodes.filter((node) => getComputedStyle(node).opacity !== '0').map((node) => node.textContent),
);
const away = (page) => page.mouse.move(5, 5);

test('los botones de un sonido aparecen al pasarle el mouse, sin mover nada, y también con el teclado', async (t) => {
  const { page, problems } = await launch(t, newProfile(t));
  await addFiles(page, [fixture('bocina.wav'), fixture('risas.mp3')]);
  await away(page);
  assert.deepEqual(await shownActions(page, 'bocina'), []);
  const boxes = () => page.locator('.pad, .pad-key').evaluateAll((nodes) => nodes.map((node) => JSON.stringify(node.getBoundingClientRect())));
  const before = await boxes();
  await pad(page, 'bocina').hover();
  assert.deepEqual(await shownActions(page, 'bocina'), ['☆', 'Solo yo', 'Editar']);
  assert.deepEqual(await shownActions(page, 'risas'), [], 'solo en el que tiene el mouse');
  assert.deepEqual(await boxes(), before);

  // La estrella queda a la vista en los favoritos.
  await pad(page, 'bocina').locator('.star').click();
  await pad(page, 'bocina').locator('.star[aria-pressed=true]').waitFor();
  await away(page);
  assert.deepEqual(await shownActions(page, 'bocina'), ['★']);
  // Tocarlo no los deja abiertos.
  await pad(page, 'risas').locator('.pad-key').click();
  await away(page);
  assert.deepEqual(await shownActions(page, 'risas'), []);

  await page.keyboard.press('Tab');
  assert.deepEqual(await shownActions(page, 'risas'), ['☆', 'Solo yo', 'Editar']);
  for (const text of ['Solo yo', 'Editar']) {
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), text);
  }
  // El atajo se pone en Editar.
  await page.keyboard.press('Enter');
  await page.locator('#sound-dialog').getByRole('button', { name: 'Poner atajo: risas' }).click();
  await page.waitForSelector('#sound-dialog .capturing');
  await page.keyboard.press('Control+Alt+Shift+F10');
  await page.locator('#sound-dialog .shortcut-value', { hasText: 'F10' }).waitFor();
  await page.click('#sound-dialog [data-cancel]');
  assert.match(await pad(page, 'risas').locator('.pad-shortcut').textContent(), /F10/);
  assert.deepEqual(problems, []);
});

test('en Archivados los botones se ven siempre', async (t) => {
  const { page } = await launch(t, newProfile(t));
  await addFiles(page, [fixture('bocina.wav')]);
  await pad(page, 'bocina').getByText('Editar').click();
  await page.click('#sound-dialog [data-archive]');
  await page.click('#archive-tab');
  await pad(page, 'bocina').waitFor();
  await away(page);
  assert.deepEqual(await shownActions(page, 'bocina'), ['Solo yo', 'Desarchivar', 'Borrar']);
});

test('los sonidos se pueden ver en tres tamaños, y queda guardado', async (t) => {
  const profile = newProfile(t);
  const first = await launch(t, profile);
  const { page } = first;
  await addFiles(page, [fixture('bocina.wav'), fixture('risas.mp3')]);
  const size = async (view = page) => {
    const { width, height } = await pad(view, 'bocina').locator('.pad-key').boundingBox();
    return { width: Math.round(width), height: Math.round(height) };
  };
  const normal = await size();
  const choose = (name) => inSettings(page, 'Aspecto', (section) => section.getByLabel(name).check());
  assert.equal(await inSettings(page, 'Aspecto', (section) => section.getByLabel('Normales').isChecked()), true);
  await choose('Chicos');
  const small = await size();
  await choose('Grandes');
  const large = await size();
  // Con la ventana baja, el 75 % no da píxeles enteros.
  for (const [{ height }, scale] of [[small, 0.75], [large, 1.25]]) {
    assert.ok(Math.abs(height - normal.height * scale) <= 1, JSON.stringify({ small, normal, large }));
  }
  // En una ventana angosta, dos tamaños seguidos pueden entrar en la misma cantidad de columnas.
  assert.ok(small.width <= normal.width && normal.width <= large.width && small.width < large.width, JSON.stringify({ small, normal, large }));
  for (let i = 0; i < 40 && savedState(profile).settings.padSize !== 'large'; i += 1) await page.waitForTimeout(25);
  await first.close();
  const second = await launch(t, profile);
  assert.deepEqual(await size(second.page), large);
  assert.deepEqual([...first.problems, ...second.problems], []);
});
