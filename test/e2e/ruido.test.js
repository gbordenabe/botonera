// El filtro de ruido actúa solo sobre el micrófono, antes de mezclarlo con los sonidos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addFiles, fixture, inSettings, pad } from './helpers.js';
import { lit, notices } from './simulation.js';
import { listen, onAir, speak } from './voice.js';

const filterNoise = (page, on) => inSettings(page, 'Audio', () => page.setChecked('#noise', on));

/** Espera a que el medidor del micrófono marque fuerte (más de -30 dB). */
const waitSound = (page) => page.waitForFunction(
  () => Number(document.querySelector('#mic-meter').style.getPropertyValue('--level')) > 0.5,
);

/**
 * Espera a que el filtro esté listo y pase medio segundo casi en silencio: entran varias teclas, si no
 * se filtraran. Cuenta con el reloj del audio, porque mientras se arma el filtro se frena, y el medidor
 * congelado puede parecer silencio. En una computadora lenta son varios segundos.
 */
async function waitSilence(page) {
  await page.evaluate(() => {
    window.quietSince = null;
  });
  await page.waitForFunction(() => {
    const filter = window.simulation.worklets.at(-1);
    const level = Number(document.querySelector('#mic-meter').style.getPropertyValue('--level'));
    if (!filter?.ready || filter.context.state === 'closed' || level > 0.3) {
      window.quietSince = null;
      return false;
    }
    window.quietSince ??= filter.context.currentTime;
    return filter.context.currentTime - window.quietSince > 0.5;
  }, null, { timeout: 40000 });
}

test('saca el teclado, deja la voz y no toca los sonidos de la botonera', async (t) => {
  const { page, hasDigital, problems } = await onAir(t, { soundsVolume: 0.5 });
  if (!hasDigital) return;
  await addFiles(page, [fixture('bocina.wav')]);
  async function measure() {
    const levels = {};
    await speak(page, 'teclado');
    await page.waitForTimeout(400);
    levels.keys = await listen(page, 1.5);
    await speak(page, 'voz');
    await page.waitForTimeout(400);
    // La grabación dura 8 s y se repite: entera, el nivel no depende de en qué parte se empieza.
    levels.voice = await listen(page, 8);
    await speak(page, 'silencio');
    await page.waitForTimeout(400);
    await pad(page, 'bocina').locator('.pad-key').click();
    levels.sound = await listen(page, 1.5);
    await page.click('#stop-all');
    return levels;
  }
  const before = await measure();
  await speak(page, 'teclado');
  await filterNoise(page, true);
  await waitSilence(page);
  const after = await measure();
  t.diagnostic(JSON.stringify({ before, after }));
  assert.ok(before.keys - after.keys > 20, `teclado: de ${before.keys} a ${after.keys} dB`);
  assert.ok(Math.abs(before.voice - after.voice) < 3, `voz: de ${before.voice} a ${after.voice} dB`);
  assert.ok(Math.abs(before.sound - after.sound) < 1, `sonido: de ${before.sound} a ${after.sound} dB`);
  assert.equal(await lit(page), 1);
  assert.deepEqual(problems, []);
});

test('prender y apagar varias veces queda como dice la casilla y no reabre el micrófono', async (t) => {
  const { page, hasDigital } = await onAir(t);
  if (!hasDigital) return;
  await speak(page, 'teclado');
  const opened = await page.evaluate(() => window.simulation.micOpened);
  await inSettings(page, 'Audio', async () => {
    for (let i = 0; i < 5; i += 1) await page.click('#noise');
  });
  assert.equal(await page.isChecked('#noise'), true);
  await waitSilence(page);
  await filterNoise(page, false);
  await waitSound(page);
  assert.equal(await page.evaluate(() => window.simulation.micOpened), opened);
  assert.equal(await lit(page), 1);
});

test('queda guardado, y si el audio se traba el filtro vuelve solo', async (t) => {
  const { page, hasDigital } = await onAir(t, { noiseSuppression: true });
  if (!hasDigital) return;
  assert.equal(await page.isChecked('#noise'), true);
  const check = async () => {
    await speak(page, 'teclado');
    await waitSilence(page);
    await speak(page, 'voz');
    await waitSound(page);
  };
  await check();
  await page.evaluate(() => window.simulation.contexts[0].close());
  await page.waitForFunction(() => window.simulation.contexts.length === 3, null, { timeout: 8000 });
  await page.waitForSelector('#sign.lit', { timeout: 8000 });
  await check();
});

test('nada reabre la salida una vez comprobado el cable', async (t) => {
  const { page, hasDigital } = await onAir(t);
  if (!hasDigital) return;
  const loads = () => page.evaluate(() => window.simulation.firstLoads.map(({ sink }) => sink.type ?? 'una salida real'));
  await speak(page, 'teclado');
  await filterNoise(page, true);
  await waitSilence(page);
  assert.deepEqual(await loads(), ['none']);
  await page.evaluate(() => window.simulation.contexts[0].close());
  await page.waitForFunction(() => window.simulation.contexts.length === 3, null, { timeout: 8000 });
  await page.waitForSelector('#sign.lit', { timeout: 8000 });
  assert.deepEqual(await loads(), ['none', 'none']);
});

test('si la computadora no llega, avisa cada vez que se prende el filtro', async (t) => {
  const { page, hasDigital } = await onAir(t);
  if (!hasDigital) return;
  const overload = async (count) => {
    await page.waitForFunction((expected) => window.simulation.worklets.length === expected, count);
    await page.evaluate(() => window.simulation.worklets.at(-1).port.dispatchEvent(
      new MessageEvent('message', { data: { type: 'overload', load: 0.95 } }),
    ));
    await page.waitForFunction(() => /no llega/.test(document.querySelector('#notices').textContent));
  };
  await speak(page, 'teclado');
  await filterNoise(page, true);
  await waitSilence(page);
  await overload(1);
  await filterNoise(page, false);
  assert.doesNotMatch(await notices(page), /no llega/);
  await filterNoise(page, true);
  await waitSilence(page);
  await overload(2);
});

test('si el filtro no carga, la voz sale igual, avisa y se puede reintentar', async (t) => {
  const { page, hasDigital } = await onAir(t);
  if (!hasDigital) return;
  await speak(page, 'teclado');
  await page.evaluate(() => {
    window.realFetch = window.fetch;
    window.fetch = () => Promise.reject(new Error('simulado'));
  });
  await filterNoise(page, true);
  await page.waitForFunction(() => /filtro de ruido/.test(document.querySelector('#notices').textContent));
  await waitSound(page);
  assert.equal(await lit(page), 1);
  await page.evaluate(() => {
    window.fetch = window.realFetch;
  });
  await filterNoise(page, false);
  assert.doesNotMatch(await notices(page), /filtro de ruido/);
  await filterNoise(page, true);
  await waitSilence(page);
  assert.doesNotMatch(await notices(page), /filtro de ruido/);
});
