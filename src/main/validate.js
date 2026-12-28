// Todo lo que llega por IPC o se lee del disco pasa por acá antes de usarse.
import { isValidAccelerator } from '../shared/accelerator.js';
import {
  COLORS, DEFAULT_STOP_SHORTCUT, EXTENSIONS, MAX_NAME_LENGTH, MAX_SECONDS, MAX_STORED_BYTES, VOLUME_MAX,
} from '../shared/limits.js';
import { detectFormat } from '../shared/signature.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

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

export function asBoolean(value) {
  check(typeof value === 'boolean', 'Se esperaba verdadero o falso');
  return value;
}

export function asName(value) {
  check(typeof value === 'string', 'Nombre inválido');
  const name = value.replace(/[\s\p{Cc}]+/gu, ' ').trim().slice(0, MAX_NAME_LENGTH).trim();
  check(name.length > 0, 'El nombre no puede quedar vacío');
  return name;
}

export function asShortcut(value) {
  check(value === null || isValidAccelerator(value), 'Atajo inválido');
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

const SETTINGS = {
  mic: asDevice,
  cable: asDevice,
  monitor: asDevice,
  micVolume: asVolume(VOLUME_MAX.mic),
  soundsVolume: asVolume(VOLUME_MAX.sounds),
  monitorVolume: asVolume(VOLUME_MAX.monitor),
  micMuted: asBoolean,
  noiseSuppression: asBoolean,
};
const SOUND = { name: asName, color: asColor, volume: asVolume(VOLUME_MAX.sound) };

export const defaultSettings = () => ({
  mic: null,
  cable: null,
  monitor: null,
  micVolume: 1,
  soundsVolume: 0.8,
  monitorVolume: 0.5,
  micMuted: false,
  noiseSuppression: false,
  stopShortcut: DEFAULT_STOP_SHORTCUT,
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

export function asSoundImport(value) {
  const sound = asPatch(value, {
    name: asName,
    duration: asDuration,
    ext(ext) {
      check(EXTENSIONS.includes(ext), 'Formato no admitido');
      return ext;
    },
    bytes(bytes) {
      check(bytes instanceof Uint8Array, 'Audio inválido');
      check(bytes.byteLength > 0 && bytes.byteLength <= MAX_STORED_BYTES, 'Tamaño de audio fuera de rango');
      return bytes;
    },
  });
  check(sound.name && sound.duration && sound.ext && sound.bytes, 'Faltan datos del sonido');
  check(detectFormat(sound.bytes) === sound.ext, 'El contenido no coincide con el formato');
  return sound;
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
    volume: valueOr(SOUND.volume, raw.volume, 1),
    shortcut: valueOr(asShortcut, raw.shortcut, null),
    file: `${id}.${ext}`,
    duration: asDuration(raw.duration),
  };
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
  for (const [key, parse] of Object.entries({ ...SETTINGS, stopShortcut: asShortcut })) {
    if (Object.hasOwn(saved, key)) settings[key] = valueOr(parse, saved[key], settings[key]);
  }
  const active = boards.find((board) => board.id === raw.activeBoardId) ?? boards[0];
  return { version: 1, activeBoardId: active.id, boards, settings };
}
