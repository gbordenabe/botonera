// Favoritos, archivados, atajos desde el pad y selección de varios sonidos.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  addFiles, closeSettings, fixture, launch, newBoard, newProfile, openSettings, pad, pickBoard, savedState,
  waitForPads, waitQuiet,
} from './helpers.js';

const waitTitle = (page, title) => page.waitForFunction(
  (expected) => document.querySelector('#board-name').textContent === expected, title,
);
const names = (page) => page.locator('.pad-name').allTextContents();
const button = (page, name) => page.getByRole('button', { name, exact: true });
const star = (page, name) => pad(page, name).locator('.star');
const audios = (profile) => fs.readdirSync(path.join(profile, 'audio')).length;
const registered = (app, accelerator) => app.evaluate(({ globalShortcut }, value) => globalShortcut.isRegistered(value), accelerator);

/** Dos tableros: «Mi tablero» con bocina, risas y gol, y «Otro» con grillo. Queda abierto el primero. */
async function collection(t) {
  const profile = newProfile(t);
  const session = await launch(t, profile);
  const { page } = session;
  await addFiles(page, [fixture('bocina.wav'), fixture('risas.mp3'), fixture('gol.m4a')]);
  await newBoard(page, 'Otro');
  await addFiles(page, [fixture('grillo.ogg')]);
  await button(page, 'Mi tablero').click();
  await waitForPads(page, 3);
  return { ...session, profile };
}

async function setShortcut(page, name, combo) {
  await pad(page, name).getByText('Atajo').click();
  await page.click('#shortcut-dialog .shortcut-field button:nth-of-type(1)');
  await page.waitForSelector('#shortcut-dialog .capturing');
  await page.keyboard.press(combo);
}

test('Favoritos junta los de todos los tableros y la app se abre en la última pestaña', async (t) => {
  const { page, profile, close, problems } = await collection(t);
  await page.click('#favorites-tab');
  await waitTitle(page, 'Favoritos');
  assert.match(await page.innerText('#empty'), /estrella/);
  await button(page, 'Mi tablero').click();
  await waitForPads(page, 3);
  await star(page, 'bocina').click();
  await button(page, 'Otro').click();
  await waitForPads(page, 1);
  await star(page, 'grillo').click();
  await page.waitForFunction(() => document.querySelector('#favorites-tab').textContent.includes('2'));
  await page.click('#favorites-tab');
  await waitForPads(page, 2);
  assert.deepEqual(await names(page), ['bocina', 'grillo']);
  await pad(page, 'grillo').locator('.pad-key').click();
  await page.waitForFunction(() => Number(document.querySelector('#sounds-meter').style.getPropertyValue('--level')) > 0);
  assert.deepEqual(problems, []);
  await close();

  const again = await launch(t, profile);
  assert.equal(await again.page.textContent('#board-name'), 'Favoritos');
  assert.deepEqual(await names(again.page), ['bocina', 'grillo']);
  assert.equal(await star(again.page, 'bocina').getAttribute('aria-pressed'), 'true');
  await star(again.page, 'bocina').click();
  await waitForPads(again.page, 1);
  await button(again.page, 'Mi tablero').click();
  await waitForPads(again.page, 3);
});

test('archivar saca el sonido de la vista y de los atajos sin borrarlo, y se puede devolver', async (t) => {
  const { app, page, profile } = await collection(t);
  const combo = 'Ctrl+Alt+Shift+F7';
  await setShortcut(page, 'risas', 'Control+Alt+Shift+F7');
  await page.click('#shortcut-dialog [data-cancel]');
  await star(page, 'risas').click();
  assert.equal(await registered(app, combo), true);
  assert.equal(await page.locator('#archive-tab').isVisible(), false);

  await pad(page, 'risas').getByText('Editar').click();
  await page.click('#sound-dialog [data-archive]');
  await waitForPads(page, 2);
  assert.deepEqual(await names(page), ['bocina', 'gol']);
  assert.equal(await registered(app, combo), false);
  assert.equal(audios(profile), 4);
  await page.click('#favorites-tab');
  await waitForPads(page, 0);

  await page.click('#archive-tab');
  await waitForPads(page, 1);
  await pad(page, 'risas').getByText('Desarchivar').click();
  await waitForPads(page, 3);
  assert.equal(await page.textContent('#board-name'), 'Mi tablero');
  assert.deepEqual(await names(page), ['bocina', 'risas', 'gol']);
  assert.equal(await registered(app, combo), true);
  assert.equal(await page.locator('#archive-tab').isVisible(), false);
});

