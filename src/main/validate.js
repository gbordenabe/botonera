// Todo lo que llega por IPC o se lee del disco pasa por acá antes de usarse.
import { isValidAccelerator } from '../shared/accelerator.js';
import {
  COLORS, COMMANDS, EXTENSIONS, MAX_IMPORT_BYTES, MAX_IMPORT_SECONDS, MAX_NAME_LENGTH, MAX_SECONDS, MAX_STORED_BYTES,
  PAD_SIZES, SHADES, VOLUME_MAX,
} from '../shared/limits.js';
import { VIEWS, archivedSounds, liveSounds } from '../shared/library.js';
import { toLink } from '../shared/link.js';
import { detectFormat, isWebm } from '../shared/signature.js';

const onMac = process.platform === 'darwin';
const MAX_SELECTED = 10000;
const MAX_MOMENT = 100 * 60 * 60;
const UUID =/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function check(condition, message) {
  if (!condition) throw new TypeError(message);
}

function asRecord(value) {
  check(value !== null && typeof value === 'object' && !Array.isArray(value), 'Se esperaba un objeto');
  return value;
}

export function asId(value) {
  check(typeof value === 'string' && UUID.test(value), 'Identificador inválido');
  return value;
}

export function asIds(value) {
  check(Array.isArray(value) && value.length > 0 && value.length <= MAX_SELECTED, 'Selección inválida');
  return [...new Set(value.map(asId))];
}

export function asView(value) {
  check(VIEWS.includes(value), 'Pestaña inválida');
  return value;
}

export function asBoolean(value) {
  check(typeof value === 'boolean', 'Se esperaba verdadero o falso');
  return value;
}

export function asName(value) {
  check(typeof value === 'string', 'Nombre inválido');
  // Al cortar, un emoji puede quedar por la mitad (\p{Cs}): ese resto no se puede escribir en un archivo.
  const name = value.replace(/[\s\p{Cc}]+/gu, ' ').trim().slice(0, MAX_NAME_LENGTH).replace(/\p{Cs}/gu, '').trim();
  check(name.length > 0, 'El nombre no puede quedar vacío');
  return name;
}

export function asLink(value) {
  const link = typeof value === 'string' ? toLink(value) : null;
  check(link, 'Eso no es un link. Copialo de la barra de direcciones o del botón Compartir.');
  return link;
}

/** El número con que el descargador reconoce un video. */
export function asLinkId(value) {
  check(Number.isSafeInteger(value) && value > 0, 'Video inválido');
  return value;
}

/** Un momento de un video, en segundos. */
export function asMoment(value) {
  check(Number.isFinite(value) && value >= 0 && value <= MAX_MOMENT, 'Momento inválido');
  return value;
}

export function asShortcut(value) {
  check(value === null || isValidAccelerator(value, onMac), 'Atajo inválido');
  return value;
}

const asVolume = (max) => (value) => {
  check(Number.isFinite(value) && value >= 0 && value <= max, 'Volumen fuera de rango');
  return value;
};

function asColor(value) {
  check(COLORS.includes(value), 'Color inválido');
  return value;
}

function asShade(value) {
  check(Number.isFinite(value) && value >= SHADES.lightest && value <= SHADES.darkest, 'Tono fuera de rango');
  return value;
}

function asPadSize(value) {
  check(PAD_SIZES.includes(value), 'Tamaño desconocido');
  return value;
}

function asDevice(value) {
  if (value === null) return null;
  const { id, label } = asRecord(value);
  check(typeof id === 'string' && id.length <= 200, 'Dispositivo inválido');
  check(typeof label === 'string' && label.length <= 300, 'Dispositivo inválido');
  return { id, label };
}

function asDuration(value) {
  check(Number.isFinite(value) && value > 0 && value <= MAX_SECONDS, 'Duración fuera de rango');
  return value;
}

/** Un tramo de un audio, en segundos. */
function asRange(value) {
  const { start, end } = asRecord(value);
  check(asMoment(end) > asMoment(start) && end - start <= MAX_SECONDS + 0.01, 'Tramo inválido');
  return { start, end };
}

/** De qué tramo de qué original salió un sonido. */
const asCut = (value) => ({ original: asId(asRecord(value).original), ...asRange(value) });

const SETTINGS = {
  mic: asDevice,
  cable: asDevice,
  lastCable: asDevice,
  monitor: asDevice,
  micVolume: asVolume(VOLUME_MAX.mic),
  soundsVolume: asVolume(VOLUME_MAX.sounds),
  monitorVolume: asVolume(VOLUME_MAX.monitor),
  micMuted: asBoolean,
  noiseSuppression: asBoolean,
  queueSounds: asBoolean,
  padSize: asPadSize,
  hideExplained: asBoolean,
  startHidden: asBoolean,
};
const SOUND = {
  name: asName,
  color: asColor,
  volume: asVolume(VOLUME_MAX.sound),
  favorite: asBoolean,
  archived: asBoolean,
};

