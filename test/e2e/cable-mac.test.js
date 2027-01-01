// Manda audio por BlackHole y graba lo que sale por la otra punta, que es lo que escucha Discord.
// No tiene que haber una llamada en curso.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addFiles, chooseDevice, fixture, launch, newProfile, pad } from './helpers.js';
import { similarity, toneLevel } from './signal.js';

const only = { skip: process.platform !== 'darwin' && 'Solo en Mac' };
const RATE = 8000;
const TONE = 440;
const CABLE = 'BlackHole 2ch (Virtual)';

const inputs = (page) => page.evaluate(async () => (await navigator.mediaDevices.enumerateDevices())
  .filter((device) => device.kind === 'audioinput' && device.deviceId !== 'default').map((device) => device.label));

/** Abre la app con la salida por BlackHole. Sin BlackHole, saltea la prueba y devuelve null. */
async function onAir(t, settings) {
  const { page } = await launch(t, newProfile(t, settings));
  if (!(await inputs(page)).includes(CABLE)) {
    t.skip('No está instalado BlackHole 2ch');
    return null;
  }
  await chooseDevice(page, '#cable-select', { label: CABLE });
  await page.waitForSelector('#sign.lit', { timeout: 10000 });
  return page;
}

/** Graba a la vez las entradas pedidas, en mono a 8 kHz. */
async function record(page, labels, seconds) {
  const recordings = await page.evaluate(async ([names, duration, rate]) => {
    const devices = (await navigator.mediaDevices.enumerateDevices())
      .filter((device) => device.kind === 'audioinput' && device.deviceId !== 'default');
    return Promise.all(names.map(async (name) => {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: { exact: devices.find((device) => device.label === name).deviceId },
          echoCancellation: false,
          autoGainControl: false,
          noiseSuppression: false,
        },
      });
      const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 128000 });
      const recorded = new Promise((resolve) => {
        recorder.ondataavailable = ({ data }) => resolve(data);
      });
      recorder.start();
      await new Promise((resolve) => setTimeout(resolve, duration * 1000));
      recorder.stop();
      const bytes = await (await recorded).arrayBuffer();
      stream.getTracks().forEach((track) => track.stop());
      return [...(await new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes)).getChannelData(0)];
    }));
  }, [labels, seconds, RATE]);
  return recordings.map((samples) => Float32Array.from(samples));
}

/** Graba tres segundos, con una acción apenas empieza. */
async function capture(page, labels, action = () => {}) {
  const recording = record(page, labels, 3);
  await page.waitForTimeout(700);
  await action();
  return recording;
}

test('por BlackHole salen los sonidos, «Solo yo» no, y con la voz silenciada no sale nada', only, async (t) => {
  const page = await onAir(t, { micMuted: true });
  if (!page) return;
  await addFiles(page, [fixture('bocina.wav')]);
  const tone = ([samples]) => toneLevel(samples.subarray(RATE, RATE * 1.5), TONE, RATE);

  const [silence] = await capture(page, [CABLE]);
  const sound = tone(await capture(page, [CABLE], () => pad(page, 'bocina').locator('.pad-key').click()));
  await page.waitForSelector('#stop-all:disabled');
  const alone = tone(await capture(page, [CABLE], () => pad(page, 'bocina').getByText('Solo yo').click()));
  const quiet = Math.max(...silence.subarray(RATE / 2).map(Math.abs));

  t.diagnostic(JSON.stringify({ sonido: sound, soloYo: alone, silencio: quiet }));
  assert.ok(sound > 0.02, `el sonido tiene que llegar al cable: ${sound}`);
  assert.ok(alone < sound / 20, `«Solo yo» no puede llegar al cable: ${alone}`);
  assert.ok(quiet < 0.001, `con la voz silenciada no tiene que salir nada: ${quiet}`);
});

for (const noiseSuppression of [false, true]) test(`por BlackHole sale tu voz, con el filtro de ruido ${noiseSuppression ? 'prendido' : 'apagado'}`, only, async (t) => {
  const page = await onAir(t, { noiseSuppression });
  if (!page) return;
  const mic = await page.evaluate(() => document.querySelector('#mic-select').selectedOptions[0].textContent.replace(/^Automático: /, ''));
  if (!(await inputs(page)).includes(mic)) return void t.skip('No hay micrófono');
  const [cable, voice] = await capture(page, [CABLE, mic]);
  if (!voice.some((sample) => Math.abs(sample) > 0.002)) return void t.skip('El micrófono estaba en silencio: hay que hablar mientras corre');
  const alike = similarity(voice, cable, RATE * 0.6);
  t.diagnostic(JSON.stringify({ parecido: alike }));
  assert.ok(alike > (noiseSuppression ? 0.3 : 0.5), `lo que sale por el cable no se parece a lo que entra: ${alike}`);
});
