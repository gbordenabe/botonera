// Qué sonidos corresponden a cada pestaña. Las usan el proceso principal y la ventana.
import { COLORS } from './limits.js';

export const VIEWS = ['board', 'favorites', 'archive'];

export const allSounds =({ boards }) => boards.flatMap((board) => board.sounds);

/** Los que se pueden usar: ni sus atajos ni sus nombres cuentan si están archivados. */
export const liveSounds = (state) => allSounds(state).filter((sound) => !sound.archived);
export const archivedSounds = (state) => allSounds(state).filter((sound) => sound.archived);
export const favoriteSounds = (state) => liveSounds(state).filter((sound) => sound.favorite);

export const activeBoard = ({ boards, activeBoardId }) => boards.find((board) => board.id === activeBoardId);
export const findSound = (state, id) => allSounds(state).find((sound) => sound.id === id);
export const boardOf = ({ boards }, soundId) => boards.find(({ sounds }) => sounds.some(({ id }) => id === soundId));

/** Color para el próximo audio de un tablero: el que le sigue al último. */
export const nextColor = (sounds) => COLORS[(COLORS.indexOf(sounds.at(-1)?.color) + 1) % COLORS.length];

/** Cuánto se pierde al borrar un tablero que tiene algo. */
export function describeSounds({ sounds }) {
  const archived = sounds.filter((sound) => sound.archived).length;
  if (sounds.length === 1) return archived ? 'su sonido, que está archivado' : 'su sonido';
  const total = `sus ${sounds.length} sonidos`;
  if (!archived) return total;
  if (archived === sounds.length) return `${total}, todos archivados`;
  return `${total}, ${archived} de ellos ${archived === 1 ? 'archivado' : 'archivados'}`;
}

/** Los sonidos de la pestaña abierta. */
export function soundsInView(state) {
  if (state.view === 'favorites') return favoriteSounds(state);
  if (state.view === 'archive') return archivedSounds(state);
  return activeBoard(state).sounds.filter((sound) => !sound.archived);
}

/**
 * Los que conviene tener listos para que suenen al instante, sin pasar de `maxSeconds` entre todos:
 * los que tienen atajo, los últimos que se usaron (`recent`, ids) y los que se ven.
 */
export function soundsToPreload(state, maxSeconds, recent = []) {
  // Los cortos primero: entran más.
  const shortestFirst = (list) => list.toSorted((a, b) => a.duration - b.duration);
  const candidates = new Set([
    ...shortestFirst(liveSounds(state).filter((sound) => sound.shortcut)),
    ...recent.map((id) => findSound(state, id)).filter(Boolean),
    ...shortestFirst(soundsInView(state)),
  ]);
  let seconds = 0;
  return [...candidates].filter(({ duration }) => {
    if (seconds + duration > maxSeconds) return false;
    seconds += duration;
    return true;
  });
}

const count = (amount, one, many) => (amount === 1 ? `1 ${one}` : `${amount} ${many}`);

export function describeImport({ added, repeated, long, failed }) {
  if (repeated && !added && !long && !failed) {
    return `No había nada nuevo: ya tenías ${repeated === 1 ? 'ese sonido' : `los ${repeated} sonidos`}.`;
  }
  const parts = [added ? `Agregué ${count(added, 'sonido', 'sonidos')}.` : 'No agregué ningún sonido.'];
  if (repeated) parts.push(`${count(repeated, 'ya lo tenías', 'ya los tenías')}.`);
  if (long) {
    parts.push(count(long, 'dura más de 1 minuto: agregalo suelto para recortarlo.', 'duran más de 1 minuto: agregalos sueltos para recortarlos.'));
  }
  if (failed) parts.push(`${count(failed, 'no se pudo leer', 'no se pudieron leer')}.`);
  return parts.join(' ');
}

export function formatSize(bytes) {
  if (bytes < 1e6) return 'menos de 1 MB';
  return bytes < 1e9 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(1).replace('.', ',')} GB`;
}

const RECORDED = 'grabación';

function sourceOf({ link, recorded }) {
  if (recorded) return RECORDED;
  return link ? new URL(link).hostname.replace(/^www\./, '') : 'archivo';
}

function describeOriginal(original, boards, sizes) {
  const { id, title } = original;
  const found = boards
    .map(({ name, sounds }) => ({ name, sounds: sounds.filter((sound) => sound.cut?.original === id) }))
    .filter(({ sounds }) => sounds.length);
  return {
    id,
    title,
    source: sourceOf(original),
    bytes: sizes[id] ?? 0,
    count: found.reduce((total, { sounds }) => total + sounds.length, 0),
    places: found.map(({ name, sounds }) => (
      `${name}: ${sounds.map((sound) => (sound.archived ? `${sound.name} (archivado)` : sound.name)).join(', ')}`
    )).join(' · '),
  };
}

/**
 * Los audios originales guardados, el más pesado primero: { id, title, source, bytes, count, places }.
 * `places` dice qué sonidos salieron de él, por tablero. `sizes` es cuánto ocupa cada uno: id → bytes.
 */
export const listOriginals = ({ boards, originals }, sizes) => originals
  .map((original) => describeOriginal(original, boards, sizes))
  .sort((a, b) => b.bytes - a.bytes);

/** Las grabaciones, la última primero: lo mismo que en listOriginals, y cuánto duran. */
export const listRecordings = ({ boards, originals }, sizes) => originals
  .filter(({ recorded }) => recorded)
  .map((original) => ({ ...describeOriginal(original, boards, sizes), duration: original.duration }))
  .reverse();

/** Qué se pierde al borrar esos originales, de los que da listOriginals. */
export function describeLoss(list) {
  const sounds = list.reduce((total, { count: used }) => total + used, 0);
  const recordings = list.filter(({ source }) => source === RECORDED).length;
  const parts = [];
  if (sounds === 1) parts.push('Su sonido sigue sonando igual, pero no lo vas a poder alargar, solo acortar.');
  if (sounds > 1) parts.push(`Sus ${sounds} sonidos siguen sonando igual, pero no los vas a poder alargar, solo acortar.`);
  if (list.some(({ source }) => ![RECORDED, 'archivo'].includes(source))) parts.push('Si volvés a pegar el mismo link, se baja de nuevo.');
  if (recordings === 1) parts.push('La grabación no se puede recuperar.');
  if (recordings > 1) parts.push('Las grabaciones no se pueden recuperar.');
  return parts.join(' ');
}

export function recordingName(date) {
  const two = (number) => String(number).padStart(2, '0');
  const day = [two(date.getDate()), two(date.getMonth() + 1), date.getFullYear()].join('-');
  return `Grabación ${day} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

export function describeExport({ saved, missing, name, bytes }) {
  const done = `Guardé ${count(saved, 'sonido', 'sonidos')} en «${name}» (${formatSize(bytes)}).`;
  return missing ? `${done} ${count(missing, 'quedó', 'quedaron')} afuera porque falta su audio.` : done;
}