export const defaultSettings = (mac = onMac) => ({
  mic: null,
  cable: null,
  // El que estaba elegido antes de apagar la salida, para volver a él al encenderla.
  lastCable: null,
  monitor: null,
  micVolume: 1,
  // Bajo, para no aturdir a nadie la primera vez. Quien quiera, lo sube.
  soundsVolume: 0.1,
  monitorVolume: 1,
  micMuted: false,
  noiseSuppression: false,
  queueSounds: false,
  padSize: 'normal',
  // Si ya se avisó que la X no cierra la app.
  hideExplained: false,
  // Cuando la inicia el sistema: que quede al lado del reloj, sin mostrar la ventana.
  startHidden: true,
  // En los teclados de Mac, las teclas F necesitan fn.
  stopShortcut: mac ? 'Cmd+Shift+0' : 'Ctrl+Shift+F9',
  // La elige quien la quiera: de fábrica podría pisar la de otro programa.
  recordShortcut: null,
});

function asPatch(value, fields) {
  const entries = Object.entries(asRecord(value)).map(([key, field]) => {
    check(Object.hasOwn(fields, key), `Campo desconocido: ${key}`);
    return [key, fields[key](field)];
  });
  return Object.fromEntries(entries);
}

export const asSettingsPatch = (value) => asPatch(value, SETTINGS);
export const asSoundPatch = (value) => asPatch(value, SOUND);

function asExt(value) {
  check(EXTENSIONS.includes(value), 'Formato no admitido');
  return value;
}

function asWholeAudio(bytes) {
  check(bytes instanceof Uint8Array && bytes.byteLength > 0 && bytes.byteLength <= MAX_IMPORT_BYTES, 'Tamaño de audio fuera de rango');
  return bytes;
}

/** El archivo del que salió un sonido, para guardarlo entero. */
export function asOriginalFile(value) {
  const { title, ext, bytes } = asRecord(value);
  return { title: asName(title), ext: asExt(ext), bytes: asWholeAudio(bytes) };
}

/** Lo que se grabó de la computadora. */
export function asRecording(value) {
  const { bytes, duration } = asRecord(value);
  check(isWebm(asWholeAudio(bytes)), 'Grabación inválida');
  check(Number.isFinite(duration) && duration > 0, 'Duración fuera de rango');
  // Al llegar al tope se detiene sola, pero puede pasarse por un instante.
  return { bytes, duration: Math.min(duration, MAX_IMPORT_SECONDS) };
}

const AUDIO = {
  duration: asDuration,
  ext: asExt,
  bytes(bytes) {
    check(bytes instanceof Uint8Array, 'Audio inválido');
    check(bytes.byteLength > 0 && bytes.byteLength <= MAX_STORED_BYTES, 'Tamaño de audio fuera de rango');
    return bytes;
  },
};

function checkAudio({ duration, ext, bytes }) {
  check(duration && ext && bytes, 'Faltan datos del sonido');
  check(detectFormat(bytes) === ext, 'El contenido no coincide con el formato');
}

export function asSoundImport(value) {
  const sound = asPatch(value, { ...AUDIO, name: asName, color: asColor, shade: asShade, cut: asCut });
  check(sound.name, 'Faltan datos del sonido');
  checkAudio(sound);
  return sound;
}

/** El audio nuevo de un sonido, y de qué tramo de su original salió. */
export function asRecut(value) {
  const audio = asPatch(value, { ...AUDIO, start: asMoment, end: asMoment });
  checkAudio(audio);
  return { ...audio, ...asRange(audio) };
}

function valueOr(parse, value, fallback) {
  try {
    return parse(value);
  } catch {
    return fallback;
  }
}

function normalizeSound(raw) {
  const id = asId(raw?.id);
  const ext = EXTENSIONS.find((candidate) => raw.file === `${id}.${candidate}`);
  check(ext, 'Archivo de sonido inválido');
  return {
    id,
    name: valueOr(asName, raw.name, 'Sin nombre'),
    color: valueOr(asColor, raw.color, COLORS[0]),
    shade: valueOr(asShade, raw.shade, 0),
    volume: valueOr(SOUND.volume, raw.volume, 1),
    shortcut: valueOr(asShortcut, raw.shortcut, null),
    favorite: valueOr(asBoolean, raw.favorite, false),
    archived: valueOr(asBoolean, raw.archived, false),
    file: `${id}.${ext}`,
    duration: asDuration(raw.duration),
    cut: valueOr(asCut, raw.cut, null),
  };
}

