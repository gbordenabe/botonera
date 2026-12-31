import { $, toast } from './dialogs.js';

/**
 * El número de versión, el botón para buscar una nueva y el aviso cuando hay.
 * `redraw` vuelve a dibujar los avisos, que toman el de acá con `notice()`.
 */
export function createUpdates({ api, initial, redraw }) {
  let status = initial;
  let later = false;
  const fail = (error) => toast(error.message, 'error');

  $('#version').textContent = `Versión ${status.current}`;
  api.onUpdate((next) => {
    status = next;
    redraw();
  });

  $('#check-updates').addEventListener('click', async ({ currentTarget: button }) => {
    button.disabled = true;
    try {
      status = await api.checkUpdates();
      later = false;
      redraw();
      if (status.step === 'idle') toast(`Tenés la última versión, la ${status.current}.`);
    } catch (error) {
      fail(error);
    } finally {
      button.disabled = false;
    }
  });

  $('#release-notes').addEventListener('click', () => api.openReleaseNotes().catch(fail));

  function postpone() {
    later = true;
    redraw();
  }

  return {
    /** El aviso para mostrar, o null. */
    notice() {
      const { next, step, percent, automatic } = status;
      if (step === 'available' && !later) {
        return {
          text: `Hay una versión nueva: ${next}. Para instalarla, Botonera se cierra un momento y se corta tu voz.`,
          actions: [
            ['Qué trae', () => api.openReleaseNotes().catch(fail)],
            ['Más tarde', postpone],
            ['Actualizar', () => api.startUpdate().catch(fail)],
          ],
        };
      }
      if (step === 'downloading') {
        const after = automatic
          ? 'Cuando termine, Botonera se cierra, se instala y se vuelve a abrir sola.'
          : 'Cuando termine, te digo cómo instalarla.';
        return { key: 'download', text: `Bajando la ${next}…${percent === null ? '' : ` ${percent} %.`} ${after}`, actions: [] };
      }
      if (step === 'ready') {
        if (automatic) return { text: `Instalando la ${next}. Botonera se cierra y se vuelve a abrir sola.`, actions: [] };
        return {
          text: `La ${next} está lista. Al tocar Instalar, Botonera se cierra y se abre una ventana: arrastrá Botonera a Aplicaciones, elegí Reemplazar y volvé a abrirla.`,
          actions: [['Instalar', () => api.installUpdate().catch(fail)]],
        };
      }
      return null;
    },
  };
}
