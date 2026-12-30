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

export function describeExport({ saved, missing, name, bytes }) {
  const size = bytes < 1e6 ? 'menos de 1 MB' : `${Math.round(bytes / 1e6)} MB`;
  const done = `Guardé ${count(saved, 'sonido', 'sonidos')} en «${name}» (${size}).`;
  return missing ? `${done} ${count(missing, 'quedó', 'quedaron')} afuera porque falta su audio.` : done;
}
