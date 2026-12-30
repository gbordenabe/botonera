import { formatSeconds } from '../shared/trim.js';
import { $, openDialog } from './dialogs.js';
import { createSplitter } from './splitter.js';
import { createTrimmer } from './trimmer.js';
import { createWave } from './wave.js';

/**
 * Abre el editor de un audio largo y devuelve los tramos a guardar, cada uno { name, start, end }.
 * La lista vuelve vacía si se cancela. `at` es desde dónde ofrecer el tramo, si ya se sabe.
 */
export async function chooseRanges(engine, buffer, name, at = null) {
  const dialog = $('#trim-dialog');
  const nameField = $('[name=name]', dialog);
  const listeners = new AbortController();
  const { signal } = listeners;
  const wave = createWave({ dialog, engine, buffer, signal });
  const modes = {
    range: createTrimmer({ dialog, wave, signal, at, name }),
    parts: createSplitter({ dialog, wave, signal }),
  };
  const { duration } = buffer;
  const length = `«${name}» dura ${formatSeconds(duration)} ${duration < 60 ? 's' : 'min'}.`;
  let mode;

  function setMode(key) {
    mode = modes[key];
    dialog.dataset.mode = key;
    for (const node of dialog.querySelectorAll('[data-only]')) node.hidden = node.dataset.only !== key;
    $('[data-intro]', dialog).textContent = `${length} ${mode.hint}`;
    nameField.disabled = false;
    wave.setMode(mode);
  }

  for (const input of dialog.querySelectorAll('[name=mode]')) {
    input.checked = input.value === 'range';
    input.addEventListener('change', () => setMode(input.value), { signal });
  }
  nameField.value = name;
  dialog.addEventListener('keydown', (event) => {
    // Enter en un campo o una casilla enviaría el formulario, y se guardaría sin ver el resultado.
    if (event.key === 'Enter' && event.target.matches('input') && event.target !== nameField) event.preventDefault();
  }, { signal });

  const answer = openDialog(dialog);
  setMode('range');
  wave.draw();

  const result = await answer;
  listeners.abort();
  wave.stop();
  return result === 'ok' ? mode.result(nameField.value.trim() || name) : [];
}
