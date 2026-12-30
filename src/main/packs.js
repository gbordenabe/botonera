// Escribe y lee los .zip con los que se comparten sonidos.
import fs from 'node:fs';
import { posix } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import yauzl from 'yauzl';
import yazl from 'yazl';
import { EXTENSIONS, MAX_PACK_BYTES, MAX_PACK_FILES, MAX_PACK_SOUND_BYTES } from '../shared/limits.js';
import { normalizePackSound } from './validate.js';

const MANIFEST = 'botonera.json';
const MAX_MANIFEST_BYTES = 5 * 1024 * 1024;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

/** Cómo se llama lo que se exporta en ese momento: «29-12-2026-sonidos-botonera-22-23.zip». */
export function packFileName(date) {
  const two = (number) => String(number).padStart(2, '0');
  const day = [two(date.getDate()), two(date.getMonth() + 1), date.getFullYear()].join('-');
  return `${day}-sonidos-botonera-${two(date.getHours())}-${two(date.getMinutes())}.zip`;
}

/** Deja un nombre que sirva como archivo en Windows y en Mac. */
function safeName(name) {
  const clean = name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').replace(/[. ]+$/, '');
  if (!clean) return 'Sin nombre';
  return RESERVED.test(clean) ? `_${clean}` : clean;
}

function createNamer() {
  const used = new Set();
  return ({ board, name, ext }) => {
    const base = `${safeName(board)}/${safeName(name)}`;
    let file = `${base}.${ext}`;
    for (let copy = 2; used.has(file.toLowerCase()); copy += 1) file = `${base} (${copy}).${ext}`;
    used.add(file.toLowerCase());
    return file;
  };
}

const exists = (file) => fs.promises.access(file).then(() => true, () => false);

/** `sounds`: { name, ext, color, shade, volume, board, path }. Los que no tienen su audio quedan afuera. */
export async function writePack(file, sounds) {
  const present = await Promise.all(sounds.map((sound) => exists(sound.path)));
  const found = sounds.filter((_, index) => present[index]);
  if (found.length === 0) throw new Error('No hay nada para exportar: falta el audio de esos sonidos.');

  const pack = new yazl.ZipFile();
  pack.on('error', (error) => pack.outputStream.destroy(error));
  const nameFor = createNamer();
  const listed = found.map(({ path, ext, ...sound }) => {
    const inside = nameFor({ ext, ...sound });
    // Los demás formatos ya vienen comprimidos.
    pack.addFile(path, inside, { compress: ext === 'wav' });
    return { file: inside, ...sound };
  });
  pack.addBuffer(Buffer.from(JSON.stringify({ version: 1, sounds: listed }, null, 2)), MANIFEST);
  pack.end();

  const temporary = `${file}.tmp`;
  try {
    await pipeline(pack.outputStream, fs.createWriteStream(temporary));
    await fs.promises.rename(temporary, file);
  } catch (error) {
    await fs.promises.rm(temporary, { force: true }).catch(() => {});
    if (error.code === 'ENOENT' && sounds.some((sound) => sound.path === error.path)) {
      throw new Error('Se borró un sonido mientras lo exportaba. Volvé a exportar.', { cause: error });
    }
    throw new Error('No pude guardar el .zip. Fijate que haya espacio en el disco y que otro programa no lo tenga abierto.', { cause: error });
  }
  const { size } = await fs.promises.stat(file);
  return { saved: found.length, missing: sounds.length - found.length, bytes: size };
}

/** El tamaño real no puede superar al declarado: eso lo controla yauzl mientras descomprime. */
async function readEntry(archive, entry, limit) {
  if (entry.uncompressedSize > limit) throw new Error('Es demasiado grande');
  const bytes = await buffer(await archive.openReadStreamPromise(entry));
  if (zlib.crc32(bytes) !== entry.crc32) throw new Error('Está dañado');
  return bytes;
}

