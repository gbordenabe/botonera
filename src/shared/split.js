// Cuentas para dividir un audio largo en partes que encajan una detrás de la otra.
import { MAX_NAME_LENGTH, MAX_SECONDS, MIN_SECONDS, SHADES } from './limits.js';

export const MIN_PART_SECONDS = 0.5;
export const MAX_KEPT_PARTS = 60;

export const clampPart = (seconds) => Math.min(Math.max(seconds, MIN_PART_SECONDS), MAX_SECONDS);

/** Duraciones para elegir con un clic: solo las que dividen el audio en más de una parte. */
export const suggestedSizes = (duration) => [5, 10, 15, 20, 30, 60].filter((size) => size < duration);

/**
 * Divide `duration` en partes de `size` segundos. `custom` tiene las que duran distinto, por
 * posición. La última es lo que sobra, y se marca con `leftover` si quedó más corta de lo pedido.
 */
export function buildParts(duration, size, custom = new Map()) {
  const parts = [];
  let start = 0;
  // Un resto menor al mínimo no se puede guardar, y suele ser un error de redondeo.
  while (duration - start >= MIN_SECONDS) {
    const wanted = start + clampPart(custom.get(parts.length) ?? size);
    const end = Math.min(wanted, duration);
    parts.push({ start, end, leftover: wanted - duration >= MIN_SECONDS });
    start = end;
  }
  return parts;
}

/** `choice` es lo que eligió la persona. Si no eligió, solo se descarta un sobrante muy corto. */
export const isKept = ({ start, end, leftover }, choice) => choice ?? !(leftover && end - start < 1);

/** Tono de una parte dentro del color de su audio: la primera es la más clara y la última, la más oscura. */
export function shadeOf(index, count) {
  const { lightest, darkest } = SHADES;
  return count === 1 ? 0 : lightest + ((darkest - lightest) * index) / (count - 1);
}

export function partName(base, number) {
  const suffix = ` ${number}`;
  return base.slice(0, MAX_NAME_LENGTH - suffix.length).trimEnd() + suffix;
}
