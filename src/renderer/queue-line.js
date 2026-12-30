// La línea de la cola: lo que espera, en orden. Se saca de a uno y se acomoda arrastrando o con el teclado.
import { dropSpot } from '../shared/arrange.js';
import { $, element } from './dialogs.js';

/**
 * `waiting()` da los turnos en orden, { turn, id }. `drop(turn)` saca uno, `move(turn, before)` lo pone
 * adelante de otro, o al final con null, y `clear()` los saca a todos.
 */
export function createQueueLine({ waiting, findSound, drop, move, clear }) {
  const root = $('#queue-line');
  const list = $('ol', root);
  const chips = new Map();
  let shown = '';
  let dragged = null;

  function createChip(turn) {
    const number = element('span', { className: 'chip-turn' });
    const name = element('span', { className: 'chip-name' });
    const remove = element('button', { type: 'button', text: '✕', tabIndex: -1, onclick: () => drop(turn) });
    const node = element('li', {
      className: 'chip', draggable: true, tabIndex: 0, title: 'Arrastralo para cambiar el orden. También con las flechas; Supr lo saca.',
    }, number, name, remove);
    node.dataset.turn = turn;
    node.addEventListener('keydown', (event) => {
      const turns = waiting().map((item) => item.turn);
      const index = turns.indexOf(turn);
      const actions = {
        ArrowLeft: () => index > 0 && move(turn, turns[index - 1]),
        ArrowRight: () => index < turns.length - 1 && move(turn, turns[index + 2] ?? null),
        Delete: () => drop(turn),
        Backspace: () => drop(turn),
      };
      if (!actions[event.key]) return;
      event.preventDefault();
      actions[event.key]();
    });
    return { node, number, name, remove };
  }

  /** Corre en cada cuadro: toca solo lo que cambió, para no cortar un arrastre ni perder el foco. */
  function draw() {
    const items = waiting().map(({ turn, id }) => ({ turn, sound: findSound(id) })).filter(({ sound }) => sound);
    const next = items.map(({ turn, sound }) => `${turn} ${sound.color} ${sound.shade} ${sound.name}`).join('\n');
    if (next === shown) return;
    shown = next;
    const focused = document.activeElement?.closest('#queue-line .chip');
    const focusedAt = focused ? [...list.children].indexOf(focused) : -1;

    for (const [turn, { node }] of chips) {
      if (items.some((item) => item.turn === turn)) continue;
      node.remove();
      chips.delete(turn);
    }
    for (const [index, { turn, sound }] of items.entries()) {
      if (!chips.has(turn)) chips.set(turn, createChip(turn));
      const { node, number, name, remove } = chips.get(turn);
      number.textContent = index + 1;
      name.textContent = sound.name;
      remove.setAttribute('aria-label', `Sacar de la cola: ${sound.name}`);
      node.dataset.color = sound.color;
      node.style.setProperty('--shade', sound.shade);
      if (list.children[index] !== node) list.insertBefore(node, list.children[index] ?? null);
    }
    root.hidden = items.length === 0;
    if (!focused || focused.contains(document.activeElement)) return;
    // Al moverlo, el navegador le saca el foco. Si ya no está, sigue el que quedó en su lugar.
    const target = focused.isConnected ? focused : list.children[Math.min(focusedAt, items.length - 1)];
    target?.focus();
  }

  function mark(spot) {
    for (const node of list.children) {
      node.classList.toggle('dragging', node === dragged);
      if (node === spot?.beside) node.dataset.drop = spot.side;
      else delete node.dataset.drop;
    }
  }

  function targetOf({ target, clientX }) {
    if (!root.contains(target) || !dragged.isConnected) return null;
    const nodes = [...list.children];
    const boxes = nodes.map((node) => node.getBoundingClientRect());
    // Es una sola fila: no importa si el puntero quedó un poco más arriba o más abajo.
    const { index, beside, side } = dropSpot(boxes, clientX, boxes[0].top + boxes[0].height / 2);
    const before = nodes.slice(index).find((node) => node !== dragged);
    return { beside: nodes[beside], side, before: before ? Number(before.dataset.turn) : null };
  }

  function finish() {
    dragged = null;
    mark(null);
  }

  list.addEventListener('dragstart', (event) => {
    dragged = event.target.closest('.chip');
    event.dataTransfer.effectAllowed = 'move';
    // En el turno y no en la ventana: si arranca y desaparece en el medio, el aviso le llega igual.
    dragged.addEventListener('dragend', finish, { once: true });
  });
  window.addEventListener('dragover', (event) => {
    if (!dragged) return;
    event.preventDefault();
    const spot = targetOf(event);
    event.dataTransfer.dropEffect = spot ? 'move' : 'none';
    mark(spot);
  });
  window.addEventListener('drop', (event) => {
    if (!dragged) return;
    event.preventDefault();
    const spot = targetOf(event);
    const turn = Number(dragged.dataset.turn);
    finish();
    if (spot) move(turn, spot.before);
  });
  // La rueda del mouse es vertical, y la línea se desplaza de costado.
  list.addEventListener('wheel', (event) => {
    if (!event.deltaX) list.scrollLeft += event.deltaY;
  }, { passive: true });
  $('button[data-clear]', root).addEventListener('click', clear);

  return { draw, isDragging: () => dragged !== null };
}
