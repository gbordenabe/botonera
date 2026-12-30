// Acomodar sonidos arrastrándolos: a otro lugar del tablero abierto, o al nombre de otro tablero.
import { dropSpot, soundAfterDrop } from '../shared/arrange.js';
import { soundsInView } from '../shared/library.js';
import { $ } from './dialogs.js';

/**
 * `chosen(id)` dice qué sonidos van al arrastrar ese. `reorder(ids, before)` los cambia de lugar y
 * `send(ids, boardId)` los pasa a otro tablero.
 */
export function createArranger({ getState, chosen, reorder, send }) {
  // Lo que se está arrastrando: la tecla que se agarró, los sonidos que van y si ya salió de su lugar.
  let dragged = null;

  /** Qué pasaría al soltar ahí: volver a su lugar, ir a un tablero, quedar entre dos sonidos, o nada. */
  function targetOf({ target, clientX, clientY }) {
    const { view, activeBoardId } = getState();
    const board = target.closest('[data-board]');
    if (board) return view === 'board' && board.dataset.board === activeBoardId ? null : { board };
    if (target.closest('.pad-key')?.dataset.key === dragged.key.dataset.key) return { own: true };
    // Favoritos junta sonidos de todos los tableros: no tiene un orden propio.
    if (view !== 'board' || !target.closest('#board')) return null;
    const pads = [...document.querySelectorAll('.pad')];
    const { index, beside, side } = dropSpot(pads.map((pad) => pad.getBoundingClientRect()), clientX, clientY);
    return { beside: pads[beside], side, before: soundAfterDrop(soundsInView(getState()), dragged.ids, index) };
  }

  function draw(spot) {
    for (const pad of document.querySelectorAll('.pad')) {
      pad.classList.toggle('dragging', Boolean(dragged?.ids.includes(pad.dataset.id)));
      if (pad === spot?.beside) pad.dataset.drop = spot.side;
      else delete pad.dataset.drop;
    }
    for (const button of document.querySelectorAll('[data-board]')) button.classList.toggle('drop-target', button === spot?.board);
  }

  function finish() {
    dragged = null;
    draw(null);
  }

  $('#pads').addEventListener('dragstart', (event) => {
    const key = event.target.closest('.pad-key');
    dragged = { key, ids: chosen(key.closest('.pad').dataset.id), left: false };
    event.dataTransfer.effectAllowed = 'move';
    // En la tecla y no en la ventana: si se redibuja en el medio, el aviso le llega igual.
    key.addEventListener('dragend', finish, { once: true });
  });
  window.addEventListener('dragover', (event) => {
    if (!dragged) return;
    event.preventDefault();
    const spot = targetOf(event);
    if (!spot?.own) dragged.left = true;
    event.dataTransfer.dropEffect = spot ? 'move' : 'none';
    draw(spot);
  });
  window.addEventListener('drop', (event) => {
    if (!dragged) return;
    event.preventDefault();
    const { key, ids, left } = dragged;
    const spot = targetOf(event);
    finish();
    if (spot?.board) send(ids, spot.board.dataset.board);
    else if (spot?.beside) reorder(ids, spot.before);
    else if (spot?.own && !left) {
      // Nunca salió de la tecla: fue un clic con el mouse en movimiento, y el navegador no lo cuenta.
      const { ctrlKey, metaKey } = event;
      key.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey, metaKey }));
    }
  });

  return { active: () => dragged !== null };
}
