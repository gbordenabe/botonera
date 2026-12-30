import {
  EDITOR_SECONDS, EXTENSIONS, MAX_IMPORT_BYTES, MAX_IMPORT_SECONDS, MAX_NAME_LENGTH, MAX_SECONDS, MAX_STORED_BYTES,
  MIN_SECONDS,
} from '../shared/limits.js';
import { detectFormat } from '../shared/signature.js';
import { encodeWav } from './wav.js';

const READABLE = EXTENSIONS.join(', ');
// Un mp3 de un minuto en la mejor calidad pesa 2,4 MB.
const SMALL_BYTES = 3 * 1000 * 1000;

export function splitName(fileName) {
  const dot = fileName.lastIndexOf('.');
  const name = (dot > 0 ? fileName.slice(0, dot) : fileName).slice(0, MAX_NAME_LENGTH).trim() || 'Sin nombre';
  return { name, ext: dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '' };
}

/** Duración según el encabezado, para no decodificar un archivo enorme. null si no se puede saber. */
function probeDuration(file) {
  return new Promise((resolve) => {
    const audio = new Audio();
    const url = URL.createObjectURL(file);
    const finish = (value) => {
      clearTimeout(timer);
      audio.removeAttribute('src');
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(finish, 5000, null);
    audio.preload = 'metadata';
    audio.addEventListener('loadedmetadata', () => finish(Number.isFinite(audio.duration) ? audio.duration : null));
    audio.addEventListener('error', () => finish(null));
    audio.src = url;
  });
}

/** Mezcla 5.1 y similares a estéreo. Quedarse con los dos primeros canales perdería los diálogos. */
function mixToStereo(buffer, from, frames) {
  const context = new OfflineAudioContext(2, frames, buffer.sampleRate);
  const source = new AudioBufferSourceNode(context, { buffer });
  source.connect(context.destination);
  source.start(0, from / buffer.sampleRate);
  return context.startRendering();
}

export async function sliceToWav(buffer, start = 0, end = buffer.duration) {
  const from = Math.round(start * buffer.sampleRate);
  const frames = Math.min(Math.round((end - start) * buffer.sampleRate), buffer.length - from);
  const surround = buffer.numberOfChannels > 2;
  const slice = surround ? await mixToStereo(buffer, from, frames) : buffer;
  const first = surround ? 0 : from;
  const channels = Array.from({ length: slice.numberOfChannels }, (_, channel) => (
    slice.getChannelData(channel).subarray(first, first + frames)
  ));
  return {
    ext: 'wav',
    duration: Math.min(frames / buffer.sampleRate, MAX_SECONDS),
    bytes: new Uint8Array(encodeWav(channels, buffer.sampleRate)),
  };
}

export class TooLongError extends Error {}

/**
 * Prepara un archivo y entrega los sonidos para guardar, de a uno para no juntarlos en memoria:
 * { sound, start, end, whole }. `whole` es que se guarda el archivo entero, tal cual.
 *
 * Si es largo, `chooseRanges(buffer, name)` abre el editor y devuelve los tramos elegidos, cada uno
 * { name, start, end }. Sin `chooseRanges` va entero, y lanza TooLongError si dura más de lo permitido.
 *
 * Con `alwaysChoose` el editor se abre aunque sea corto, si hay algo para recortar. Con `convert`, del archivo queda solo el
 * sonido: puede ser un video, y de cualquier formato.
 */
export async function* prepareSounds(file, { decode, chooseRanges, alwaysChoose = false, convert = false }) {
  const { name, ext } = splitName(file.name);
  if (!convert && !EXTENSIONS.includes(ext)) throw new Error(`El formato no sirve. Usá ${READABLE}.`);
  if (file.size > MAX_IMPORT_BYTES) throw new Error('Pesa más de 200 MB. Cortalo antes de agregarlo.');
  const seconds = await probeDuration(file);
  // Ahorra decodificar lo que seguro se pasa. En un archivo chico no alcanza: hay mp3 que estiman muy mal.
  if (!chooseRanges && seconds > 3 * MAX_SECONDS && file.size > SMALL_BYTES) throw new TooLongError();
  if (seconds > MAX_IMPORT_SECONDS) throw new Error('Dura más de 20 minutos. Cortalo antes de agregarlo.');

  let buffer;
  try {
    buffer = await decode(await file.arrayBuffer());
  } catch {
    throw new Error(convert
      ? 'No se pudo leer el audio del video. Puede que no tenga sonido.'
      : 'No se pudo leer el audio. Puede estar dañado o usar un códec no admitido.');
  }
  if (buffer.length === 0) throw new Error('El archivo no tiene audio.');

  if (!chooseRanges && buffer.duration > MAX_SECONDS) throw new TooLongError();
  const whole = { name, start: 0, end: buffer.duration };
  const choose = chooseRanges && buffer.duration > (alwaysChoose ? MIN_SECONDS : EDITOR_SECONDS);
  const ranges = choose ? await chooseRanges(buffer, name) : [whole];
  for (const { name: chosen, start, end } of ranges) {
    const complete = !convert && start === whole.start && end === whole.end;
    const audio = await (complete ? keepWhole(file, buffer) : sliceToWav(buffer, start, end));
    yield { sound: { name: chosen, ...audio }, start, end, whole: complete };
  }
}

/** El archivo tal cual. Si su contenido no se reconoce o pesa demasiado, lo decodificado. */
async function keepWhole(file, buffer) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const format = detectFormat(bytes);
  if (!format || bytes.byteLength > MAX_STORED_BYTES) return sliceToWav(buffer);
  return { ext: format, duration: buffer.duration, bytes };
}
