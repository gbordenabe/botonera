// Los audios enteros de los que salieron los sonidos: sirven para volver a recortarlos y para no bajar
// dos veces el mismo link. Acá están los archivos; de qué sonido es cada uno lo sabe store.js.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MAX_IMPORT_SECONDS } from '../shared/limits.js';
import { moveFile } from './files.js';
import { cutFragments } from './fragments.js';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function openOriginals(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const nameOf = ({ id, ext }) => `${id}.${ext}`;
  const pathOf = (original) => path.join(dir, nameOf(original));

  function remove(original) {
    try {
      fs.rmSync(pathOf(original), { force: true, maxRetries: 3 });
    } catch {
      // Lo tiene tomado otro programa: se borra la próxima vez que se abra la app.
    }
  }

  return {
    pathOf,
    remove,
    /** Guarda sus bytes o, si ya está en el disco, muda `file`. Si falla no queda nada. */
    async save(original, { bytes, file }) {
      try {
        if (file) await moveFile(file, pathOf(original));
        else await fs.promises.writeFile(pathOf(original), bytes);
      } catch (error) {
        remove(original);
        throw error;
      }
    },
    copyFrom: (original, file) => fs.copyFileSync(file, pathOf(original)),
    exists: (original) => fs.existsSync(pathOf(original)),
    size: (original) => fs.statSync(pathOf(original), { throwIfNoEntry: false })?.size ?? 0,
    /** El que tenga justo ese contenido, o undefined. */
    async findSame(list, bytes) {
      const candidates = list.filter((original) => this.size(original) === bytes.length);
      if (!candidates.length) return undefined;
      const wanted = hash(bytes);
      for (const original of candidates) {
        if (hash(await fs.promises.readFile(pathOf(original))) === wanted) return original;
      }
      return undefined;
    },
    /** Borra los archivos que no son de ninguno de `list`. */
    sweep(list) {
      const known = new Set(list.map(nameOf));
      for (const name of fs.readdirSync(dir)) {
        const { name: id, ext } = path.parse(name);
        if (!known.has(name)) remove({ id, ext: ext.slice(1) });
      }
    },
    /**
     * Lo entero o, si dura más de lo que entra en el editor, los 20 minutos que siguen a `from`:
     * { bytes, ext, convert, offset }. `offset` es en qué segundo del original empieza.
     */
    async read(original, from) {
      const { ext, convert, duration } = original;
      if (duration > MAX_IMPORT_SECONDS) {
        const part = await cutFragments(pathOf(original), from, MAX_IMPORT_SECONDS);
        if (!part) throw new Error('Dura más de 20 minutos, y de esa página no puedo traer solo una parte.');
        return { bytes: part.bytes, ext, convert, offset: part.start };
      }
      return { bytes: new Uint8Array(await fs.promises.readFile(pathOf(original))), ext, convert, offset: 0 };
    },
  };
}
