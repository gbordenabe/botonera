// Cuentas del editor de recorte. Todo en segundos.
import { EDITOR_SECONDS, MAX_SECONDS, MIN_SECONDS } from './limits.js';

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/**
 * Todo el audio si entra. Un mp3 de un minuto suele durar unas centésimas más, y también cuenta.
 * Con `at`, el momento que traía un link, un tramo que empieza ahí.
 */
export function initialSelection(duration, at = null) {
  if (at > 0 && at <= duration - MIN_SECONDS) return { start: at, end: Math.min(at + EDITOR_SECONDS, duration) };
  return { start: 0, end: duration < MAX_SECONDS + 1 ? Math.min(duration, MAX_SECONDS) : EDITOR_SECONDS };
}

/**
 * Dónde aparece un tramo nuevo, sin encimarse con los que ya hay (`taken`): en el primer lugar libre
 * después del actual o, si no queda, en el primero de todos. Si no entra en ninguno, al final.
 */
export function freeSelection(taken, current, duration) {
  const length = Math.min(EDITOR_SECONDS, duration);
  const isFree = (start) => start + length <= duration
    && taken.every((other) => start >= other.end || start + length <= other.start);
  const ends = taken.map(({ end }) => end).sort((a, b) => a - b);
  const start = [...ends.filter((end) => end >= current.end), 0, ...ends].find(isFree) ?? duration - length;
  return { start, end: start + length };
}

/** Mueve el inicio. Si el tramo se pasa del máximo, el fin lo acompaña. */
export function moveStart({ end }, target, duration) {
  const start = clamp(target, 0, Math.min(end, duration) - MIN_SECONDS);
  return { start, end: Math.min(end, start + MAX_SECONDS) };
}

/** Mueve el fin. Si el tramo se pasa del máximo, el inicio lo acompaña. */
export function moveEnd({ start }, target, duration) {
  const end = clamp(target, start + MIN_SECONDS, duration);
  return { start: Math.max(start, end - MAX_SECONDS), end };
}

export function moveWhole({ start, end }, delta, duration) {
  const length = end - start;
  const next = clamp(start + delta, 0, duration - length);
  return { start: next, end: next + length };
}

/** Para el campo de inicio: un valor posterior al fin lleva el tramo entero hasta ahí. */
export function placeStart(selection, target, duration) {
  if (target < selection.end) return moveStart(selection, target, duration);
  return moveWhole(selection, target - selection.start, duration);
}

/** Para el campo de fin: un valor anterior al inicio lleva el tramo entero hasta ahí. */
export function placeEnd(selection, target, duration) {
  if (target > selection.start) return moveEnd(selection, target, duration);
  return moveWhole(selection, target - selection.end, duration);
}

export function parseSeconds(text) {
  const match = /^(?:(\d{1,3}):)?(\d{1,5})(?:[.,](\d{0,6}))?\s*s?$/i.exec(text.trim());
  if (!match) return null;
  const [, minutes, whole, decimals = ''] = match;
  const seconds = Number(`${whole}.${decimals}`);
  if (minutes === undefined) return seconds;
  return seconds < 60 ? Number(minutes) * 60 + seconds : null;
}

/** Un momento de un video largo, en segundos: «1:02:30», «12:34», o «15» para el minuto 15. */
export function parseMoment(text) {
  const match = /^(?:(\d{1,2}):(?=\d{1,2}:))?(\d{1,3})(?::(\d{2}))?$/.exec(text.trim());
  if (!match) return null;
  const [hours, minutes, seconds] = match.slice(1).map((part) => Number(part ?? 0));
  if (seconds >= 60 || (match[1] !== undefined && minutes >= 60)) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

/** Como el reloj de un video, sin decimales. */
export function formatClock(value) {
  const seconds = Math.floor(value);
  const [hours, minutes] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60];
  const pad = (number) => String(number).padStart(2, '0');
  return `${hours ? `${hours}:${pad(minutes)}` : minutes}:${pad(seconds % 60)}`;
}

/** Para lo que dura un tramo, que se muestra seguido de «s». */
export const formatLength = (value) => value.toFixed(2).replace('.', ',');

/** Para un momento del audio, con minutos si hacen falta. */
export function formatSeconds(value) {
  const hundredths = Math.round(value * 100);
  const minutes = Math.floor(hundredths / 6000);
  const seconds = ((hundredths % 6000) / 100).toFixed(2).replace('.', ',');
  return minutes ? `${minutes}:${seconds.padStart(5, '0')}` : seconds;
}
