import test from 'node:test';
import assert from 'node:assert/strict';
import { cableInfo } from '../../src/shared/cable.js';
import { addFiles, fixture, launch, meter, newProfile, pad, savedState } from './helpers.js';
import { change, launchSimulated, lit, notices, start, waitStatus } from './simulation.js';

const CABLE = 'CABLE Input (VB-Audio Virtual Cable)';

const sinks = (page) => page.evaluate(() => window.simulation.contexts
  .filter((context) => context.state !== 'closed')
  .map(({ sinkId, state }) => ({ sink: typeof sinkId === 'string' ? sinkId : sinkId.type, state })));

/** El texto cambia en el momento; soltar el cable tarda un poco más. */
const waitCableReleased = (page) => page.waitForFunction(() => window.simulation.contexts
  .some(({ state, sinkId }) => state !== 'closed' && sinkId.type === 'none'));

test('sin cable el aire queda mudo, se avisa y no se ofrece ninguna salida real', async (t) => {
  const { page, problems } = await launchSimulated(t);
  assert.deepEqual(await sinks(page), [{ sink: 'none', state: 'running' }, { sink: '', state: 'running' }]);
  assert.equal(await lit(page), 0);
  const { name } = cableInfo(process.platform);
  assert.ok((await notices(page)).includes(name));
  assert.equal(await page.getByRole('button', { name: `Descargar ${name}` }).count(), 1);
  assert.deepEqual(
    await page.locator('#cable-select option').allTextContents(),
    ['No hay ningún cable instalado', 'Apagada: no mandar nada'],
  );
  await page.locator('.notice').getByText('Volver a buscar').click();
  await page.waitForSelector('.toast');
  await addFiles(page, [fixture('bocina.wav')]);
  await pad(page, 'bocina').locator('.pad-key').click();
  await page.waitForTimeout(150);
  assert.equal(await meter(page, '#air-meter'), 0);
  assert.equal((await sinks(page))[0].sink, 'none');
  assert.deepEqual(problems, []);
});

test('el cable se usa al aparecer, se suelta al desconectarse y se retoma al volver', async (t) => {
  const { page, hasDigital, problems } = await start(t);
  if (!hasDigital) return;
  await addFiles(page, [fixture('bocina.wav')]);
  await change(page, { cable: true });
  await waitStatus(page, 'Tu voz y los sonidos salen por CABLE Input');
  assert.equal(await lit(page), 1);
  const [{ sink }] = await sinks(page);
  assert.ok(sink.length > 20, sink);
  await pad(page, 'bocina').locator('.pad-key').click();
  await page.waitForTimeout(150);
  assert.ok(await meter(page, '#air-meter') > 0.3);

  await change(page, { cable: false });
  await waitStatus(page, 'Nadie te escucha');
  assert.equal((await sinks(page))[0].sink, 'none');
  assert.equal(await lit(page), 0);
  assert.equal(await page.locator('.pad.playing').count(), 1, 'el resto sigue andando');

  await change(page, { cable: true });
  await waitStatus(page, 'Tu voz y los sonidos salen por CABLE Input');
  assert.equal((await sinks(page))[0].sink, sink);

  await page.click('#mic-mute');
  assert.match(await page.textContent('#status'), /Tu voz está silenciada/);
  await page.selectOption('#cable-select', 'none');
  await waitStatus(page, 'apagada');
  await waitCableReleased(page);
  assert.equal((await sinks(page))[0].sink, 'none');
  assert.deepEqual(problems, []);
});