function asVideo(value) {
  check(typeof value === 'string' && value.length > 0 && value.length <= 300, 'Video inválido');
  return value;
}

/**
 * Un audio entero del que salieron sonidos. `link` es de dónde se bajó y `video`, cómo se reconoce ese
 * video aunque el link sea otro. `convert` es que hay que pasarlo a otro formato, porque puede tener un
 * video. `recorded` es que se grabó con la app.
 */
export function normalizeOriginal(raw) {
  const { id, ext, title, link, video, duration, convert, recorded } = asRecord(raw);
  check(typeof ext === 'string' && /^[a-z0-9]{1,5}$/.test(ext), 'Archivo original inválido');
  return {
    id: asId(id),
    ext,
    title: valueOr(asName, title, 'Sin nombre'),
    link: valueOr(asLink, link, null),
    video: valueOr(asVideo, video, null),
    duration: valueOr(asMoment, duration, null),
    convert: convert === true,
    recorded: recorded === true,
  };
}

/** Lo que un .zip dice de un sonido. Lo que falta o no sirve toma un valor común. */
export function normalizePackSound(raw, fileName) {
  return {
    name: valueOr(asName, raw?.name, valueOr(asName, fileName, 'Sin nombre')),
    color: valueOr(asColor, raw?.color, null),
    shade: valueOr(asShade, raw?.shade, 0),
    volume: valueOr(SOUND.volume, raw?.volume, 1),
    board: valueOr(asName, raw?.board, null),
  };
}

/** Cada atajo es de un solo sonido. Hasta la versión 1.1 se podía repetir entre tableros. */
function dropRepeatedShortcuts(state) {
  const used = new Set();
  for (const { setting } of Object.values(COMMANDS)) {
    if (used.has(state.settings[setting])) state.settings[setting] = null;
    used.add(state.settings[setting]);
  }
  // El tablero abierto va primero: si hay que elegir, sus atajos son los que se estaban usando.
  const boards = state.boards.toSorted((a, b) => (b.id === state.activeBoardId) - (a.id === state.activeBoardId));
  for (const sound of liveSounds({ boards })) {
    if (used.has(sound.shortcut)) sound.shortcut = null;
    used.add(sound.shortcut);
  }
}

/** Archivados solo se ve si hay algo: al vaciarse se vuelve al tablero. */
export function closeEmptyArchive(state) {
  if (state.view === 'archive' && archivedSounds(state).length === 0) state.view = 'board';
}

/**
 * Saca los originales que no usa ningún sonido, y las referencias a los que no están. Las grabaciones
 * quedan siempre: no se pueden volver a bajar, así que se borran solo a mano.
 */
export function matchOriginals(state) {
  const sounds = state.boards.flatMap((board) => board.sounds);
  const known = new Set(state.originals.map(({ id }) => id));
  for (const sound of sounds) if (!known.has(sound.cut?.original)) sound.cut = null;
  const used = new Set(sounds.map((sound) => sound.cut?.original));
  state.originals = state.originals.filter(({ id, recorded }) => recorded || used.has(id));
}

/** Rearma el estado leído del disco. Lanza si no hay ningún tablero utilizable. */
export function normalizeState(raw) {
  const seen = new Set();
  const collect = (list, parse) => (Array.isArray(list) ? list : []).flatMap((item) => {
    const parsed = valueOr(parse, item, null);
    if (!parsed || seen.has(parsed.id)) return [];
    seen.add(parsed.id);
    return [parsed];
  });

  const boardIds = new Set();
  const boards = (Array.isArray(asRecord(raw).boards) ? raw.boards : []).flatMap((item) => {
    const id = valueOr(asId, item?.id, null);
    if (!id || boardIds.has(id)) return [];
    boardIds.add(id);
    return [{ id, name: valueOr(asName, item.name, 'Sin nombre'), sounds: collect(item.sounds, normalizeSound) }];
  });
  check(boards.length > 0, 'No hay tableros');

  const settings = defaultSettings();
  const saved = valueOr(asRecord, raw.settings, {});
  const shortcuts = Object.fromEntries(Object.values(COMMANDS).map(({ setting }) => [setting, asShortcut]));
  for (const [key, parse] of Object.entries({ ...SETTINGS, ...shortcuts })) {
    if (Object.hasOwn(saved, key)) settings[key] = valueOr(parse, saved[key], settings[key]);
  }
  const active = boards.find((board) => board.id === raw.activeBoardId) ?? boards[0];
  const originals = collect(raw.originals, normalizeOriginal);
  const state = {
    version: 1, activeBoardId: active.id, view: valueOr(asView, raw.view, 'board'), boards, originals, settings,
  };
  matchOriginals(state);
  dropRepeatedShortcuts(state);
  closeEmptyArchive(state);
  return state;
}
