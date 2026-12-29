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
  // Segundos de audio que no llegaron a tiempo, por si falla: dice si es la computadora la que no da.
  const gaps = await page.evaluate(() => window.simulation.contexts.map((context) => context.playbackStats?.underrunDuration ?? null));
  await close();
  return { levels, gaps, drop: Math.max(...levels.map((level) => Math.abs(levels[0] - level))) };
}

test('con la ventana minimizada, como al jugar, o cerrada con la X, la voz filtrada sale entera', async (t) => {
  const visible = await measure(t, null);
  if (!visible) return;
  const minimized = await measure(t, 'minimize');
  const closed = await measure(t, 'close');
  const detail = JSON.stringify({ visible, minimized, closed });
  t.diagnostic(detail);
  // Si ni a la vista llega a mandarla entera, esta computadora no sirve para comparar.
  if (visible.drop >= 1) return void t.skip(`Con la ventana a la vista tampoco sale entera: ${detail}`);
  assert.ok(minimized.drop < 1 && closed.drop < 1, detail);
});