test('Encendido y Apagado muestran cómo está, se tocan, y al encender vuelve el cable elegido', async (t) => {
  const { page, profile, hasDigital, problems } = await start(t);
  if (!hasDigital) return;
  const power = (name) => page.locator('#sign').getByRole('button', { name, exact: true });
  const current = () => page.locator('#sign [aria-pressed=true]').allTextContents();
  assert.deepEqual(await page.locator('#sign button').allTextContents(), ['Encendido', 'Apagado'], 'siempre se ven las dos');
  assert.deepEqual(await current(), ['Apagado']);
  // Sin cable no hay forma de encender: busca de nuevo y dice qué falta.
  await power('Encendido').click();
  await page.waitForSelector('.toast');
  assert.deepEqual(await current(), ['Apagado']);

  await change(page, { cable: true });
  await waitStatus(page, 'salen por CABLE Input');
  assert.deepEqual(await current(), ['Encendido']);
  await page.selectOption('#cable-select', { label: CABLE });
  const chosen = await page.inputValue('#cable-select');
  assert.notEqual(chosen, '');
  await page.waitForSelector('#sign.lit');

  await power('Apagado').click();
  assert.deepEqual(await current(), ['Apagado']);
  assert.match(await page.textContent('#status'), /apagada/, 'lo dice en el momento');
  assert.equal(await page.inputValue('#cable-select'), 'none');
  await waitCableReleased(page);

  await power('Encendido').click();
  assert.doesNotMatch(await page.textContent('#status'), /apagada/);
  assert.doesNotMatch(await page.locator('#cable-select option:checked').textContent(), /desconectado/);
  await page.waitForSelector('#sign.lit');
  assert.deepEqual(await current(), ['Encendido']);
  assert.equal(await page.inputValue('#cable-select'), chosen);

  // Apagar desde el selector es lo mismo.
  await page.selectOption('#cable-select', 'none');
  await waitStatus(page, 'apagada');
  assert.equal(savedState(profile).settings.lastCable.label, CABLE);
  await power('Encendido').click();
  await page.waitForSelector('#sign.lit');
  assert.equal(await page.inputValue('#cable-select'), chosen);
  assert.deepEqual(problems, []);
});

test('dice Encendido apenas sale audio por el cable, aunque el micrófono tarde en abrirse', async (t) => {
  const { page, hasDigital } = await start(t);
  if (!hasDigital) return;
  await change(page, { micOut: true });
  await page.waitForFunction(() => /micrófono/i.test(document.querySelector('#notices').textContent));
  await change(page, { cable: true, micOut: false, micDelayMs: 5000 });
  await page.waitForSelector('#sign.lit', { timeout: 4000 });
  assert.match(await page.textContent('#status'), /Ya sale audio por el cable/);
  await waitStatus(page, 'Tu voz y los sonidos salen por CABLE Input');
  assert.equal(await lit(page), 1);
});

test('si el audio no llega a la otra punta, no manda nada, avisa y reintenta solo', async (t) => {
  const { page, hasDigital } = await start(t);
  if (!hasDigital) return;
  await addFiles(page, [fixture('bocina.wav')]);
  await change(page, { cable: true, taken: true });
  await page.waitForFunction(() => /no llega/.test(document.querySelector('#notices').textContent));
  assert.equal(await lit(page), 0);
  assert.equal((await sinks(page))[0].sink, 'none');
  await pad(page, 'bocina').locator('.pad-key').click();
  await page.waitForTimeout(150);
  assert.equal(await meter(page, '#air-meter'), 0);
  // El otro programa suelta el cable: Windows no avisa, así que no hay ningún evento.
  await page.evaluate(() => {
    window.simulation.taken = false;
  });
  await page.waitForFunction(() => document.querySelector('#sign.lit'), null, { timeout: 15000 });
});

test('si cambian los dispositivos, corta al instante y vuelve a comprobar el cable', async (t) => {
  const { page, hasDigital } = await start(t);
  if (!hasDigital) return;
  await change(page, { cable: true });
  await waitStatus(page, 'salen por CABLE Input');
  assert.equal(await lit(page), 1);
  const litAfter = await page.evaluate(() => {
    window.simulation.set({ taken: true });
    return Boolean(document.querySelector('#sign.lit'));
  });
  assert.equal(litAfter, false);
  await page.waitForFunction(() => /no llega/.test(document.querySelector('#notices').textContent));
  assert.equal((await sinks(page))[0].sink, 'none');
});

