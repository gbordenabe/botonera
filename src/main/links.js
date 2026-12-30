import { momentIn } from '../shared/link.js';

/**
 * De un link a un audio original guardado. Si ya está, no se vuelve a bajar: lo que se reconoce por el
 * link ni siquiera necesita internet.
 */
export function createLinks({ store, downloader }) {
  const saved = ({ id, title, duration }, start) => ({ id: null, original: id, title, duration, start });

  return {
    /**
     * Qué hay en el link: { id, original, title, duration, start }. Si ya estaba, `original` es el
     * guardado; si no, `id` es con qué pedirle a `download` que lo traiga.
     */
    async inspect(link, onProgress) {
      const known = store.findOriginal({ link });
      if (known) return saved(known, momentIn(link));
      const { video, ...found } = await downloader.inspect(link, onProgress);
      const same = store.findOriginal({ link, video });
      if (!same) return { ...found, original: null };
      await downloader.cancel();
      return saved(same, found.start);
    },
    /** Lo baja y lo guarda entero. Devuelve el pedazo desde `from` (ver readOriginal), con `original`. */
    async download(id, from, onProgress) {
      const original = await downloader.download(id, store.keepOriginal, onProgress);
      try {
        return { original, ...await store.readOriginal(original, from) };
      } catch (error) {
        store.releaseOriginal(original);
        throw error;
      }
    },
  };
}
