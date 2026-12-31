export const MAX_SECONDS = 60;
export const MIN_SECONDS = 0.05;
// Al agregar varios juntos, desde acá se ofrece recortar o dividir. Uno solo se puede recortar siempre.
export const EDITOR_SECONDS = 10;

// Decodificar archivos más grandes puede agotar la memoria.
export const MAX_IMPORT_BYTES = 200 * 1024 * 1024;
export const MAX_IMPORT_SECONDS = 20 * 60;

// Lo que puede pesar un audio de un link antes de cortarlo: unas ocho horas.
export const MAX_DOWNLOAD_BYTES = 500 * 1024 * 1024;
export const MAX_LINK_LENGTH = 2048;

// Tope de lo que se guarda. Lo que pese más se convierte a WAV: un minuto ocupa la mitad de esto.
export const MAX_STORED_BYTES = 25 * 1024 * 1024;

// Topes de un .zip con sonidos. Lo pudo armar cualquiera.
export const MAX_PACK_FILES = 5000;
export const MAX_PACK_BYTES = 4 * 1024 ** 3;
// Un minuto sin comprimir a 192 kHz en estéreo de 32 bits pesa 92 MB: lo que se pase, seguro dura más.
export const MAX_PACK_SOUND_BYTES = 100 * 1024 * 1024;

// Audio decodificado de antemano: diez minutos ocupan unos 230 MB de memoria.
export const MAX_PRELOAD_SECONDS = 10 * 60;

export const MAX_NAME_LENGTH = 60;
export const EXTENSIONS = ['mp3', 'wav', 'ogg', 'm4a', 'flac'];
/** Tamaños para los botones de los sonidos: chicos, normales y grandes. */
export const PAD_SIZES = ['small', 'normal', 'large'];
export const COLORS = ['amarillo', 'naranja', 'rosa', 'violeta', 'azul', 'celeste', 'verde', 'hueso'];

// Tono dentro de un color: 0 es el color tal cual. Más oscuro que esto, el nombre no se leería bien.
export const SHADES = { lightest: -1, darkest: 0.4 };

/** Lo que se puede hacer con una tecla además de reproducir un sonido, y en qué ajuste se guarda cada una. */
export const COMMANDS = {
  stop: { name: 'Detener audio actual', setting: 'stopShortcut' },
  record: { name: 'Empezar o terminar de grabar', setting: 'recordShortcut' },
};
export const VOLUME_MAX = { mic: 2, sounds: 1, monitor: 1, sound: 1.5 };
