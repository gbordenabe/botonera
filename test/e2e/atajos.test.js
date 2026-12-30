// Usa teclas reales de Windows. Corre aparte: las otras pruebas abren ventanas que roban el foco.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { addFiles, fixture, launch, meter, newProfile, pad, waitForPads } from './helpers.js';

const skip = process.platform !== 'win32' && 'Solo en Windows';

async function pressKeys(combos, { game = true, holdMs = 60 } = {}) {
  const script = path.join(import.meta.dirname, 'teclas.ps1');
  const { stdout } = await promisify(execFile)('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Combos', combos, '-SostenerMs', String(holdMs),
    ...(game ? ['-Juego'] : []),
  ]);
  const result = JSON.parse(stdout);
  assert.equal(result.adelante, game ? 'Juego de prueba' : 'Botonera', 'la ventana de prueba no quedó adelante');
  return result.recibidas;
}

async function assign(page, name, combo) {
  await pad(page, name).getByText('Editar').click();
  await page.click('#sound-dialog .shortcut-field button:nth-of-type(1)');
  await page.waitForSelector('#sound-dialog .capturing');
  await page.keyboard.press(combo);
}
const message = (page) => page.textContent('#sound-dialog .shortcut-field .hint');
const closeEditor = (page) => page.click('#sound-dialog [data-cancel]');

test('atajos globales con un juego adelante y la app minimizada', { skip }, async (t) => {
  const profile = newProfile(t, { stopShortcut: 'Ctrl+Shift+F9' });
  const { app, page, problems, close } = await launch(t, profile, { inView: true });
  await addFiles(page, [fixture('bocina.wav'), fixture('risas.mp3'), fixture('grillo.ogg'), fixture('gol.m4a')]);
  await page.evaluate(() => {
    window.fired = [];
    window.botonera.onShortcut((target) => window.fired.push(target));
  });
  const ids = await page.locator('.pad').evaluateAll((nodes) => nodes.map((node) => node.dataset.id));
  const fired = () => page.evaluate(() => window.fired.splice(0));

  await assign(page, 'bocina', 'Control+Digit1');
  await page.waitForFunction(() => document.querySelector('#sound-dialog .shortcut-value').textContent === 'Ctrl + 1');
  await closeEditor(page);
  await assign(page, 'risas', 'F6');
  await closeEditor(page);
  await assign(page, 'grillo', 'Numpad4');
  assert.match(await message(page), /Bloq Num/);
  await closeEditor(page);

  await assign(page, 'gol', 'KeyG');
  assert.match(await message(page), /Ctrl o Alt/);
  await page.keyboard.press('Control+Shift+F9');
  await page.waitForFunction(() => /ya lo usa «Detener audio actual»/.test(document.querySelector('#sound-dialog .hint').textContent));
  await closeEditor(page);

  await t.test('disparan sin que la tecla llegue al juego', async () => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize());
    const received = await pressKeys('Ctrl+1 F6 num4 2');
    assert.deepEqual(await fired(), ids.slice(0, 3));
    assert.equal(await page.locator('.pad.playing').count(), 3);
    assert.ok(!received.includes('F6') && !received.includes('D1'), received.join());
    assert.ok(received.includes('D2'), 'las teclas sin atajo sí llegan al juego');
    await pressKeys('Ctrl+Shift+F9');
    assert.deepEqual(await fired(), ['stop']);
    assert.equal(await page.locator('.pad.playing').count(), 0);
  });

  await t.test('mantener apretado dispara una sola vez', async () => {
    await pressKeys('F6', { holdMs: 900 });
    assert.deepEqual(await fired(), [ids[1]]);
  });

  await t.test('al capturar, un atajo ya usado se detecta con teclas reales', async () => {
    await app.evaluate(({ BrowserWindow, app: electronApp }) => {
      const [window] = BrowserWindow.getAllWindows();
      window.restore();
      electronApp.focus({ steal: true });
      window.focus();
    });
    await assign(page, 'gol', 'ControlLeft');
    await pressKeys('Ctrl+1', { game: false });
    assert.match(await message(page), /ya lo usa «bocina»/);
    assert.deepEqual(await fired(), []);
    await closeEditor(page);
  });

  await t.test('asignar un atajo manteniendo la tecla no dispara el sonido', async () => {
    await assign(page, 'gol', 'ControlLeft');
    await pressKeys('Ctrl+2', { game: false, holdMs: 900 });
    await page.waitForFunction(() => document.querySelector('#sound-dialog .shortcut-value').textContent === 'Ctrl + 2');
    assert.deepEqual(await fired(), []);
    await page.click('#sound-dialog .shortcut-field button:nth-of-type(2)');
    await closeEditor(page);
  });

  await t.test('un atajo que tiene otro programa figura ocupado', async (st) => {
    const other = await launch(st, newProfile(st, { stopShortcut: 'Ctrl+Shift+F10' }));
    await assign(page, 'gol', 'Control+Shift+F10');
    await page.waitForFunction(() => /ocupado/.test(document.querySelector('#sound-dialog .hint').textContent));
    await closeEditor(page);
    await other.close();
  });

  await t.test('andan con otro tablero abierto, no si están archivados, y al reabrir siguen guardados', async () => {
    await page.click('#new-board');
    await page.fill('#name-dialog input', 'Otro');
    await page.keyboard.press('Enter');
    await waitForPads(page, 0);
    assert.ok(!(await pressKeys('F6')).includes('F6'));
    assert.deepEqual(await fired(), [ids[1]]);
    assert.ok(await meter(page, '#sounds-meter') > 0, 'suena aunque su tablero no esté abierto');

    await page.evaluate((id) => window.botonera.updateSounds([id], { archived: true }), ids[1]);
    assert.deepEqual(await pressKeys('F6'), ['F6'], 'sin atajo, la tecla vuelve a llegar al juego');
    assert.deepEqual(await fired(), []);
    await page.evaluate((id) => window.botonera.updateSounds([id], { archived: false }), ids[1]);
    await page.getByRole('button', { name: 'Mi tablero' }).click();
    await waitForPads(page, 4);
    assert.deepEqual(problems, []);
    await close();

    const again = await launch(t, profile, { inView: true });
    assert.deepEqual(await again.page.locator('.pad-shortcut').allTextContents(), ['Ctrl + 1', 'F6', 'Num 4']);
    await pressKeys('Ctrl+1');
    assert.equal(await again.page.locator('.pad.playing').count(), 1);
  });
});
