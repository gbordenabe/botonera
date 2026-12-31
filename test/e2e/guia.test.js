// «Cómo se usa»: los sonidos de práctica tienen que portarse igual que los de verdad.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  addFiles, launch, newProfile, savedState, tempDir, waitForPads, writeLongWav,
} from './helpers.js';

const NAMES = ['gol', 'risas', 'bocina'];

/** Qué se ve en cada sonido: si suena y qué turno tiene. */
const seen = (page, root) => page.locator(`${root} .pad`).evaluateAll((pads) => pads.map((pad) => {
  const turn = pad.querySelector('.pad-turn');
  return [pad.querySelector('.pad-name').textContent, pad.classList.contains('playing'), turn.hidden ? '' : turn.textContent];
}));

test('los sonidos de práctica se portan como los de verdad, y cuentan qué pasó', async (t) => {
  const dir = tempDir(t);
  const { page, problems } = await launch(t, newProfile(t));
  const files = NAMES.map((name) => path.join(dir, `${name}.wav`));
  files.forEach((file) => writeLongWav(file, 9));
  await addFiles(page, files);

  const steps = [['gol'], ['risas', 'right'], ['bocina', 'right'], ['gol', 'right'], ['gol'], ['bocina', 'right'], ['risas'], null];
  /** Hace todos los pasos en esos sonidos, y devuelve cómo quedaron después de cada uno. */
  async function perform(root, stop) {
    const states = [];
    for (const step of steps) {
      if (step) await page.locator(`${root} .pad-key`).filter({ hasText: step[0] }).click({ button: step[1] ?? 'left' });
      else await page.click(stop);
      await page.waitForTimeout(120);
      states.push([step?.join(' ') ?? 'detener', await seen(page, root), await page.isDisabled(stop)]);
    }
    return states;
  }
  const real = await perform('#pads', '#stop-all');
  await page.click('#how-to');
  const message = page.locator('#guide-dialog [data-message]');
  const first = await message.textContent();
  const practice = await perform('#practice', '#guide-dialog .stop');
  assert.deepEqual(practice, real);
  assert.notEqual(await message.textContent(), first);
  assert.equal(await page.locator('#pads .playing').count(), 0, 'practicar no hace sonar nada');

  // Al cerrar no queda nada sonando, y los de verdad siguen como estaban.
  await page.locator('#practice .pad-key').first().click();
  await page.click('#guide-dialog [data-cancel]');
  await waitForPads(page, 3);
  assert.equal(await page.isDisabled('#stop-all'), true);
  await page.click('#how-to');
  assert.equal(await page.locator('#practice .playing').count(), 0);
  assert.deepEqual(problems, []);
});

test('un tablero vacío ofrece ver cómo se usa, y dice qué elegir en Discord', async (t) => {
  const profile = newProfile(t);
  const { app, page } = await launch(t, profile);
  assert.equal(await page.locator('#guide-dialog').isVisible(), false, 'no se abre sola');
  await page.locator('#empty').getByRole('button', { name: 'Mirá cómo se usa' }).click();
  const guide = page.locator('#guide-dialog');
  assert.match(await guide.textContent(), process.platform === 'darwin' ? /BlackHole 2ch.*Studio/s : /CABLE Output.*Studio/s);
  // En la ventana más chica se tiene que poder leer todo, y cerrar.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(820, 600));
  await page.waitForFunction(() => window.innerWidth < 900);
  const fits = await guide.evaluate((node) => {
    const { top, bottom } = node.getBoundingClientRect();
    const done = node.querySelector('[data-cancel]').getBoundingClientRect();
    return top >= 0 && bottom <= window.innerHeight && done.bottom <= bottom && node.scrollWidth <= node.clientWidth;
  });
  assert.equal(fits, true);
  assert.equal(savedState(profile).boards[0].sounds.length, 0);
});