test('el atajo se pone desde el pad y no se repite entre tableros', async (t) => {
  const { app, page } = await collection(t);
  await setShortcut(page, 'bocina', 'Control+Alt+Shift+F8');
  assert.match(await page.textContent('#shortcut-dialog h2'), /bocina/);
  await page.waitForFunction(() => document.querySelector('#shortcut-dialog .shortcut-value').textContent.includes('F8'));
  await page.click('#shortcut-dialog [data-cancel]');
  assert.equal(
    await pad(page, 'bocina').locator('.pad-shortcut').textContent(),
    process.platform === 'darwin' ? 'Control + Option + Shift + F8' : 'Ctrl + Alt + Shift + F8',
  );
  await button(page, 'Otro').click();
  await waitForPads(page, 1);
  assert.equal(await registered(app, 'Ctrl+Alt+Shift+F8'), true);
  await setShortcut(page, 'grillo', 'Control+Alt+Shift+F8');
  await page.waitForFunction(() => /ya lo usa «bocina»/.test(document.querySelector('#shortcut-dialog .hint').textContent));
});

test('Atajos junta todos, y desde ahí se cambia también el de detener', async (t) => {
  const profile = newProfile(t, { stopShortcut: 'Ctrl+Alt+Shift+F5' });
  const { app, page, problems } = await launch(t, profile);
  await addFiles(page, [fixture('bocina.wav'), fixture('risas.mp3')]);
  await setShortcut(page, 'risas', 'Control+Alt+Shift+F7');
  await page.waitForFunction(() => document.querySelector('#shortcut-dialog .shortcut-value').textContent.includes('F7'));
  await page.click('#shortcut-dialog [data-cancel]');

  await openSettings(page, 'Atajos');
  const dialog = page.locator('#shortcuts-panel');
  assert.deepEqual(await dialog.locator('li strong').allTextContents(), ['Detener audio actual', 'Empezar o terminar de grabar', 'risas']);
  const row = (name) => dialog.locator('li').filter({ hasText: name });
  const capturing = () => dialog.locator('li:has(.capturing) strong').allTextContents();
  await row('Detener').getByRole('button', { name: /^Cambiar/ }).click();
  assert.deepEqual(await capturing(), ['Detener audio actual']);
  // De a una: si no, la misma combinación iría a las dos.
  await row('risas').getByRole('button', { name: /^Cambiar/ }).click();
  await page.waitForFunction(() => document.querySelector('li:has(.capturing)').textContent.includes('risas'));
  assert.deepEqual(await capturing(), ['risas']);
  await row('Detener').getByRole('button', { name: /^Cambiar/ }).click();
  await page.waitForFunction(() => document.querySelector('li:has(.capturing)').textContent.includes('Detener'));
  await page.keyboard.press('Control+Alt+Shift+F8');
  await page.waitForFunction(() => /F8/.test(document.querySelector('#shortcuts-panel .shortcut-value').textContent));
  assert.deepEqual([await registered(app, 'Ctrl+Alt+Shift+F5'), await registered(app, 'Ctrl+Alt+Shift+F8')], [false, true]);
  assert.equal(savedState(profile).settings.stopShortcut, 'Ctrl+Alt+Shift+F8');

  await row('risas').getByRole('button', { name: /^Cambiar/ }).click();
  await page.keyboard.press('Control+Alt+Shift+F8');
  await row('risas').getByText('ya lo usa «Detener audio actual»').waitFor();
  await row('risas').getByRole('button', { name: /^Quitar/ }).click();
  await row('risas').getByText('Sin atajo').waitFor();
  assert.equal(await registered(app, 'Ctrl+Alt+Shift+F7'), false);
  await closeSettings(page);

  assert.match(await page.textContent('#stop-all'), /F8/);
  await openSettings(page, 'Atajos');
  assert.deepEqual(await dialog.locator('li strong').allTextContents(), ['Detener audio actual', 'Empezar o terminar de grabar']);
  assert.deepEqual(problems, []);
});

