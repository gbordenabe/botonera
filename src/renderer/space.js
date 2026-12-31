// La ventana «Liberar espacio»: los audios originales guardados, y cuáles borrar.
import { describeLoss, formatSize, listOriginals } from '../shared/library.js';
import { $, confirmAction, element, openDialog, toast } from './dialogs.js';

export const NO_SOUNDS = 'Todavía sin sonidos';

const total = (list) => list.reduce((sum, { bytes }) => sum + bytes, 0);

/** `update` recibe el estado nuevo para dibujarlo. */
export async function freeSpace({ api, getState, update }) {
  const dialog = $('#space-dialog');
  const all = $('[data-all-originals]', dialog);
  const button = $('button.danger', dialog);
  const originals = listOriginals(getState(), await api.originalSizes());
  const boxes = new Map();
  const chosen = () => originals.filter(({ id }) => boxes.get(id).checked);

  function draw() {
    const list = chosen();
    button.disabled = list.length === 0;
    button.textContent = 'Borrar originales';
    if (list.length) button.textContent = `Borrar ${list.length === 1 ? '1 original' : `${list.length} originales`} (${formatSize(total(list))})`;
    all.checked = list.length === originals.length;
    all.indeterminate = list.length > 0 && !all.checked;
  }

  $('[data-list]', dialog).replaceChildren(...originals.map(({ id, title, source, bytes, places }) => {
    const box = element('input', { type: 'checkbox', onchange: draw });
    boxes.set(id, box);
    return element('li', {}, element(
      'label', { className: 'inline' },
      box,
      element('strong', { text: title }),
      element('span', { className: 'hint', text: source }),
      element('span', { className: 'original-size', text: formatSize(bytes) }),
    ), element('p', { className: 'hint', text: places || NO_SOUNDS, title: places }));
  }));
  $('[data-total]', dialog).textContent = `Los audios originales ocupan ${formatSize(total(originals))}. Sirven para alargar un sonido y para no volver a bajar el mismo link.`;
  all.onchange = () => {
    for (const box of boxes.values()) box.checked = all.checked;
    draw();
  };
  button.onclick = async () => {
    const list = chosen();
    const confirmed = await confirmAction({
      title: list.length === 1 ? `¿Borrar el original de «${list[0].title}»?` : `¿Borrar ${list.length} originales?`,
      detail: describeLoss(list),
      action: list.length === 1 ? 'Borrar original' : 'Borrar originales',
    });
    if (!confirmed) return;
    try {
      update(await api.deleteOriginals(list.map(({ id }) => id)));
      dialog.close('');
      toast(`Liberé ${formatSize(total(list))}.`);
    } catch (error) {
      toast(error.message, 'error');
    }
  };
  draw();
  await openDialog(dialog);
}
