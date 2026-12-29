// El filtro de ruido actúa solo sobre el micrófono, antes de mezclarlo con los sonidos.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { addFiles, fixture, pad } from './helpers.js';
import { change, lit, notices, start, waitStatus } from './simulation.js';

const VOICE = fs.readFileSync(fixture('voz.mp3')).toString('base64');

/** Pone en el micrófono una voz grabada, golpes de teclado o silencio. */
const speak = (page, what) => page.evaluate(async ({ kind, voice }) => {
  let samples = new Float32Array(48000);
  if (kind === 'voz') {
    const bytes = Uint8Array.from(atob(voice), (char) => char.charCodeAt(0));
    samples = (await new OfflineAudioContext(1, 1, 48000).decodeAudioData(bytes.buffer)).getChannelData(0);
  }
  if (kind === 'teclado') {
    // Una tecla cada 0,15 s: un golpe seco de ruido que se apaga en unos milisegundos.
    samples = Float32Array.from({ length: 48000 * 1.5 }, (_, i) => (Math.random() - 0.5) * 0.8 * Math.exp(-(i % 7200) / 240));
  }
  window.simulation.speak(samples);
}, { kind: what, voice: VOICE });

const listen = (page, seconds) => page.evaluate((value) => window.simulation.listen(value), seconds);

/** Espera a que el medidor del micrófono marque fuerte (más de -30 dB). */
const waitSound = (page) => page.waitForFunction(
  () => Number(document.querySelector('#mic-meter').style.getPropertyValue('--level')) > 0.5,
);

/** Espera medio segundo seguido casi en silencio: entran varias teclas, si no se filtraran. */
async function waitSilence(page) {
  await page.evaluate(() => {
    window.quietSince = null;
  });
  await page.waitForFunction(() => {
    const level = Number(document.querySelector('#mic-meter').style.getPropertyValue('--level'));
    window.quietSince = level > 0.3 ? null : window.quietSince ?? performance.now();
    return window.quietSince !== null && performance.now() - window.quietSince > 500;
  }, null, { timeout: 10000 });
}

async function onAir(t, settings) {
  const session = await start(t, settings);
  if (!session.hasDigital) return session;
  await change(session.page, { cable: true });
  await waitStatus(session.page, 'salen por CABLE Input');
  return session;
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
  await page.check('#noise');
  await waitSilence(page);
  const after = await measure();
  t.diagnostic(JSON.stringify({ before, after }));
  assert.ok(before.keys - after.keys > 20, `teclado: de ${before.keys} a ${after.keys} dB`);
  assert.ok(Math.abs(before.voice - after.voice) < 3, `voz: de ${before.voice} a ${after.voice} dB`);
  assert.ok(Math.abs(before.sound - after.sound) < 1, `sonido: de ${before.sound} a ${after.sound} dB`);
  assert.equal(await lit(page), 1);
  assert.deepEqual(problems, []);
});

test('con la ventana minimizada, como al jugar, o cerrada con la X, la voz filtrada sale entera', async (t) => {
  const { app, page, hasDigital } = await onAir(t, { noiseSuppression: true });
  if (!hasDigital) return;
  await speak(page, 'voz');
  await page.waitForTimeout(400);
  const levels = { visible: await listen(page, 8) };
  // Otra vez visible, al final: si ahí también baja, es la computadora que no llega y no la ventana.
  const steps = {
    minimizada: ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize(),
    cerrada: ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close(),
    'visible otra vez': ({ app: self }) => self.emit('second-instance'),
  };
  for (const [name, step] of Object.entries(steps)) {
    await app.evaluate(step);
    await page.waitForTimeout(1000);
    const shown = await app.evaluate(({ BrowserWindow }) => {
      const [window] = BrowserWindow.getAllWindows();
      return window.isVisible() && !window.isMinimized();
    });
    assert.equal(shown, name === 'visible otra vez', name);
    levels[name] = await listen(page, 8);
  }
  for (const level of Object.values(levels)) assert.ok(Math.abs(levels.visible - level) < 1, JSON.stringify(levels));
});

test('prender y apagar varias veces queda como dice la casilla y no reabre el micrófono', async (t) => {
  const { page, hasDigital } = await onAir(t);
  if (!hasDigital) return;
  await speak(page, 'teclado');
  const opened = await page.evaluate(() => window.simulation.micOpened);
  for (let i = 0; i < 5; i += 1) await page.click('#noise');
  assert.equal(await page.isChecked('#noise'), true);
  await waitSilence(page);
  await page.click('#noise');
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
  await page.check('#noise');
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
  await page.check('#noise');
  await waitSilence(page);
  await overload(1);
  await page.uncheck('#noise');
  assert.doesNotMatch(await notices(page), /no llega/);
  await page.check('#noise');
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
  await page.check('#noise');
  await page.waitForFunction(() => /filtro de ruido/.test(document.querySelector('#notices').textContent));
  await waitSound(page);
  assert.equal(await lit(page), 1);
  await page.evaluate(() => {
    window.fetch = window.realFetch;
  });
  await page.uncheck('#noise');
  assert.doesNotMatch(await notices(page), /filtro de ruido/);
  await page.check('#noise');
  await waitSilence(page);
  assert.doesNotMatch(await notices(page), /filtro de ruido/);
});
