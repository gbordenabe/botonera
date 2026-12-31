// Lo que cambia en Mac. La interfaz se prueba en cualquier sistema haciéndole creer que está en uno;
// el menú y los permisos, solo en un Mac de verdad.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addFiles, fixture, launch, newProfile, openSettings, pad, savedState } from './helpers.js';

const onlyMac = { skip: process.platform !== 'darwin' && 'Solo en Mac' };
const pretendMac = () => Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'MacIntel' });

test('los atajos se piden y se muestran con los nombres del teclado de Mac', async (t) => {
  const { page, problems } = await launch(t, newProfile(t, { stopShortcut: 'Ctrl+Alt+Shift+F5' }), { init: pretendMac });
  assert.match(await page.textContent('#stop-all'), /Control \+ Option \+ Shift \+ F5/);
  await addFiles(page, [fixture('bocina.wav')]);
  await pad(page, 'bocina').getByText('Editar').click();
  await page.click('#sound-dialog .shortcut-field button:nth-of-type(1)');
  const hint = page.locator('#sound-dialog .shortcut-field .hint');
  assert.match(await hint.textContent(), /Cmd, Control u Option.*no pasa nada, la usa macOS/);
  await page.keyboard.press('KeyG');
  assert.match(await hint.textContent(), /Sumale Cmd, Control u Option/);
  await page.keyboard.press('Control+Alt+Numpad4');
  await page.waitForFunction(() => document.querySelector('#sound-dialog .shortcut-value').textContent === 'Control + Option + Num 4');
  assert.equal(await hint.textContent(), '', 'los teclados de Mac no tienen Bloq Num');
  await page.click('#sound-dialog [data-cancel]');
  assert.equal(await pad(page, 'bocina').locator('.pad-shortcut').textContent(), 'Control + Option + Num 4');
  assert.deepEqual(problems, []);
});

test('un atajo con Cmd se guarda al soltar Cmd, y mientras se elige no actúa el menú', async (t) => {
  const { app, page } = await launch(t, newProfile(t), { init: pretendMac });
  await app.evaluate(({ BrowserWindow, ipcMain }) => {
    const { webContents } = BrowserWindow.getAllWindows()[0];
    globalThis.seen = { menu: [], saved: null };
    webContents.setIgnoreMenuShortcuts = (ignore) => globalThis.seen.menu.push(ignore);
    // Fuera de Mac, Cmd no es un atajo válido: alcanza con ver qué se pide guardar.
    ipcMain.removeHandler('shortcut:set');
    ipcMain.handle('shortcut:set', (_event, target, shortcut) => {
      globalThis.seen.saved = [target, shortcut];
      return { ok: false, error: 'Hasta acá llega la prueba' };
    });
  });
  const seen = () => app.evaluate(() => globalThis.seen);
  await openSettings(page, 'Atajos');
  await page.click('#shortcuts-panel .shortcut-field button:nth-of-type(1)');
  await page.waitForSelector('#shortcuts-panel .capturing');
  assert.deepEqual((await seen()).menu, [true], 'si no, Cmd + Q cerraría la app');
  // Como en un Mac: con Cmd apretado no llega el aviso de que se soltó la otra tecla.
  const send = (type, init) => page.evaluate(([name, value]) => {
    window.dispatchEvent(new KeyboardEvent(name, { bubbles: true, cancelable: true, ...value }));
  }, [type, init]);
  await send('keydown', { code: 'MetaLeft', key: 'Meta', metaKey: true });
  await send('keydown', { code: 'KeyK', key: 'k', metaKey: true, shiftKey: true });
  await send('keyup', { code: 'ShiftLeft', key: 'Shift', metaKey: true });
  assert.equal((await seen()).saved, null, 'todavía está apretado');
  await send('keyup', { code: 'MetaLeft', key: 'Meta' });
  await page.getByText('Hasta acá llega la prueba').waitFor();
  assert.deepEqual(await seen(), { menu: [true, false], saved: ['stop', 'Cmd+Shift+K'] });
});

test('un atajo con Cmd se registra en el sistema', onlyMac, async (t) => {
  const profile = newProfile(t);
  const { app, page } = await launch(t, profile);
  assert.match(await page.textContent('#stop-all'), /Cmd \+ Shift \+ 0/);
  assert.equal(await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Cmd+Shift+0')), true, 'el de fábrica tiene que andar');
  await openSettings(page, 'Atajos');
  await page.click('#shortcuts-panel .shortcut-field button:nth-of-type(1)');
  await page.waitForSelector('#shortcuts-panel .capturing');
  await page.keyboard.press('Meta+Shift+Digit8');
  await page.waitForFunction(() => document.querySelector('#shortcuts-panel .shortcut-value').textContent === 'Cmd + Shift + 8');
  assert.equal(savedState(profile).settings.stopShortcut, 'Cmd+Shift+8');
  assert.equal(await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Cmd+Shift+8')), true);
});

test('Cmd + clic empieza a elegir, porque en Mac Ctrl + clic es clic derecho', async (t) => {
  const { page } = await launch(t, newProfile(t), { init: pretendMac });
  await addFiles(page, [fixture('bocina.wav')]);
  await pad(page, 'bocina').locator('.pad-key').click({ modifiers: ['Meta'] });
  await page.waitForSelector('#selection-bar:not([hidden])');
  assert.equal(await page.locator('.pad.playing').count(), 0);
});

test('el menú está en español y no deja recargar ni abrir herramientas de desarrollo', onlyMac, async (t) => {
  const { app } = await launch(t, newProfile(t));
  const menu = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map(({ label, submenu }) => ({
    label, items: submenu.items.filter((item) => item.type !== 'separator').map((item) => [item.role, item.label]),
  })));
  assert.deepEqual(menu.map(({ label }) => label), ['Botonera', 'Edición', 'Ventana']);
  const items = menu.flatMap((section) => section.items);
  for (const role of ['quit', 'copy', 'paste', 'undo', 'minimize']) assert.ok(items.some(([found]) => found === role), role);
  assert.doesNotMatch(JSON.stringify(items), /reload|devtools|zoomin/i);
  assert.doesNotMatch(items.map(([, label]) => label).join(), /Quit|Copy|Paste|Undo|Hide|About|Close/);
});