// El Explorador de Windows en español escribe los nombres en cp850, y el formato manda leerlos en cp437.
// Coinciden en todo lo que se usa en castellano menos en estas cuatro.
const FROM_CP850 = { '╡': 'Á', '╓': 'Í', α: 'Ó', Θ: 'Ú' };
const UTF8_FLAG = 0x800;
const UNICODE_PATH_FIELD = 0x7075;

/** Es solo una etiqueta: nunca se usa como ruta en el disco. */
function pathOf({ generalPurposeBitFlag, fileNameRaw, extraFields }) {
  const path = yauzl.getFileNameLowLevel(generalPurposeBitFlag, fileNameRaw, extraFields, false);
  const isUnicode = generalPurposeBitFlag & UTF8_FLAG || extraFields.some(({ id }) => id === UNICODE_PATH_FIELD);
  return isUnicode ? path : path.replace(/[╡╓αΘ]/g, (char) => FROM_CP850[char]);
}

async function listFiles(archive) {
  const files = [];
  for await (const entry of archive.eachEntry()) files.push({ path: pathOf(entry), entry });
  return files;
}

/** Lo que la app anotó de cada audio. Puede estar en una subcarpeta si alguien lo volvió a comprimir. */
async function readManifest(archive, files) {
  const [manifest] = files
    .filter(({ path }) => posix.basename(path) === MANIFEST)
    .sort((a, b) => a.path.length - b.path.length);
  const described = new Map();
  if (!manifest) return described;
  const folder = manifest.path.slice(0, -MANIFEST.length);
  try {
    const { sounds } = JSON.parse((await readEntry(archive, manifest.entry, MAX_MANIFEST_BYTES)).toString('utf8'));
    for (const sound of sounds) if (typeof sound?.file === 'string') described.set(folder + sound.file, sound);
  } catch {
    // Sin esos datos los audios se importan igual, con el nombre de su archivo.
  }
  return described;
}

const isHidden = (path) => posix.basename(path).startsWith('.') || path.startsWith('__MACOSX/');

async function describe(archive) {
  if (archive.entryCount > MAX_PACK_FILES) throw new Error(`Tiene más de ${MAX_PACK_FILES} archivos. Dividilo en varios .zip.`);
  let files;
  try {
    files = await listFiles(archive);
  } catch (error) {
    throw new Error('Está dañado o no es un .zip.', { cause: error });
  }
  const described = await readManifest(archive, files);
  const audios = files.flatMap(({ path, entry }) => {
    const ext = posix.extname(path).slice(1).toLowerCase();
    if (!EXTENSIONS.includes(ext) || (isHidden(path) && !described.has(path))) return [];
    const name = posix.basename(path).slice(0, -ext.length - 1);
    const long = entry.uncompressedSize > MAX_PACK_SOUND_BYTES;
    return [{ entry, sound: { ...normalizePackSound(described.get(path), name), ext, long } }];
  });
  if (audios.length === 0) {
    throw new Error(files.some(({ path }) => /\.zip$/i.test(path))
      ? 'Adentro tiene otros .zip. Descomprimilo e importá esos.'
      : `No tiene audios. Sirven ${EXTENSIONS.join(', ')}.`);
  }
  const total = audios.reduce((sum, { entry, sound }) => sum + (sound.long ? 0 : entry.uncompressedSize), 0);
  if (total > MAX_PACK_BYTES) throw new Error('Pesa más de 4 GB descomprimido. Dividilo en varios .zip.');
  return audios;
}

/** Abre un .zip y dice qué sonidos trae. Puede venir de cualquiera, así que nada se da por bueno. */
export async function openPack(file) {
  let archive;
  try {
    archive = await yauzl.openPromise(file, { autoClose: false, decodeStrings: false });
  } catch (error) {
    throw new Error(error.code ? 'No pude abrir el archivo. Fijate que siga en su lugar.' : 'Está dañado o no es un .zip.', { cause: error });
  }
  try {
    const audios = await describe(archive);
    return {
      sounds: audios.map(({ sound }) => sound),
      read: (index) => readEntry(archive, audios[index].entry, MAX_PACK_SOUND_BYTES),
      close: () => archive.close(),
    };
  } catch (error) {
    archive.close();
    throw error;
  }
}
