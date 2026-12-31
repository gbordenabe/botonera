import { formatSeconds } from '../shared/trim.js';
import { $, openDialog } from './dialogs.js';
import { createSplitter } from './splitter.js';
import { createTrimmer } from './trimmer.js';
import { createWave } from './wave.js';

/**
 * Abre el editor de un audio largo y devuelve { ranges, again }. `ranges` son los tramos a guardar, cada
 * uno { name, start, end }, y queda vacía si se cancela. `at` es desde dónde ofrecer el tramo, si ya se
 * sabe, y `offered`, el tramo justo, { start, end }. Con `hasMore`, el audio es una parte de algo más
 * largo, y `again` dice si después se quiere otra.
 *
 * `current` es para volver a recortar un sonido: el tramo que tiene, { start, end }. Se cambia ese y nada
 * más, y `hint` dice qué se puede hacer.
 */
export async function chooseRanges(engine, buffer, name, {
  at = null, offered = null, hasMore = false, current = null, hint = '',
} = {}) {
  const dialog = $('#trim-dialog');
  const nameField = $('[name=name]', dialog);
  const saveButton = $('button[value=ok]', dialog);
  const againButton = $('[data-again]', dialog);
  const listeners = new AbortController();
  const { signal } = listeners;
  const wave = createWave({ dialog, engine, buffer, signal });
  function setSave(text, enabled) {
    saveButton.textContent = text;
    for (const button of [saveButton, againButton]) button.disabled = !enabled;
  }
  const modes = {
    range: createTrimmer({ dialog, wave, signal, at, offered, current, name, setSave }),
    parts: createSplitter({ dialog, wave, signal, setSave }),
  };
  const { duration } = buffer;
  const length = `«${name}» dura ${formatSeconds(duration)} ${duration < 60 ? 's' : 'min'}.`;
  let mode;

  function setMode(key) {
    mode = modes[key];
    dialog.dataset.mode = key;
    for (const node of dialog.querySelectorAll('[data-only]')) node.hidden = node.dataset.only !== key;
    $('[data-intro]', dialog).textContent = `${length} ${hint || mode.hint}`;
    nameField.disabled = false;
    wave.setMode(mode);
  }

  for (const input of dialog.querySelectorAll('[name=mode]')) {
    input.checked = input.value === 'range';
    input.addEventListener('change', () => setMode(input.value), { signal });
  }
  $('h2', dialog).textContent = current ? 'Recortar o alargar' : 'Recortar audio';
  $('.switch', dialog).hidden = Boolean(current);
  nameField.closest('label').hidden = Boolean(current);
  nameField.value = name;
  againButton.hidden = !hasMore;
  againButton.addEventListener('click', () => {
    if (nameField.reportValidity()) dialog.close('again');
  }, { signal });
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
  return { ranges: result ? mode.result(nameField.value.trim() || name) : [], again: result === 'again' };
}
