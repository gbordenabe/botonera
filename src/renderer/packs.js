import { describeExport, describeImport } from '../shared/library.js';
import { $, toast } from './dialogs.js';
import { TooLongError, prepareSounds } from './importer.js';

const REDRAW_MS = 1000;

export const isPack = (file) => /\.zip$/i.test(file.name);

/** Si se redibuja entre que se aprieta y se suelta un botón, ese clic se pierde. */
const pressing = () => Boolean($(':active'));

async function released() {
  for (let waited = 0; pressing() && waited < 2000; waited += 50) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/**
 * Importa y exporta los .zip para compartir sonidos. `update` recibe el estado nuevo para dibujarlo, y
 * `redraw` vuelve a dibujar los avisos, que toman los de acá con `notices()`.
 */
export function createPacks({ api, decode, update, redraw }) {
  let lastRedraw = 0;
  // Lo que se está haciendo, o ''.
  let importing = '';
  let exporting = '';

  function setImporting(text) {
    importing = text;
    $('#import-packs').disabled = text !== '';
    redraw();
  }

  function setExporting(text) {
    exporting = text;
    $('#export-all').disabled = text !== '';
    redraw();
  }

  /** Devuelve qué pasó con el sonido. Solo lanza si no se pudo guardar. */
  async function importSound(index, fileName, boardId) {
    let sound;
    try {
      const bytes = await api.readPackSound(index);
      if (!bytes) return 'repeated';
      [{ sound }] = await Array.fromAsync(prepareSounds(new File([bytes], fileName), { decode }));
    } catch (error) {
      return error instanceof TooLongError ? 'long' : 'failed';
    }
    const { added, state } = await api.addPackSound(index, boardId, sound);
    if (performance.now() - lastRedraw > REDRAW_MS && !pressing()) {
      update(state);
      lastRedraw = performance.now();
    }
    return added ? 'added' : 'repeated';
  }

  return {
    /** Lo que no dice de qué tablero es va a `boardId`. */
    async importPacks(files, boardId) {
      const counts = { added: 0, repeated: 0, long: 0, failed: 0 };
      setImporting('Importando…');
      for (const file of files) {
        try {
          const sounds = await api.openPack(file);
          for (const [index, { fileName, long }] of sounds.entries()) {
            setImporting(`Importando ${index + 1} de ${sounds.length}…`);
            counts[long ? 'long' : await importSound(index, fileName, boardId)] += 1;
          }
        } catch (error) {
          toast(`«${file.name}»: ${error.message}`, 'error');
        }
      }
      try {
        await released();
        update(await api.closePack());
      } finally {
        setImporting('');
      }
      if (Object.values(counts).some(Boolean)) toast(describeImport(counts), counts.long || counts.failed ? 'error' : 'info');
    },

    /** Los elegidos, o todo si `ids` es null. Devuelve si se guardó el archivo. */
    async exportPack(ids) {
      if (exporting) {
        toast('Esperá a que termine la exportación anterior.');
        return false;
      }
      setExporting('Exportando…');
      try {
        const result = await api.exportPack(ids);
        if (result) toast(describeExport(result), result.missing ? 'error' : 'info');
        return Boolean(result);
      } catch (error) {
        toast(error.message, 'error');
        return false;
      } finally {
        setExporting('');
      }
    },

    /** Los avisos de lo que se está haciendo, para mostrar arriba. */
    notices: () => [['import', importing], ['export', exporting]]
      .filter(([, text]) => text)
      .map(([key, text]) => ({ key, text, actions: [] })),
  };
}
