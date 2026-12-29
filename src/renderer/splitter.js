// Modo «Varias partes»: dividir un audio en tramos seguidos y guardar los que queden tildados.
import { MAX_KEPT_PARTS, buildParts, clampPart, isKept, partName, suggestedSizes } from '../shared/split.js';
import { formatLength, formatSeconds, parseSeconds } from '../shared/trim.js';
import { $, element } from './dialogs.js';
import { drag, onCommit } from './wave.js';

const FIRST_SIZE = 10;
const sounds = (count) => (count === 1 ? '1 sonido' : `${count} sonidos`);

export function createSplitter({ dialog, wave, signal }) {
  const list = $('[data-part-list]', dialog);
  const layer = $('[data-parts]', dialog);
  const sizeField = $('[name=size]', dialog);
  const allButton = $('[data-all]', dialog);
  const summary = $('[data-summary]', dialog);
  const saveButton = $('button[value=ok]', dialog);
  // Por posición: las duraciones distintas a la general y lo que se tildó o destildó a mano.
  const custom = new Map();
  const choices = new Map();
  let dropNew = false;
  let size = FIRST_SIZE;
  let parts = [];
  let playing = null;
  const rows = [];
  const suggestions = suggestedSizes(wave.duration).map((seconds) => ({
    seconds,
    button: element('button', {
      type: 'button', text: seconds < 60 ? `${seconds} s` : '1 min', onclick: () => divide(seconds),
    }),
  }));
  $('[data-sizes]', dialog).replaceChildren(...suggestions.map(({ button }) => button));
  signal.addEventListener('abort', () => {
    // Las filas y los botones retienen el audio decodificado, que puede ocupar cientos de MB.
    list.replaceChildren();
    layer.replaceChildren();
    $('[data-sizes]', dialog).replaceChildren();
  });

  const kept = () => parts.map((part, i) => isKept(part, choices.get(i) ?? (dropNew ? false : undefined)));

  function change(action) {
    action();
    wave.stop();
    render();
  }

  function setLength(i, seconds) {
    change(() => custom.set(i, clampPart(seconds)));
  }

  /** Las filas se reutilizan por posición: así no se pierde el foco ni se corta un arrastre. */
  function createRow(i) {
    const row = $('#part-row').content.firstElementChild.cloneNode(true);
    const segment = $('#part-segment').content.firstElementChild.cloneNode(true);
    const check = $('input[type=checkbox]', row);
    const length = $('input[type=text]', row);
    const listen = $('button', row);
    const edge = $('.wave-edge', segment);
    $('[data-number]', row).textContent = i + 1;
    $('span', segment).textContent = i + 1;
    check.setAttribute('aria-label', `Guardar la parte ${i + 1}`);
    length.setAttribute('aria-label', `Duración de la parte ${i + 1} en segundos`);

    check.addEventListener('change', () => {
      choices.set(i, check.checked);
      render();
    });
    onCommit(length, () => {
      const seconds = parseSeconds(length.value);
      if (seconds !== null) setLength(i, seconds);
      length.value = formatLength(parts[i].end - parts[i].start);
      wave.reveal(parts[i]);
    }, signal);
    listen.addEventListener('click', () => wave.togglePreview(parts[i]));
    row.addEventListener('focusin', () => wave.reveal(parts[i]));
    edge.addEventListener('pointerdown', (event) => drag(
      event,
      (moved) => setLength(i, Math.min(wave.secondsAt(moved), wave.duration) - parts[i].start),
      () => wave.reveal(parts[i]),
    ));
    list.append(row);
    layer.append(segment);

    return {
      remove() {
        row.remove();
        segment.remove();
      },
      show(part, keep) {
        $('[data-range]', row).textContent = `${formatSeconds(part.start)} a ${formatSeconds(part.end)}`;
        if (document.activeElement !== length) length.value = formatLength(part.end - part.start);
        check.checked = keep;
        row.classList.toggle('dropped', !keep);
        segment.classList.toggle('dropped', !keep);
        edge.hidden = !wave.placePart(segment, part);
      },
      showPlaying(active) {
        listen.textContent = active ? 'Detener' : 'Escuchar solo yo';
        listen.setAttribute('aria-label', `${listen.textContent} la parte ${i + 1}`);
      },
    };
  }

  function render() {
    parts = buildParts(wave.duration, size, custom);
    while (rows.length > parts.length) rows.pop().remove();
    while (rows.length < parts.length) {
      rows.push(createRow(rows.length));
      rows.at(-1).showPlaying(false);
    }
    const keep = kept();
    parts.forEach((part, i) => rows[i].show(part, keep[i]));
    wave.markView();
    for (const { seconds, button } of suggestions) button.setAttribute('aria-pressed', seconds === size && custom.size === 0);

    const count = keep.filter(Boolean).length;
    allButton.textContent = count ? 'Destildar todas' : 'Tildar todas';
    saveButton.textContent = `Guardar ${sounds(count)}`;
    saveButton.disabled = count === 0 || count > MAX_KEPT_PARTS;
    summary.textContent = `Tildadas: ${count} de ${parts.length}`;
    if (count === 0) summary.textContent = 'Tildá al menos una parte.';
    if (count > MAX_KEPT_PARTS) summary.textContent = `Se guardan hasta ${MAX_KEPT_PARTS} por vez. Destildá ${count - MAX_KEPT_PARTS}.`;
  }

  /** Divide todo de nuevo en partes iguales. */
  function divide(seconds) {
    change(() => {
      size = clampPart(seconds);
      custom.clear();
      choices.clear();
      dropNew = false;
    });
    sizeField.value = '';
    wave.zoomFor(size);
  }

  function divideAsTyped() {
    const seconds = parseSeconds(sizeField.value);
    if (seconds === null) {
      summary.textContent = 'Escribí cuántos segundos dura cada parte: por ejemplo, 23.';
      return;
    }
    divide(seconds);
    sizeField.value = formatLength(size);
  }
  sizeField.value = '';
  // También al salir del campo: si no, quien va derecho a «Guardar» guardaría la división anterior.
  onCommit(sizeField, divideAsTyped, signal);
  $('[data-divide]', dialog).addEventListener('click', divideAsTyped, { signal });
  allButton.addEventListener('click', () => {
    const keep = !kept().some(Boolean);
    parts.forEach((_, i) => choices.set(i, keep));
    // Vale también para las partes que aparezcan después, al cambiar una duración.
    dropNew = !keep;
    render();
  }, { signal });

  return {
    hint: 'Cada parte empieza donde termina la anterior y se guarda como un sonido.',
    render,
    follow: () => wave.zoomFor(size),
    jump: (seconds) => wave.centerOn(seconds),
    showPreview(range) {
      const next = range && parts.findIndex(({ start }) => start === range.start);
      if (next === playing) return;
      rows[playing]?.showPlaying(false);
      rows[next]?.showPlaying(true);
      playing = next;
    },
    result(name) {
      const keep = kept();
      return parts
        .map(({ start, end }, i) => ({ name: partName(name, i + 1), start, end }))
        .filter((_, i) => keep[i]);
    },
  };
}