test('la música de otro programa en el cable no se confunde con la señal de prueba', async (t) => {
  const { page, hasDigital } = await start(t);
  if (!hasDigital) return;
  await change(page, { cable: true, taken: true, noise: true });
  await page.waitForFunction(() => /no llega/.test(document.querySelector('#notices').textContent));
  assert.equal(await lit(page), 0);
  // Con la misma música de fondo, la señal propia sí se tiene que reconocer.
  await change(page, { taken: false });
  await page.waitForFunction(() => document.querySelector('#sign.lit'), null, { timeout: 15000 });
});

test('un micrófono ocupado se retoma solo cuando se libera, sin tocar la ventana', async (t) => {
  const { page } = await launchSimulated(t);
  await change(page, { micTaken: true, micOut: true });
  await page.waitForFunction(() => /micrófono/i.test(document.querySelector('#notices').textContent));
  await change(page, { micOut: false });
  await page.waitForFunction(() => /No pude abrir/.test(document.querySelector('#notices').textContent));
  await page.waitForFunction(() => Number(document.querySelector('#mic-meter').style.getPropertyValue('--level')) === 0);
  await page.evaluate(() => {
    window.simulation.micTaken = false;
  });
  await page.waitForFunction(
    () => Number(document.querySelector('#mic-meter').style.getPropertyValue('--level')) > 0, null, { timeout: 15000 },
  );
  assert.doesNotMatch(await notices(page), /micrófono/i);
});

test('sin permiso de micrófono lo dice, y no le echa la culpa al cable', async (t) => {
  const { page, hasDigital } = await start(t);
  if (!hasDigital) return;
  await change(page, { micDenied: true, micOut: true });
  await page.waitForFunction(() => /micrófono/i.test(document.querySelector('#notices').textContent));
  // Para comprobar el cable hay que escuchar la otra punta, y eso también necesita el permiso.
  await change(page, { micOut: false, cable: true });
  await page.waitForFunction(() => /no me deja usar el micrófono/.test(document.querySelector('#notices').textContent));
  assert.doesNotMatch(await notices(page), /otro programa|no llega/);
  assert.equal(await lit(page), 0);
});

test('si se traba solo el monitor, lo que escuchan los amigos no se corta', async (t) => {
  const { page, hasDigital } = await start(t);
  if (!hasDigital) return;
  await addFiles(page, [fixture('bocina.wav')]);
  await change(page, { cable: true });
  await waitStatus(page, 'salen por CABLE Input');
  await page.evaluate(() => window.simulation.contexts[1].close());
  // El control corre cada 2 s: la bocina, que dura 2 s, tiene que seguir sonando cuando actúe.
  let rebuilt = false;
  for (let i = 0; i < 40 && !rebuilt; i += 1) {
    if (i % 10 === 0) await pad(page, 'bocina').locator('.pad-key').click();
    await page.waitForTimeout(100);
    rebuilt = await page.evaluate(() => window.simulation.contexts.length === 3);
  }
  assert.ok(rebuilt, 'el monitor no se rearmó');
  assert.ok(await meter(page, '#air-meter') > 0.3, 'el aire se cortó');
  assert.equal(await lit(page), 1);
});

test('la salida del cable no se ofrece como micrófono ni el cable como monitor', async (t) => {
  const { page, hasDigital } = await start(t);
  if (!hasDigital) return;
  await change(page, { cable: true });
  await waitStatus(page, 'salen por CABLE Input');
  for (const id of ['#mic-select', '#monitor-select']) {
    const options = await page.locator(`${id} option`).allTextContents();
    assert.ok(options.length > 1 && !options.some((text) => /CABLE/.test(text)), options.join());
  }
  assert.ok((await page.locator('#cable-select option').allTextContents()).includes(CABLE));
});

