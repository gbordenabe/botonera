export const MAX_SECONDS = 10;
export const MIN_SECONDS = 0.05;

// Decodificar archivos más grandes puede agotar la memoria.
export const MAX_IMPORT_BYTES = 200 * 1024 * 1024;
export const MAX_IMPORT_SECONDS = 20 * 60;

// Tope de lo que se guarda: 10 s sin comprimir a 192 kHz en estéreo de 32 bits entran de sobra.
export const MAX_STORED_BYTES = 25 * 1024 * 1024;

// Topes de un .zip con sonidos. Lo pudo armar cualquiera.
export const MAX_PACK_FILES = 5000;
export const MAX_PACK_BYTES = 4 * 1024 ** 3;

// Audio decodificado de antemano: diez minutos ocupan unos 230 MB de memoria.
export const MAX_PRELOAD_SECONDS = 10 * 60;

export const MAX_NAME_LENGTH = 60;
export const EXTENSIONS = ['mp3', 'wav', 'ogg', 'm4a', 'flac'];
export const COLORS = ['amarillo', 'naranja', 'rosa', 'violeta', 'azul', 'celeste', 'verde', 'hueso'];

export const VOLUME_MAX = { mic: 2, sounds: 1, monitor: 1, sound: 1.5 };
export const DEFAULT_STOP_SHORTCUT = 'Ctrl+Shift+F9';
