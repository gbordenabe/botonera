// Contesta la prueba en lugar de GitHub. La actualización entera, con instalador: scripts/probar-actualizacion.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { inSettings, launch, newProfile, openSettings, ROOT } from './helpers.js';

const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

async function openApp(t, { found = true, automatic = true, error = null } = {}) {
  const session = await launch(t, newProfile(t));
  await session.app.evaluate(({ ipcMain, BrowserWindow }, options) => {
    globalThis.asked = [];
    globalThis.status = { current: '1.7.0', next: null, step: 'idle', percent: null, automatic: options.automatic };
    globalThis.tell = (change) => {
      Object.assign(globalThis.status, change);
      BrowserWindow.getAllWindows()[0].webContents.send('update:status', globalThis.status);
    };
    const answers = {
      'update:check': () => { if (options.found) globalThis.tell({ step: 'available', next: '9.9.9' }); },
      'update:start': () => globalThis.tell({ step: 'downloading', percent: 45 }),
      'update:install': () => {},
      'update:notes': () => {},
    };
    for (const [channel, answer] of Object.entries(answers)) {
      ipcMain.removeHandler(channel);
      ipcMain.handle(channel, () => {
        globalThis.asked.push(channel);
        if (options.error) return { ok: false, error: options.error };
        answer();
        return { ok: true, value: { ...globalThis.status } };
      });
    }
  }, { found, automatic, error });
  const { app, page } = session;
  return {
    ...session,
    asked: () => app.evaluate(() => globalThis.asked),
    tell: (change) => app.evaluate((_, value) => globalThis.tell(value), change),
    notice: (text) => page.locator('.notice').filter({ hasText: text }),
    toastSays: (text) => page.waitForFunction((expected) => document.querySelector('#toasts').textContent.includes(expected), text),
  };
}

const check = (page) => inSettings(page, 'Versión', () => page.click('#check-updates'));

test('muestra qué versión es, y al buscar dice si ya es la última', async (t) => {
  const { page, toastSays, notice } = await openApp(t, { found: false });
  assert.equal(await page.textContent('#version'), `Versión ${version}`);
  await check(page);
  await toastSays('Tenés la última versión');
  assert.equal(await notice('versión nueva').count(), 0);
});

test('avisa que hay una versión nueva y la baja solo si se lo piden', async (t) => {
  const { page, asked, notice, problems } = await openApp(t);
  await check(page);
  const found = notice('Hay una versión nueva: 9.9.9.');
  await found.waitFor();
  assert.deepEqual(await asked(), ['update:check']);
  await found.getByText('Qué trae').click();
  await found.getByText('Actualizar').click();
  await notice('Bajando la 9.9.9… 45 %').waitFor();
  assert.match(await notice('Bajando').textContent(), /se vuelve a abrir/);
  assert.deepEqual(await asked(), ['update:check', 'update:notes', 'update:start']);
  assert.deepEqual(problems, []);
});

test('«Más tarde» saca el aviso, y buscar a mano lo trae de vuelta', async (t) => {
  const { page, notice } = await openApp(t);
  await check(page);
  await notice('versión nueva').getByText('Más tarde').click();
  await notice('versión nueva').waitFor({ state: 'detached' });
  await check(page);
  await notice('versión nueva').waitFor();
});

test('en Mac explica cómo terminar antes de cerrarse', async (t) => {
  const { tell, asked, notice } = await openApp(t, { automatic: false });
  await tell({ step: 'ready', next: '9.9.9', percent: null });
  const ready = notice('arrastr');
  await ready.waitFor();
  assert.match(await ready.textContent(), /Aplicaciones.*Reemplazar/);
  await ready.getByText('Instalar', { exact: true }).click();
  assert.deepEqual(await asked(), ['update:install']);
});

test('si no se pudo consultar, dice por qué', async (t) => {
  const { page, toastSays } = await openApp(t, { error: 'No pude fijarme si hay una versión nueva.' });
  await check(page);
  await toastSays('No pude fijarme');
  await openSettings(page, 'Versión');
  assert.equal(await page.isDisabled('#check-updates'), false);
});