test('si la salida por defecto queda en el cable, avisa y enmudece el monitor', async (t) => {
  const { page, hasDigital } = await start(t);
  if (!hasDigital) return;
  await change(page, { cable: true, defaultIsCable: true });
  await page.waitForFunction(() => /por defecto del sistema quedó en el cable/.test(document.querySelector('#notices').textContent));
  assert.equal((await sinks(page))[1].sink, 'none');
  await change(page, { defaultIsCable: false });
  await page.waitForFunction(() => !document.querySelector('#notices').textContent);
  assert.equal((await sinks(page))[1].sink, '');
});

test('si se desconecta el micrófono avisa, los sonidos siguen y al volver se reconecta', async (t) => {
  const { page, problems } = await launchSimulated(t);
  await addFiles(page, [fixture('bocina.wav')]);
  await page.waitForFunction(() => Number(document.querySelector('#mic-meter').style.getPropertyValue('--level')) > 0);
  await change(page, { micOut: true });
  await page.waitForFunction(() => /micrófono/i.test(document.querySelector('#notices').textContent));
  await page.waitForFunction(() => Number(document.querySelector('#mic-meter').style.getPropertyValue('--level')) === 0);
  await pad(page, 'bocina').locator('.pad-key').click();
  await page.waitForTimeout(150);
  assert.ok(await meter(page, '#sounds-meter') > 0.3);
  await change(page, { micOut: false });
  await page.waitForFunction(() => !/micrófono/i.test(document.querySelector('#notices').textContent));
  await page.waitForFunction(() => Number(document.querySelector('#mic-meter').style.getPropertyValue('--level')) > 0);
  assert.deepEqual(problems, []);
});

test('si el audio se traba, se rearma solo y vuelve a los mismos dispositivos', async (t) => {
  const { page, hasDigital } = await start(t);
  if (!hasDigital) return;
  await addFiles(page, [fixture('bocina.wav')]);
  await change(page, { cable: true });
  await waitStatus(page, 'salen por CABLE Input');
  const before = await sinks(page);
  await page.evaluate(() => Promise.all(window.simulation.contexts.map((context) => context.close())));
  await page.waitForFunction(
    () => window.simulation.contexts.filter((c) => c.state === 'running' && c.sinkId.type !== 'none').length === 2,
    null, { timeout: 8000 },
  );
  assert.deepEqual(await sinks(page), before);
  await waitStatus(page, 'salen por CABLE Input');
  await pad(page, 'bocina').locator('.pad-key').click();
  await page.waitForTimeout(150);
  assert.ok(await meter(page, '#air-meter') > 0.3);
  assert.ok(await meter(page, '#mic-meter') > 0, 'el micrófono tiene que volver');
});

test('el limitador no satura en el peor caso y no altera una voz normal', async (t) => {
  const { page } = await launch(t, newProfile(t));
  const peaks = await page.evaluate(async () => {
    const { buildAirGraph } = await import('app://botonera/renderer/audio-engine.js');
    const render = async (connect) => {
      const context = new OfflineAudioContext(2, 96000, 48000);
      const graph = buildAirGraph(context);
      graph.output.connect(context.destination);
      connect((target, frequency, amplitude, at = 0) => {
        const tone = new OscillatorNode(context, { frequency, type: 'square' });
        tone.connect(new GainNode(context, { gain: amplitude })).connect(target);
        tone.start(at);
      }, graph);
      const samples = (await context.startRendering()).getChannelData(0);
      return samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
    };
    return {
      voice: await render((tone, { mic }) => tone(mic, 300, 0.5)),
      worst: await render((tone, { mic, sounds }) => {
        tone(mic, 300, 2);
        for (let i = 0; i < 6; i += 1) tone(sounds, 200 + i * 111, 1.5, 0.5);
      }),
    };
  });
  assert.ok(peaks.worst < 1, `pico ${peaks.worst}`);
  assert.ok(Math.abs(peaks.voice - 0.5) < 0.06, `voz ${peaks.voice}`);
});