test('cerrar Ajustes justo al cambiar de fila no deja los atajos en pausa', async (t) => {
  const { app, page } = await launch(t, newProfile(t, { stopShortcut: 'Ctrl+Alt+Shift+F5' }));
  await addFiles(page, [fixture('risas.mp3')]);
  await setShortcut(page, 'risas', 'Control+Alt+Shift+F7');
  await page.waitForFunction(() => document.querySelector('#shortcut-dialog .shortcut-value').textContent.includes('F7'));
  await page.click('#shortcut-dialog [data-cancel]');
  await openSettings(page, 'Atajos');
  await page.click('#shortcuts-panel li:nth-child(1) button');
  await page.waitForSelector('#shortcuts-panel .capturing');
  assert.equal(await registered(app, 'Ctrl+Alt+Shift+F5'), false, 'mientras se elige, en pausa');
  // Con la computadora ocupada, el proceso principal puede tardar en contestar.
  await app.evaluate(({ ipcMain }) => {
    const answer = ipcMain._invokeHandlers.get('shortcut:capture');
    ipcMain.removeHandler('shortcut:capture');
    ipcMain.handle('shortcut:capture', async (...args) => {
      const result = await answer(...args);
      await new Promise((resolve) => setTimeout(resolve, 150));
      return result;
    });
  });
  await page.evaluate(() => {
    document.querySelector('#shortcuts-panel li:nth-child(2) button').click();
    document.querySelector('#settings-dialog [data-cancel]').click();
  });
  await page.waitForTimeout(600);
  assert.equal(await registered(app, 'Ctrl+Alt+Shift+F5'), true);
});

test('cancelar con la combinación todavía apretada no cambia el atajo', async (t) => {
  const profile = newProfile(t, { stopShortcut: 'Ctrl+Alt+Shift+F5' });
  const { app, page } = await launch(t, profile);
  // Sin Control: en Mac, Control + clic es clic derecho.
  const keys = ['Alt', 'Shift', 'F8'];
  const cancels = [() => page.getByRole('button', { name: /^Cancelar/ }).click(), () => page.keyboard.press('Escape')];
  await openSettings(page, 'Atajos');
  for (const cancel of cancels) {
    await page.click('#shortcuts-panel .shortcut-field button:nth-of-type(1)');
    await page.waitForSelector('#shortcuts-panel .capturing');
    for (const key of keys) await page.keyboard.down(key);
    await cancel();
    for (const key of keys) await page.keyboard.up(key);
    await page.waitForTimeout(200);
    assert.match(await page.textContent('#shortcuts-panel .shortcut-value'), /F5/);
    assert.equal(savedState(profile).settings.stopShortcut, 'Ctrl+Alt+Shift+F5');
    assert.equal(await registered(app, 'Ctrl+Alt+Shift+F5'), true);
  }
});

test('un atajo ocupado por otro programa se ve en Atajos', async (t) => {
  const { app, page } = await launch(t, newProfile(t, { stopShortcut: 'Ctrl+Alt+Shift+F5' }));
  await app.evaluate(({ globalShortcut }) => {
    globalShortcut.register = () => false;
  });
  await newBoard(page, 'Otro');
  await page.click('#stop-shortcut');
  await page.locator('#shortcuts-panel').getByText('Lo tiene ocupado otro programa').waitFor();
});

test('elegir varios: el clic marca en vez de sonar, y se borran juntos con una sola confirmación', async (t) => {
  const { page, profile, problems } = await collection(t);
  const key = (name) => pad(page, name).locator('.pad-key');
  await button(page, 'Seleccionar').click();
  assert.equal(await button(page, 'Borrar').isDisabled(), true);
  await key('bocina').click();
  await key('gol').click();
  await key('risas').click();
  await key('risas').click();
  assert.equal(await page.textContent('#selection-count'), '2 elegidos');
  assert.equal(await page.locator('.pad.playing').count(), 0);

  await button(page, 'Borrar').click();
  assert.match(await page.textContent('#confirm-dialog'), /¿Borrar 2 sonidos\?/);
  await page.click('#confirm-dialog [data-cancel]');
  assert.equal(audios(profile), 4);
  assert.equal(await page.textContent('#selection-count'), '2 elegidos');
  await button(page, 'Borrar').click();
  await page.click('#confirm-dialog button[value=ok]');
  await waitForPads(page, 1);
  assert.deepEqual(await names(page), ['risas']);
  assert.equal(audios(profile), 2);
  assert.equal(await page.locator('#selection-bar').isVisible(), false);
  await key('risas').click();
  assert.equal(await page.locator('.pad.playing').count(), 1);
  assert.deepEqual(problems, []);
});

