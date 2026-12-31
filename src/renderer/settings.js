// La ventana «Ajustes»: lo que se toca de vez en cuando, repartido en secciones.
import { $, openDialog } from './dialogs.js';

/**
 * `sections[nombre]` puede tener `enter()`, que dibuja la sección al mostrarla, y `leave()`, al irse de ella
 * o cerrar la ventana. `fail(error)` avisa si una no se pudo dibujar.
 */
export function createSettings({ sections, fail }) {
  const dialog = $('#settings-dialog');
  const tabs = [...dialog.querySelectorAll('[data-section]')];
  let shown = null;
  let last = tabs[0].dataset.section;

  function leave() {
    sections[shown]?.leave?.();
    shown = null;
  }

  async function show(name) {
    if (shown === name) return;
    leave();
    shown = name;
    last = name;
    for (const tab of tabs) {
      if (tab.dataset.section === name) tab.setAttribute('aria-current', 'true');
      else tab.removeAttribute('aria-current');
    }
    for (const panel of dialog.querySelectorAll('[data-panel]')) panel.hidden = panel.dataset.panel !== name;
    await Promise.resolve(sections[name]?.enter?.()).catch(fail);
  }

  for (const tab of tabs) tab.addEventListener('click', () => show(tab.dataset.section));

  return {
    /** Se abre en esa sección, o en la última que se vio. */
    async open(name = last) {
      show(name);
      if (dialog.open) return;
      await openDialog(dialog);
      leave();
    },
    close: () => dialog.close(''),
  };
}
