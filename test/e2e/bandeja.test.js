import test from 'node:test';
import assert from 'node:assert/strict';
import { addFiles, closeSettings, fixture, launch, newProfile, openSettings, savedState, waitMeter } from './helpers.js';
import { AT_LOGIN } from '../../src/main/tray.js';

const visible = (app) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((window) => window.isVisible()));
async function waitVisible(app, page, expected) {
  for (let i = 0; i < 60 && (await visible(app))[0] !== expected; i += 1) await page.waitForTimeout(50);
  assert.deepEqual(await visible(app), [expected]);
}
const closeWindow = (app) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());

test('las pruebas no toman el foco ni tapan nada: se puede seguir usando la computadora', { skip: process.platform !== 'win32' }, async (t) => {
  const { app, page } = await launch(t, newProfile(t));
  const look = () => app.evaluate(({ BrowserWindow }) => {
    const [window] = BrowserWindow.getAllWindows();
    return { focused: window.isFocused(), focusable: window.isFocusable(), opacity: window.getOpacity() };
  });
  const unnoticed = { focused: false, focusable: false, opacity: 0 };
  assert.deepEqual(await look(), unnoticed);
  // Tampoco al volver a mostrarla.
  await closeWindow(app);
  await waitVisible(app, page, false);
  await app.evaluate(({ app: self }) => self.emit('second-instance'));
  await waitVisible(app, page, true);
  assert.deepEqual(await look(), unnoticed);
});

// Esta sí se ve un momento: comprueba que, si la inicia el sistema sin minimizar, aparezca la ventana.
test('la X esconde la ventana y todo sigue andando', async (t) => {
  const profile = newProfile(t, { startHidden: false });
  const { app, page, problems } = await launch(t, profile, { args: [AT_LOGIN], inView: true });
  await addFiles(page, [fixture('bocina.wav')]);
  await waitVisible(app, page, true);
  await closeWindow(app);
  await waitVisible(app, page, false);
  // Como si llegara su atajo.
  const { id } = savedState(profile).boards[0].sounds[0];
  await app.evaluate(({ BrowserWindow }, sound) => BrowserWindow.getAllWindows()[0].webContents.send('shortcut:fired', sound), id);
  await waitMeter(page, '#sounds-meter');
  // En Mac no hay nada que explicar: queda en el Dock.
  assert.equal(savedState(profile).settings.hideExplained, process.platform !== 'darwin', 'la explicación sale una sola vez');
  assert.deepEqual(problems, []);
});

test('abrirla de nuevo muestra la que estaba escondida', async (t) => {
  const { app, page } = await launch(t, newProfile(t));
  await closeWindow(app);
  await waitVisible(app, page, false);
  await app.evaluate(({ app: self }) => self.emit('second-instance'));
  await waitVisible(app, page, true);
});

test('si la inicia el sistema arranca escondida, y el audio anda igual', async (t) => {
  const { app, page } = await launch(t, newProfile(t), { args: [AT_LOGIN] });
  await addFiles(page, [fixture('bocina.wav')]);
  assert.deepEqual(await visible(app), [false]);
  await page.evaluate(() => document.querySelector('.pad-key').click());
  await waitMeter(page, '#sounds-meter');
});

test('salir la cierra del todo aunque la ventana esté escondida', async (t) => {
  const { app, page } = await launch(t, newProfile(t));
  await closeWindow(app);
  await waitVisible(app, page, false);
  const gone = new Promise((resolve) => { app.process().once('exit', resolve); });
  await app.evaluate(({ app: self }) => { setTimeout(() => self.quit(), 50); });
  assert.equal(await Promise.race([gone, new Promise((resolve) => { setTimeout(resolve, 5000, 'sigue abierta'); })]), 0);
});

/** Reemplaza lo que anota en el sistema: sin esto, la prueba haría arrancar otra Botonera al prender la PC. */
const pretendStartup = (app, { works = true } = {}) => app.evaluate(({ ipcMain }, accepts) => {
  const now = { available: true, withSystem: false };
  globalThis.startup = now;
  // Lo de ir minimizada es un ajuste de Botonera: eso lo sigue contestando ella.
  const real = ipcMain._invokeHandlers.get('startup:get');
  const get = async (event) => {
    const { value } = await real(event);
    return { ok: true, value: { ...value, ...now } };
  };
  for (const channel of ['startup:get', 'startup:set']) ipcMain.removeHandler(channel);
  ipcMain.handle('startup:get', get);
  ipcMain.handle('startup:set', (event, on) => {
    if (!accepts) return { ok: false, error: 'El sistema no lo aceptó' };
    now.withSystem = on;
    return get(event);
  });
}, works);

test('en Arranque se elige si se inicia con el sistema y si va minimizada', async (t) => {
  const profile = newProfile(t);
  const { app, page, problems } = await launch(t, profile);
  await pretendStartup(app);
  const system = page.locator('#startup-panel [name=system]');
  const hidden = page.locator('#startup-panel [name=hidden]');
  await openSettings(page, 'Arranque');
  assert.match(await page.textContent('#startup-panel'), process.platform === 'darwin' ? /Iniciar Botonera con la Mac/ : /Iniciar Botonera con Windows/);
  assert.deepEqual([await system.isChecked(), await hidden.isChecked(), await hidden.isDisabled()], [false, true, true]);
  await system.check();
  await page.waitForFunction(() => !document.querySelector('#startup-panel [name=hidden]').disabled);
  assert.equal(await app.evaluate(() => globalThis.startup.withSystem), true);
  await hidden.uncheck();
  assert.equal(await hidden.isChecked(), false);
  for (let i = 0; i < 40 && savedState(profile).settings.startHidden; i += 1) await page.waitForTimeout(25);
  assert.equal(savedState(profile).settings.startHidden, false);
  await closeSettings(page);
  assert.deepEqual(problems, []);
});

test('si el sistema no acepta el cambio lo dice, y la casilla vuelve a como estaba', async (t) => {
  const { app, page } = await launch(t, newProfile(t));
  await pretendStartup(app, { works: false });
  await openSettings(page, 'Arranque');
  await page.click('#startup-panel [name=system]');
  await page.locator('#startup-panel').getByText('El sistema no lo aceptó').waitFor();
  assert.equal(await page.locator('#startup-panel [name=system]').isChecked(), false);
});

test('sin instalar no se puede iniciar con el sistema, y lo explica', { skip: process.env.BOTONERA_EXE && 'Es la instalada' }, async (t) => {
  const { page } = await launch(t, newProfile(t));
  await openSettings(page, 'Arranque');
  assert.match(await page.textContent('#startup-panel'), /Solo anda con Botonera instalada/);
  assert.equal(await page.locator('#startup-panel [name=system]').isDisabled(), true);
});
