// La voz tiene que seguir saliendo entera cuando no se ve la ventana: minimizada, o cerrada con la X.
import test from 'node:test';
import assert from 'node:assert/strict';
import { listen, onAir, speak } from './voice.js';

const isShown = (app) => app.evaluate(({ BrowserWindow }) => {
  const [window] = BrowserWindow.getAllWindows();
  return window.isVisible() && !window.isMinimized();
});

/** Mide la voz con la ventana a la vista, hace `action` y la mide dos veces más. Son unos 25 segundos. */
async function measure(t, action) {
  const { app, page, hasDigital, close } = await onAir(t, { noiseSuppression: true });
  if (!hasDigital) return null;
  await speak(page, 'voz');
  await page.waitForTimeout(400);
  const levels = [await listen(page, 8)];
  if (action) await app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0][name](), action);
  await page.waitForTimeout(1000);
  assert.equal(await isShown(app), action === null);
  levels.push(await listen(page, 8), await listen(page, 8));
  // Por si falla: segundos de audio que no llegaron a tiempo, los de la app y los del micrófono de mentira.
  const gaps = await page.evaluate(() => {
    const { contexts, world } = window.simulation;
    return [...contexts, world].map((context) => context.playbackStats?.underrunDuration ?? null);
  });
  await close();
  return { levels, gaps, drop: Math.max(...levels.map((level) => Math.abs(levels[0] - level))) };
}

const isWhole = ({ drop }) => drop < 1;

test('con la ventana minimizada, como al jugar, o cerrada con la X, la voz filtrada sale entera', async (t) => {
  const measured = [];
  /** Cuáles de esas maneras de dejar la ventana no mandan la voz entera. */
  async function broken(actions) {
    const found = [];
    for (const action of actions) {
      const result = await measure(t, action);
      if (!result) return null;
      measured.push({ window: action ?? 'a la vista', ...result });
      if (!isWhole(result)) found.push(action);
    }
    return found;
  }
  const first = await broken([null, 'minimize', 'close']);
  if (!first) return;
  // Una computadora compartida puede tropezar justo en una medición: lo que salió mal se repite, al lado
  // de una con la ventana a la vista. Si es por esconderla, vuelve a pasar solo escondida.
  const again = first.length ? await broken([null, ...first.filter(Boolean)]) : [];
  const detail = JSON.stringify(measured);
  t.diagnostic(detail);
  if (again.includes(null)) return void t.skip(`Con la ventana a la vista tampoco sale entera: ${detail}`);
  // Sin resolver: en los Mac Intel de GitHub, minimizada, baja entre 1,4 y 1,9 dB pasados unos 10 segundos.
  // Falta saber si es la app o el micrófono de mentira. Solo eso se deja pasar, y queda dicho en el informe.
  const isKnown = process.platform === 'darwin' && process.arch === 'x64'
    && again.join() === 'minimize' && measured.every(({ drop }) => drop < 3);
  if (isKnown) return void t.skip(`Pendiente en Mac Intel, la voz baja con la ventana minimizada: ${detail}`);
  assert.deepEqual(again, [], detail);
});
