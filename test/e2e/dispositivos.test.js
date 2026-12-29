import test from 'node:test';
import assert from 'node:assert/strict';
import { addFiles, fixture, launch, meter, newProfile, pad } from './helpers.js';

const CABLE = 'CABLE Input (VB-Audio Virtual Cable)';

/** Corre en la página antes que la app: permite enchufar y desenchufar dispositivos de mentira. */
function simulate() {
  const devices = navigator.mediaDevices;
  const enumerate = devices.enumerateDevices.bind(devices);
  const getUserMedia = devices.getUserMedia.bind(devices);
  const contexts = [];
  const world = new AudioContext({ sinkId: { type: 'none' } });
  const taps = new Map();
  window.AudioContext = class extends AudioContext {
    constructor(options) {
      super(options);
      contexts.push(this);
      taps.set(this, new MediaStreamAudioDestinationNode(this));
    }
  };
  // La otra punta del cable: lo que un contexto manda a su salida se puede escuchar por acá.
  const { connect } = AudioNode.prototype;
  AudioNode.prototype.connect = function patched(target, ...rest) {
    if (target instanceof AudioDestinationNode && taps.has(this.context)) connect.call(this, taps.get(this.context));
    return connect.call(this, target, ...rest);
  };
  devices.getUserMedia = async (constraints) => {
    if (window.simulation.micTaken) throw new DOMException('Ocupado', 'NotReadableError');
    if (constraints.audio?.deviceId?.exact !== 'salida-cable') {
      // Se abre el micrófono real, pero la voz es de mentira: el de verdad puede estar silenciado.
      const real = await getUserMedia(constraints);
      real.getTracks().forEach((track) => track.stop());
      const voice = new OscillatorNode(world, { frequency: 200 });
      const mic = new MediaStreamAudioDestinationNode(world);
      connect.call(voice, mic);
      voice.start();
      return mic.stream;
    }
    const cable = (await devices.enumerateDevices()).find((device) => /^CABLE Input/.test(device.label));
    const air = contexts.find((context) => context.state !== 'closed' && context.sinkId === cable.deviceId);
    const heard = new MediaStreamAudioDestinationNode(world);
    if (air && !window.simulation.taken) connect.call(new MediaStreamAudioSourceNode(world, { mediaStream: taps.get(air).stream }), heard);
    if (window.simulation.noise) {
      // Ruido de banda ancha que pasa de casi nada a fuerte cada 0,3 s: como música con platillos.
      const buffer = new AudioBuffer({ length: 57600, sampleRate: 48000 });
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i += 1) samples[i] = (Math.random() - 0.5) * (i % 28800 < 14400 ? 0.002 : 0.2);
      const music = new AudioBufferSourceNode(world, { buffer, loop: true });
      connect.call(music, heard);
      music.start();
    }
    return heard.stream;
  };
  window.simulation = {
    contexts,
    cable: false,
    taken: false,
    noise: false,
    micTaken: false,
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

/** Pone el cable en automático recién con la simulación andando: así nunca se abre el real. */
async function launchSimulated(t, settings) {
  const session = await launch(t, newProfile(t, settings), { init: simulate });
  await session.page.selectOption('#cable-select', '');
  await waitStatus(session.page, 'falta el cable');
  return session;
}

async function start(t, settings) {
  const session = await launchSimulated(t, settings);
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
  const { page, problems } = await launchSimulated(t);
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
