// La sección «Espacio» de Ajustes: los audios originales guardados, y cuáles borrar.
import { describeLoss, formatSize, listOriginals } from '../shared/library.js';
import { $, confirmAction, element, toast } from './dialogs.js';

export const NO_SOUNDS = 'Todavía sin sonidos';

const total = (list) => list.reduce((sum, { bytes }) => sum + bytes, 0);

/** `update` recibe el estado nuevo para dibujarlo. */
export function createSpace({ api, getState, update }) {
  const root = $('#space-panel');
  const all = $('[data-all-originals]', root);
  const button = $('button.danger', root);
  let originals = [];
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

  async function enter() {
    originals = listOriginals(getState(), await api.originalSizes());
    boxes.clear();
    $('[data-list]', root).replaceChildren(...originals.map(({ id, title, source, bytes, places }) => {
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
    $('[data-some]', root).hidden = originals.length === 0;
    $('#space-total').textContent = originals.length
      ? `Los audios originales ocupan ${formatSize(total(originals))}. Sirven para alargar un sonido y para no volver a bajar el mismo link.`
      : 'No hay nada para borrar. Acá aparecen los audios originales de lo que recortes, bajes o grabes.';
    draw();
  }

  all.addEventListener('change', () => {
    for (const box of boxes.values()) box.checked = all.checked;
    draw();
  });
  button.addEventListener('click', async () => {
    const list = chosen();
    const confirmed = await confirmAction({
      title: list.length === 1 ? `¿Borrar el original de «${list[0].title}»?` : `¿Borrar ${list.length} originales?`,
      detail: describeLoss(list),
      action: list.length === 1 ? 'Borrar original' : 'Borrar originales',
    });
    if (!confirmed) return;
    try {
      update(await api.deleteOriginals(list.map(({ id }) => id)));
      toast(`Liberé ${formatSize(total(list))}.`);
      await enter();
    } catch (error) {
      toast(error.message, 'error');
    }
  });

  return { enter };
}
