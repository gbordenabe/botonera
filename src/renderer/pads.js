import { activeBoard, soundsInView } from '../shared/library.js';
import { startsOfSeries } from '../shared/series.js';
import { createArranger } from './arranger.js';
import { $, element, onMac, shortcutLabel } from './dialogs.js';

// En Mac, Ctrl + clic es clic derecho.
const wantsToSelect = (event) => (onMac ? event.metaKey : event.ctrlKey);

/**
 * Los sonidos de la pestaña abierta y el modo para elegir varios.
 * `actions` recibe siempre una lista de ids; las que cambian algo devuelven si se hizo.
 */
export function createPads({ getState, playing, waiting, isBroken, play, playSeries, stopOrQueue, edit, editShortcut, actions }) {
  const selected = new Set();
  let selecting = false;
  let working = false;
  let shownTab = '';

  function action(sound, name, { text, label, className = '', onclick }) {
    const button = element('button', { type: 'button', className, text, title: label, onclick });
    button.setAttribute('aria-label', `${label}: ${sound.name}`);
    button.dataset.key = `${name}-${sound.id}`;
    return button;
  }

  function padActions(sound) {
    const listen = action(sound, 'listen', { text: 'Solo yo', label: 'Escuchar solo yo', onclick: () => play(sound.id, true) });
    if (sound.archived) {
      return [
        listen,
        action(sound, 'restore', { text: 'Desarchivar', label: 'Desarchivar', onclick: () => actions.archive([sound.id], false) }),
        action(sound, 'delete', { text: 'Borrar', label: 'Borrar', onclick: () => actions.remove([sound.id]) }),
      ];
    }
    const star = action(sound, 'star', {
      className: 'star',
      text: sound.favorite ? '★' : '☆',
      label: 'Favorito',
      onclick: () => actions.favorite([sound.id], !sound.favorite),
    });
    star.setAttribute('aria-pressed', sound.favorite);
    return [
      star,
      listen,
      action(sound, 'shortcut', { text: 'Atajo', label: 'Atajo', onclick: () => editShortcut(sound.id) }),
      action(sound, 'edit', { text: 'Editar', label: 'Editar', onclick: () => edit(sound.id) }),
    ];
  }

  /** `starts` dice qué sonidos tienen partes después, y cuáles son la primera. */
  function renderPad(sound, starts) {
    const key = element('button', {
      type: 'button',
      className: 'pad-key',
      draggable: !sound.archived,
      onclick: (event) => (selecting || wantsToSelect(event) ? toggle(sound.id) : play(sound.id)),
    }, element('span', { className: 'pad-name', text: sound.name }));
    key.dataset.key = `play-${sound.id}`;
    if (isBroken(sound.id)) key.append(element('span', { className: 'pad-problem', text: 'Falta el audio' }));
    if (sound.shortcut && !sound.archived) {
      const busy = getState().busyShortcuts.includes(sound.shortcut);
      const label = shortcutLabel(sound.shortcut);
      key.append(element('span', {
        className: busy ? 'pad-shortcut busy' : 'pad-shortcut',
        text: busy ? `${label} (ocupado)` : label,
        title: busy ? 'Otro programa está usando este atajo. Cambialo en Atajo.' : '',
      }));
    }
    key.append(element('span', { className: 'pad-turn', title: 'Turno en la cola', hidden: true }));
    const pad = element('article', {
      className: 'pad',
      oncontextmenu(event) {
        event.preventDefault();
        if (!selecting) stopOrQueue(sound.id);
      },
    }, key, element('div', { className: 'pad-actions' }, ...padActions(sound)));
    if (starts.has(sound.id)) {
      key.after(action(sound, 'series', {
        text: '▶▶',
        label: 'Reproducir en cola',
        className: starts.get(sound.id) ? 'pad-series first' : 'pad-series',
        onclick: () => playSeries(sound.id),
      }));
    }
    pad.dataset.color = sound.color;
    pad.style.setProperty('--shade', sound.shade);
    pad.dataset.id = sound.id;
    return pad;
  }

  function render() {
    const state = getState();
    const sounds = soundsInView(state);
    const tab = `${state.view} ${state.activeBoardId}`;
    if (tab !== shownTab) stopSelecting();
    shownTab = tab;
    const starts = new Map(state.boards.flatMap((board) => [...startsOfSeries(board.sounds)]));
    $('#pads').replaceChildren(...sounds.map((sound) => renderPad(sound, starts)));
    $('#empty').hidden = sounds.length > 0;
    let reason = state.view;
    if (reason === 'board' && activeBoard(state).sounds.length) reason = 'archived';
    for (const message of document.querySelectorAll('#empty > div')) message.hidden = message.dataset.empty !== reason;
    $('#select').disabled = sounds.length === 0;
    drawSelection();
    drawVoices();
  }

  function drawVoices() {
    const voices = playing();
    const turns = Map.groupBy(waiting().entries(), ([, { id }]) => id);
    for (const pad of document.querySelectorAll('.pad')) {
      const voice = voices.get(pad.dataset.id);
      pad.classList.toggle('playing', Boolean(voice));
      pad.classList.toggle('private', Boolean(voice?.onlyMonitor));
      pad.style.setProperty('--progress', voice ? voice.progress.toFixed(3) : 0);
      const turn = $('.pad-turn', pad);
      const text = (turns.get(pad.dataset.id) ?? []).map(([index]) => index + 1).join(', ');
      if (turn.textContent !== text) turn.textContent = text;
      turn.hidden = !text;
    }
  }

  // ---------- Elegir varios ----------

  function drawSelection() {
    const { view } = getState();
    const sounds = soundsInView(getState());
    const visible = new Set(sounds.map((sound) => sound.id));
    for (const id of selected) if (!visible.has(id)) selected.delete(id);
    const chosen = sounds.filter((sound) => selected.has(sound.id));

    $('#board-head').hidden = selecting;
    $('#selection-bar').hidden = !selecting;
    $('#pads').classList.toggle('selecting', selecting);
    for (const pad of document.querySelectorAll('.pad')) {
      const isChosen = selected.has(pad.dataset.id);
      const key = $('.pad-key', pad);
      pad.classList.toggle('selected', isChosen);
      if (selecting) key.setAttribute('aria-pressed', isChosen);
      else key.removeAttribute('aria-pressed');
    }
    $('#selection-count').textContent = selected.size === 1 ? '1 elegido' : `${selected.size} elegidos`;
    $('#select-all').textContent = sounds.length > 0 && chosen.length === sounds.length ? 'Elegir ninguno' : 'Elegir todos';
    for (const button of document.querySelectorAll('[data-bulk]')) button.disabled = working || chosen.length === 0;
    const favorite = $('[data-bulk=favorite]');
    favorite.hidden = view === 'archive';
    $('[data-bulk=move]').hidden = view === 'archive';
    favorite.setAttribute('aria-pressed', allFavorites(chosen));
    $('[data-bulk=archive]').textContent = view === 'archive' ? 'Desarchivar' : 'Archivar';
  }

  const allFavorites = (sounds) => sounds.length > 0 && sounds.every((sound) => sound.favorite);
  /** Los elegidos, en el orden en que se ven y no en el que se tocaron. */
  const chosenInOrder = () => soundsInView(getState()).map(({ id }) => id).filter((id) => selected.has(id));

  function toggle(id) {
    selecting = true;
    if (!selected.delete(id)) selected.add(id);
    drawSelection();
  }

  function stopSelecting() {
    const hadFocus = $('#selection-bar').contains(document.activeElement);
    selecting = false;
    selected.clear();
    drawSelection();
    if (hadFocus) $('#select').focus();
  }

  const bulk = {
    favorite: (ids) => {
      const chosen = soundsInView(getState()).filter((sound) => ids.includes(sound.id));
      return actions.favorite(ids, !allFavorites(chosen));
    },
    move: (ids) => actions.move(ids),
    archive: (ids) => actions.archive(ids, getState().view !== 'archive'),
    export: (ids) => actions.export(ids),
    remove: (ids) => actions.remove(ids),
  };

  for (const button of document.querySelectorAll('[data-bulk]')) {
    button.addEventListener('click', async () => {
      const ids = chosenInOrder();
      working = true;
      drawSelection();
      const done = await bulk[button.dataset.bulk](ids);
      working = false;
      // Si mientras tanto eligió otros, los sigue teniendo elegidos.
      if (done && [...selected].every((id) => ids.includes(id))) stopSelecting();
      else drawSelection();
    });
  }
  $('#select').addEventListener('click', () => {
    selecting = true;
    drawSelection();
    $('#select-all').focus();
  });
  $('#select-all').addEventListener('click', () => {
    const sounds = soundsInView(getState());
    if (selected.size === sounds.length) selected.clear();
    else for (const { id } of sounds) selected.add(id);
    drawSelection();
  });
  $('#selection-done').addEventListener('click', stopSelecting);
  window.addEventListener('keydown', (event) => {
    if (selecting && event.key === 'Escape' && !$('dialog[open]')) stopSelecting();
  });

  const arranger = createArranger({
    getState,
    chosen: (id) => (selected.has(id) ? chosenInOrder() : [id]),
    reorder: actions.reorder,
    async send(ids, boardId) {
      const wereSelected = selected.has(ids[0]);
      if (await actions.send(ids, boardId) && wereSelected) stopSelecting();
    },
  });

  return { render, drawVoices, isDragging: arranger.active };
}
