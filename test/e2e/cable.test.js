// Graba la salida real del cable con ffmpeg y confirma qué llega. Necesita el cable instalado,
// un micrófono y algo de ruido o voz en la pieza mientras corre.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { addFiles, fixture, launch, newProfile, pad } from './helpers.js';
import { similarity, toneLevel } from './signal.js';

const RATE = 8000;
const TONE = 440;
const run = promisify(execFile);

/** Graba a la vez los dispositivos pedidos, en mono a 8 kHz. */
async function record(names, seconds) {
  const grab = async (name) => {
    const { stdout } = await run('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-f', 'dshow', '-audio_buffer_size', '50', '-i', `audio=${name}`,
      '-t', String(seconds), '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-',
    ], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 });
    return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.byteLength));
  };
  return Promise.all(names.map(grab));
}

for (const noiseSuppression of [false, true]) test(`con el filtro de ruido ${noiseSuppression ? 'prendido' : 'apagado'}, por el cable salen la voz y los sonidos, y solo lo que corresponde`, async (t) => {
  const { page } = await launch(t, newProfile(t, { cable: null, noiseSuppression }));
  const names = await page.evaluate(async () => {
    const clean = (label) => label.replace(/ \([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '');
    const list = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === 'audioinput');
    const usual = list.find((device) => device.deviceId === 'default')?.label.replace(/^[^-(]+ - /, '');
    const mics = list.filter((device) => !['default', 'communications'].includes(device.deviceId) && !/VB-Audio/i.test(device.label));
    return {
      cable: list.map((device) => clean(device.label)).find((label) => /^CABLE Output/i.test(label)),
      mic: clean((mics.find((device) => device.label === usual) ?? mics[0])?.label ?? ''),
    };
  });
  if (!names.cable) return t.skip('No está instalado VB-CABLE');
  await page.waitForSelector('#sign.lit', { timeout: 10000 });
  await addFiles(page, [fixture('bocina.wav')]);
  const tone = (samples) => toneLevel(samples.subarray(RATE, RATE * 1.5), TONE, RATE);
  const results = {};

  /** Graba dos segundos y medio, con una acción apenas empieza. */
  async function capture(action) {
    const recording = record([names.cable, names.mic], 3);
    await page.waitForTimeout(700);
    await action();
    return recording;
  }

  const [voiceCable, voiceMic] = await capture(() => {});
  assert.ok(voiceMic.some((sample) => Math.abs(sample) > 0.002), 'El micrófono está mudo: prendelo y hablá mientras corre la prueba');
  results.voz = similarity(voiceMic, voiceCable, RATE * 0.6);

  const [soundCable] = await capture(() => pad(page, 'bocina').locator('.pad-key').click());
  results.sonido = tone(soundCable);
  await page.waitForSelector('#stop-all:disabled');

  const [privateCable] = await capture(() => pad(page, 'bocina').getByText('Solo yo').click());
  results.soloYo = tone(privateCable);
  await page.waitForSelector('#stop-all:disabled');

  await page.click('#mic-mute');
  const [mutedCable, mutedMic] = await capture(() => {});
  results.vozSilenciada = similarity(mutedMic, mutedCable, RATE * 0.6);
  results.nivelSilenciado = Math.max(...mutedCable.subarray(RATE / 2).map(Math.abs));

  t.diagnostic(JSON.stringify(results));
  assert.ok(results.voz > 0.5, 'la voz tiene que llegar al cable');
  assert.ok(results.sonido > 0.02, 'el sonido tiene que llegar al cable');
  assert.ok(results.soloYo < results.sonido / 20, '«Solo yo» no puede llegar al cable');
  assert.ok(results.nivelSilenciado < 0.001, 'con la voz silenciada no tiene que salir nada');
});
