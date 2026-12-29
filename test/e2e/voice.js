// Una voz grabada en el micrófono de mentira, para medir cómo sale por el cable.
import fs from 'node:fs';
import { fixture } from './helpers.js';
import { change, start, waitStatus } from './simulation.js';

const VOICE = fs.readFileSync(fixture('voz.mp3')).toString('base64');

/** Pone en el micrófono una voz grabada, golpes de teclado o silencio. */
export const speak = (page, what) => page.evaluate(async ({ kind, voice }) => {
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

/** Nivel de lo que sale por el cable, en dB. La voz dura 8 s y se repite: conviene escucharla entera. */
export const listen = (page, seconds) => page.evaluate((value) => window.simulation.listen(value), seconds);

/** Abre la app con todo saliendo por el cable. `hasDigital` es falso si esta computadora no puede simularlo. */
export async function onAir(t, settings) {
  const session = await start(t, settings);
  if (!session.hasDigital) return session;
  await change(session.page, { cable: true });
  await waitStatus(session.page, 'salen por CABLE Input');
  return session;
}
