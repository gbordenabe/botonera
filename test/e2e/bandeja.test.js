import test from 'node:test';
import assert from 'node:assert/strict';
import { addFiles, fixture, launch, newProfile, savedState, waitMeter } from './helpers.js';

const visible = (app) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((window) => window.isVisible()));
async function waitVisible(app, page, expected) {
  for (let i = 0; i < 60 && (await visible(app))[0] !== expected; i += 1) await page.waitForTimeout(50);
  assert.deepEqual(await visible(app), [expected]);
}
const closeWindow = (app) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());

test('la X esconde la ventana y todo sigue andando', async (t) => {
  const profile = newProfile(t);
  const { app, page, problems } = await launch(t, profile);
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

test('puede arrancar escondida, y el audio anda igual', async (t) => {
  const { app, page } = await launch(t, newProfile(t), { args: ['--oculta'] });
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
