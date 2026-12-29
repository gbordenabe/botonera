// Modo «Un tramo»: elegir hasta un minuto de un audio, o todo si entra.
import { MAX_SECONDS } from '../shared/limits.js';
import {
  formatLength, formatSeconds, initialSelection, moveEnd, moveStart, moveWhole, parseSeconds, placeEnd, placeStart,
} from '../shared/trim.js';
import { $ } from './dialogs.js';
import { drag, onCommit } from './wave.js';

const MOVERS = { start: moveStart, end: moveEnd };
const PLACERS = { start: placeStart, end: placeEnd };

export function createTrimmer({ dialog, wave, signal, at }) {
  const fields = { start: $('[name=start]', dialog), end: $('[name=end]', dialog) };
  const handles = { start: $('[data-drag=start]', dialog), end: $('[data-drag=end]', dialog) };
  const previewButton = $('[data-preview]', dialog);
  const saveButton = $('button[value=ok]', dialog);
  const { duration } = wave;
  let selection = initialSelection(duration, at);

  function render() {
    const { start, end } = selection;
    wave.markRange(start, end);
    wave.markOverview(start, end);
    for (const edge of ['start', 'end']) {
      if (document.activeElement !== fields[edge]) fields[edge].value = formatSeconds(selection[edge]);
      handles[edge].setAttribute('aria-valuemin', '0');
      handles[edge].setAttribute('aria-valuemax', duration.toFixed(2));
      handles[edge].setAttribute('aria-valuenow', selection[edge].toFixed(2));
      handles[edge].setAttribute('aria-valuetext', `${formatSeconds(selection[edge])} segundos`);
    }
    $('[data-length]', dialog).textContent = `Dura ${formatLength(end - start)} s`;
    saveButton.textContent = 'Guardar sonido';
    saveButton.disabled = false;
  }

  function select(next) {
    selection = next;
    wave.stop();
    render();
  }

  const follow = () => wave.reveal(selection);

  for (const edge of ['start', 'end']) {
    const move = (seconds) => select(MOVERS[edge](selection, seconds, duration));
    handles[edge].addEventListener('pointerdown', (event) => {
      handles[edge].focus();
      drag(event, (moved) => move(wave.secondsAt(moved)), follow);
    }, { signal });
    handles[edge].addEventListener('keydown', (event) => {
      const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      move(selection[edge] + step * (event.shiftKey ? 1 : 0.05));
      follow();
    }, { signal });
    onCommit(fields[edge], () => {
      const seconds = parseSeconds(fields[edge].value);
      if (seconds !== null) select(PLACERS[edge](selection, seconds, duration));
      fields[edge].value = formatSeconds(selection[edge]);
      follow();
    }, signal);
  }
  $('[data-drag=whole]', dialog).addEventListener('pointerdown', (event) => {
    const origin = selection;
    const from = wave.secondsAt(event);
    drag(event, (moved) => select(moveWhole(origin, wave.secondsAt(moved) - from, duration)), follow);
  }, { signal });
  previewButton.addEventListener('click', () => wave.togglePreview(selection), { signal });

  return {
    hint: duration > MAX_SECONDS ? 'Quedate con un tramo de hasta 1 minuto.' : 'Guardalo entero o quedate con un tramo.',
    render,
    follow,
    jump(seconds) {
      select(moveWhole(selection, seconds - (selection.start + selection.end) / 2, duration));
      follow();
    },
    showPreview(range) {
      previewButton.textContent = range ? 'Detener' : 'Escuchar tramo solo yo';
    },
    result: (name) => [{ name, ...selection }],
  };
}
