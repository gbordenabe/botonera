// Modo «Elegir tramos»: quedarse con uno o más tramos de un audio, de hasta un minuto cada uno.
import { MAX_SECONDS } from '../shared/limits.js';
import { MAX_KEPT_PARTS, partName } from '../shared/split.js';
import {
  formatLength, formatSeconds, freeSelection, initialSelection, moveEnd, moveStart, moveWhole, parseSeconds, placeEnd,
  placeStart,
} from '../shared/trim.js';
import { $, element } from './dialogs.js';
import { drag, onCommit } from './wave.js';

const MOVERS = { start: moveStart, end: moveEnd };
const PLACERS = { start: placeStart, end: placeEnd };

/**
 * `only` es el tramo que ya tiene un sonido: se cambia ese, y no se pueden agregar otros. `offered` es con
 * cuál arrancar, y `at`, desde dónde.
 */
export function createTrimmer({ dialog, wave, signal, at, offered, current: only, name, setSave }) {
  const fields = { start: $('[name=start]', dialog), end: $('[name=end]', dialog) };
  const handles = { start: $('[data-drag=start]', dialog), end: $('[data-drag=end]', dialog) };
  const whole = $('[data-drag=whole]', dialog);
  const previewButton = $('[data-preview]', dialog);
  const addButton = $('[data-add]', dialog);
  // Con un solo tramo, el nombre es el de abajo. Con más, cada uno lleva el suyo en la lista.
  const onlyName = $('[name=name]', dialog);
  const list = $('[data-range-list]', dialog);
  const waveMarks = $('[data-ranges]', dialog);
  const overviewMarks = $('[data-overview-ranges]', dialog);
  const { duration } = wave;
  const ranges = [];
  let created = 0;
  let playing = null;
  let current = createRange(only ?? offered ?? initialSelection(duration, at));
  addButton.hidden = Boolean(only);
  signal.addEventListener('abort', () => {
    // Las filas y las marcas retienen el audio decodificado, que puede ocupar cientos de MB.
    for (const node of [list, waveMarks, overviewMarks]) node.replaceChildren();
  });

  /** Un tramo con su fila en la lista y sus marcas en la onda y en la vista general. */
  function createRange(selection) {
    created += 1;
    const row = $('#range-row').content.firstElementChild.cloneNode(true);
    const mark = element('div', { className: 'range-mark' });
    const spot = element('div', { className: 'range-mark', title: 'Volver a este tramo' });
    const defaultName = created === 1 ? name : partName(name, created);
    const range = { selection, row, mark, spot, defaultName, nameField: $('input', row), listen: $('[data-listen]', row) };
    range.nameField.value = defaultName;
    range.nameField.placeholder = defaultName;

    const pick = () => {
      if (range !== current && ranges.includes(range)) choose(range);
    };
    row.addEventListener('focusin', pick);
    row.addEventListener('click', pick);
    for (const node of [mark, spot]) {
      node.addEventListener('pointerdown', (event) => {
        // Si no, la vista general tomaría el clic como «llevá el tramo actual ahí».
        event.stopPropagation();
        pick();
      });
    }
    range.listen.addEventListener('click', () => wave.togglePreview(range.selection));
    $('[data-remove]', row).addEventListener('click', () => remove(range));
    list.append(row);
    waveMarks.append(mark);
    overviewMarks.append(spot);
    ranges.push(range);
    return range;
  }

  function drawListen(range) {
    range.listen.textContent = range === playing ? 'Detener' : 'Escuchar solo yo';
    range.listen.setAttribute('aria-label', `${range.listen.textContent} el tramo ${ranges.indexOf(range) + 1}`);
  }

  function drawRange(range, i) {
    const { selection, row, mark, spot, nameField } = range;
    const isCurrent = range === current;
    for (const node of [$('[data-number]', row), mark]) node.textContent = i + 1;
    $('[data-range]', row).textContent = `${formatSeconds(selection.start)} a ${formatSeconds(selection.end)}`;
    nameField.setAttribute('aria-label', `Nombre del tramo ${i + 1}`);
    $('[data-remove]', row).setAttribute('aria-label', `Quitar el tramo ${i + 1}`);
    drawListen(range);
    if (isCurrent) row.setAttribute('aria-current', 'true');
    else row.removeAttribute('aria-current');
    wave.placePart(mark, selection);
    wave.placeOnOverview(spot, selection);
    // El actual ya se ve, con sus bordes para arrastrar.
    mark.hidden ||= isCurrent;
    spot.hidden = isCurrent;
  }

  function render() {
    const { start, end } = current.selection;
    const several = ranges.length > 1;
    wave.markRange(start, end);
    wave.markOverview(start, end);
    for (const edge of ['start', 'end']) {
      const value = current.selection[edge];
      if (document.activeElement !== fields[edge]) fields[edge].value = formatSeconds(value);
      handles[edge].setAttribute('aria-valuemin', '0');
      handles[edge].setAttribute('aria-valuemax', duration.toFixed(2));
      handles[edge].setAttribute('aria-valuenow', value.toFixed(2));
      handles[edge].setAttribute('aria-valuetext', `${formatSeconds(value)} segundos`);
    }
    $('[data-length]', dialog).textContent = `Dura ${formatLength(end - start)} s`;
    ranges.forEach(drawRange);
    whole.dataset.number = several ? ranges.indexOf(current) + 1 : '';
    list.hidden = !several;
    onlyName.disabled = several;
    addButton.disabled = ranges.length >= MAX_KEPT_PARTS;
    const save = only ? 'Guardar cambios' : 'Guardar sonido';
    setSave(several ? `Guardar ${ranges.length} sonidos` : save, true);
  }

  function select(next) {
    current.selection = next;
    wave.stop();
    render();
  }

  const follow = () => wave.reveal(current.selection);

  function choose(range) {
    current = range;
    wave.stop();
    render();
    follow();
    range.row.scrollIntoView({ block: 'nearest' });
  }

  function add() {
    if (ranges.length === 1) current.nameField.value = onlyName.value;
    const taken = ranges.map(({ selection }) => selection);
    choose(createRange(freeSelection(taken, current.selection, duration)));
    current.nameField.focus();
    current.nameField.select();
  }

  function remove(range) {
    const index = ranges.indexOf(range);
    ranges.splice(index, 1);
    for (const node of [range.row, range.mark, range.spot]) node.remove();
    choose(range === current ? ranges[Math.min(index, ranges.length - 1)] : current);
    if (ranges.length === 1) onlyName.value = nameOf(current);
  }

  const nameOf = ({ nameField, defaultName }) => nameField.value.trim() || defaultName;

  for (const edge of ['start', 'end']) {
    const move = (seconds) => select(MOVERS[edge](current.selection, seconds, duration));
    handles[edge].addEventListener('pointerdown', (event) => {
      handles[edge].focus();
      drag(event, (moved) => move(wave.secondsAt(moved)), follow);
    }, { signal });
    handles[edge].addEventListener('keydown', (event) => {
      const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      move(current.selection[edge] + step * (event.shiftKey ? 1 : 0.05));
      follow();
    }, { signal });
    onCommit(fields[edge], () => {
      const seconds = parseSeconds(fields[edge].value);
      if (seconds !== null) select(PLACERS[edge](current.selection, seconds, duration));
      fields[edge].value = formatSeconds(current.selection[edge]);
      follow();
    }, signal);
  }
  whole.addEventListener('pointerdown', (event) => {
    const origin = current.selection;
    const from = wave.secondsAt(event);
    drag(event, (moved) => select(moveWhole(origin, wave.secondsAt(moved) - from, duration)), follow);
  }, { signal });
  previewButton.addEventListener('click', () => wave.togglePreview(current.selection), { signal });
  addButton.addEventListener('click', add, { signal });

  return {
    hint: duration > MAX_SECONDS ? 'Quedate con uno o más tramos de hasta 1 minuto.' : 'Guardalo entero o quedate con uno o más tramos.',
    render,
    follow,
    jump(seconds) {
      const { start, end } = current.selection;
      select(moveWhole(current.selection, seconds - (start + end) / 2, duration));
      follow();
    },
    /** Lo que suena es siempre el tramo actual: tocar «Escuchar» en otra fila primero la elige. */
    showPreview(range) {
      const next = range ? current : null;
      if (next === playing) return;
      playing = next;
      previewButton.textContent = playing ? 'Detener' : 'Escuchar tramo solo yo';
      ranges.forEach(drawListen);
    },
    result: (chosen) => (ranges.length === 1
      ? [{ name: chosen, ...current.selection }]
      : ranges.map((range) => ({ name: nameOf(range), ...range.selection }))),
  };
}
