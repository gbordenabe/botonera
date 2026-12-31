// Lo que se ve de entrada, y cómo se llega a lo demás: Detener, los menús, Ajustes y los botones de cada sonido.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addFiles, fixture, launch, newProfile, pad } from './helpers.js';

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

test('si otro programa tiene la tecla de detener, se avisa debajo del botón', async (t) => {
  const profile = newProfile(t, { stopShortcut: 'Ctrl+Alt+Shift+F2' });
  // La primera se queda con la tecla, así que la segunda no la puede usar.
  const first = await launch(t, profile);
  assert.equal(await first.page.locator('#stop-shortcut').isVisible(), false);
  const { page } = await launch(t, newProfile(t, { stopShortcut: 'Ctrl+Alt+Shift+F2' }));
  assert.match(await page.textContent('#stop-shortcut'), /otro programa/);
  await page.click('#stop-shortcut');
  await page.locator('dialog[open]').getByText('Lo tiene ocupado otro programa').waitFor();
});
