// Las partes de un mismo audio: se llaman igual y terminan en un número, como «partido 1» y «partido 2».
import { partName } from './split.js';

function parse(sound) {
  const [, base, number] = /^(.*?\D)(\d+)$/.exec(sound.name) ?? [];
  return base ? [{ sound, base: base.trim().toLowerCase(), number: Number(number) }] : [];
}

/** Los sonidos usables de un tablero, juntos los que son partes de lo mismo y ordenados por número. */
function groupParts(sounds) {
  const parts = sounds.filter((sound) => !sound.archived).flatMap(parse).sort((a, b) => a.number - b.number);
  // Un título largo se corta para que entre el número: el mismo queda más corto en la 10 que en la 9.
  // Se los compara cortados como el de número más alto.
  return [...Map.groupBy(parts, ({ base }) => partName(base, parts.at(-1).number)).values()];
}

/** Las partes que le siguen a ese sonido entre los de su tablero, en orden. */
export function partsAfter(sounds, id) {
  for (const group of groupParts(sounds)) {
    const own = group.find(({ sound }) => sound.id === id);
    if (own) return group.filter(({ number }) => number > own.number).map(({ sound }) => sound);
  }
  return [];
}

/** Los sonidos que tienen partes después: id → si es la primera. */
export function startsOfSeries(sounds) {
  return new Map(groupParts(sounds).flatMap((group) => group
    .filter(({ number }) => number < group.at(-1).number)
    .map(({ sound, number }) => [sound.id, number === group[0].number])));
}