test('Ctrl + clic empieza a elegir, Escape sale, y lo elegido va junto a Favoritos o Archivados', async (t) => {
  const { page, profile } = await collection(t);
  await pad(page, 'gol').locator('.pad-key').click({ modifiers: ['ControlOrMeta'] });
  assert.equal(await page.textContent('#selection-count'), '1 elegido');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#selection-bar').isVisible(), false);
  assert.equal(await page.locator('.pad.selected').count(), 0);

  await button(page, 'Seleccionar').click();
  await button(page, 'Elegir todos').click();
  await page.click('[data-bulk=favorite]');
  await page.waitForFunction(() => document.querySelector('#favorites-tab').textContent.includes('3'));
  await page.click('#favorites-tab');
  await waitForPads(page, 3);
  await button(page, 'Seleccionar').click();
  await button(page, 'Elegir todos').click();
  assert.equal(await page.getAttribute('[data-bulk=favorite]', 'aria-pressed'), 'true');
  await button(page, 'Archivar').click();
  await waitForPads(page, 0);
  assert.equal(audios(profile), 4);

  // El tablero avisa que lo suyo está archivado, y al borrarlo dice cuántos se pierden.
  await button(page, 'Mi tablero').click();
  await waitTitle(page, 'Mi tablero');
  assert.match(await page.innerText('#empty'), /archivado/);
  await pickBoard(page, '#delete-board');
  assert.match(await page.textContent('#confirm-dialog'), /sus 3 sonidos, todos archivados/);
  await page.click('#confirm-dialog [data-cancel]');

  await page.click('#archive-tab');
  await waitForPads(page, 3);
  await pad(page, 'bocina').getByText('Borrar').click();
  await page.click('#confirm-dialog button[value=ok]');
  await waitForPads(page, 2);
  await button(page, 'Seleccionar').click();
  await button(page, 'Elegir todos').click();
  await button(page, 'Desarchivar').click();
  await waitTitle(page, 'Mi tablero');
  assert.deepEqual(await names(page), ['risas', 'gol']);
  assert.equal(savedState(profile).boards[0].sounds.every((sound) => !sound.archived), true);
});

test('en la ventana mínima entra todo, y lo que se puede hacer con lo elegido queda siempre a la vista', async (t) => {
  const { app, page } = await collection(t);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(820, 600));
  await page.waitForFunction(() => window.innerWidth < 900);
  const cut = (selector) => page.locator(selector).evaluateAll(
    (nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth).map((node) => node.className || node.id),
  );
  assert.deepEqual(await cut('#board-name, #board-head, .pad-actions'), []);
  assert.deepEqual(await cut('.boards, .console, .channel, .channel-head'), []);
  for (const section of ['Audio', 'Atajos', 'Arranque', 'Importar y exportar', 'Espacio', 'Versión']) {
    await openSettings(page, section);
    assert.deepEqual(await cut('#settings-dialog, #settings-dialog nav, .panels, .panels button'), [], section);
  }
  await closeSettings(page);
  await addFiles(page, [fixture('aplausos.flac'), fixture('grillo.ogg'), fixture('risas.mp3'), fixture('gol.m4a')]);
  await button(page, 'Seleccionar').click();
  await button(page, 'Elegir todos').click();
  assert.deepEqual(await cut('#selection-bar, #selection-bar button'), []);
  await page.evaluate(() => document.querySelector('#board').scrollTo(0, 9999));
  assert.ok(await page.evaluate(() => document.querySelector('#board').scrollTop) > 20, 'tiene que haber algo para bajar');
  const covered = await page.evaluate(() => {
    const { left, top, width, height } = document.querySelector('[data-bulk=remove]').getBoundingClientRect();
    return document.elementFromPoint(left + width / 2, top + height / 2)?.closest('button')?.dataset.bulk;
  });
  assert.equal(covered, 'remove');

  // El tablero abierto se tiene que poder leer también con el mouse encima.
  const current = page.locator('.boards [aria-current]');
  const background = () => current.evaluate((node) => getComputedStyle(node).backgroundColor);
  const before = await background();
  await current.hover();
  assert.equal(await background(), before);
});

test('archivar un sonido que está sonando lo corta, y agregar desde Favoritos va al último tablero', async (t) => {
  const { page } = await collection(t);
  await pad(page, 'bocina').locator('.pad-key').click();
  await pad(page, 'bocina').getByText('Editar').click();
  await page.click('#sound-dialog [data-archive]');
  await waitForPads(page, 2);
  await waitQuiet(page);
  await page.click('#favorites-tab');
  await waitForPads(page, 0);
  assert.equal(await page.locator('#add-sounds').isVisible(), false);
  await page.setInputFiles('#file-input', [fixture('aplausos.flac')]);
  await page.waitForSelector('#trim-dialog[open]', { timeout: 15000 });
  await page.click('#trim-dialog button[value=ok]');
  await waitForPads(page, 3);
  assert.equal(await page.textContent('#board-name'), 'Mi tablero');
});
