import test from 'node:test';
import assert from 'node:assert/strict';
import { addFiles, fixture, launch, meter, newProfile, pad } from './helpers.js';

const CABLE = 'CABLE Input (VB-Audio Virtual Cable)';

/** Corre en la página antes que la app: permite enchufar y desenchufar dispositivos de mentira. */
function simulate() {
  const devices = navigator.mediaDevices;
  const enumerate = devices.enumerateDevices.bind(devices);
  const contexts = [];
  window.AudioContext = class extends AudioContext {
    constructor(options) {
      super(options);
      contexts.push(this);
    }
  };
  window.simulation = {
    contexts,
    cable: false,
    micOut: false,
    defaultIsCable: false,
    set(changes) {
      Object.assign(this, changes);
      devices.dispatchEvent(new Event('devicechange'));
    },
  };
  devices.enumerateDevices = async () => {
    const { cable, micOut, defaultIsCable } = window.simulation;
    const label = 'CABLE Input (VB-Audio Virtual Cable)';
    // Hace de cable la salida digital, que no tiene parlantes: el micrófono no se escucha en la pieza.
    const real = (await enumerate())
      .map(({ kind, deviceId, label: name }) => ({ kind, deviceId, label: name }))
      .filter((device) => !/VB-Audio/i.test(device.label));
    const list = real
      .map((device) => (/Digital Output/i.test(device.label) ? { ...device, label } : device))
      .map((device) => (defaultIsCable && device.kind === 'audiooutput' && device.deviceId === 'default'
        ? { ...device, label: `Default - ${label}` } : device));
    if (cable) list.push({ kind: 'audioinput', deviceId: 'salida-cable', label: 'CABLE Output (VB-Audio Virtual Cable)' });
    return list.filter((device) => (cable || device.label !== label) && !(micOut && device.kind === 'audioinput'));
  };
}

const sinks = (page) => page.evaluate(() => window.simulation.contexts
  .filter((context) => context.state !== 'closed')
  .map(({ sinkId, state }) => ({ sink: typeof sinkId === 'string' ? sinkId : sinkId.type, state })));
const change = (page, changes) => page.evaluate((value) => window.simulation.set(value), changes);
const waitStatus = (page, text) => page.waitForFunction(
  (expected) => document.querySelector('#status').textContent.includes(expected), text, { timeout: 8000 },
);
const lit = (page) => page.locator('#sign.lit').count();
const notices = async (page) => (await page.locator('.notice p').allTextContents()).join(' | ');

async function start(t, settings) {
  const session = await launch(t, newProfile(t, settings), { init: simulate });
  const hasDigital = await session.page.evaluate(async () => {
    window.simulation.cable = true;
    const list = await navigator.mediaDevices.enumerateDevices();
    window.simulation.cable = false;
    return list.some((device) => device.kind === 'audiooutput' && device.label.startsWith('CABLE Input'));
  });
  if (!hasDigital) t.skip('Esta computadora no tiene una salida digital para hacer de cable');
  return { ...session, hasDigital };
}

test('sin cable el aire queda mudo, se avisa y no se ofrece ninguna salida real', async (t) => {
  const { page, problems } = await launch(t, newProfile(t), { init: simulate });
  assert.deepEqual(await sinks(page), [{ sink: 'none', state: 'running' }, { sink: '', state: 'running' }]);
  assert.equal(await lit(page), 0);
  assert.match(await notices(page), /VB-CABLE/);
  assert.equal(await page.getByRole('button', { name: 'Descargar VB-CABLE' }).count(), 1);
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
  assert.equal((await sinks(page))[0].sink, 'none');
  assert.deepEqual(problems, []);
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
  const { page, problems } = await launch(t, newProfile(t), { init: simulate });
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
