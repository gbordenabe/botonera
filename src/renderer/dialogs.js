import { acceleratorLabel, fromKeyEvent, modifierNames } from '../shared/accelerator.js';

export const onMac = navigator.platform.startsWith('Mac');
export const shortcutLabel = (accelerator) => acceleratorLabel(accelerator, onMac);

export const $ =(selector, root = document) => root.querySelector(selector);

export function element(tag, { className = '', text = '', ...props } = {}, ...children) {
  const node = Object.assign(document.createElement(tag), { className, ...props });
  if (text) node.textContent = text;
  node.append(...children);
  return node;
}

/** Muestra un <dialog> y resuelve con su valor de cierre ('' si se cancela). */
export function openDialog(dialog) {
  const cancel = $('[data-cancel]', dialog);
  const close = () => dialog.close('');
  cancel.addEventListener('click', close);
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      cancel.removeEventListener('click', close);
      resolve(dialog.returnValue);
    }, { once: true });
  });
}

export async function askName({ title, action, value = '' }) {
  const dialog = $('#name-dialog');
  $('h2', dialog).textContent = title;
  $('button[value=ok]', dialog).textContent = action;
  const input = $('input', dialog);
  input.value = value;
  const answer = openDialog(dialog);
  input.select();
  return (await answer) === 'ok' ? input.value.trim() : '';
}

export async function confirmAction({ title, detail, action }) {
  const dialog = $('#confirm-dialog');
  $('h2', dialog).textContent = title;
  $('p', dialog).textContent = detail;
  $('button[value=ok]', dialog).textContent = action;
  return (await openDialog(dialog)) === 'ok';
}

export function toast(message, kind = 'info') {
  const item = document.createElement('p');
  item.className = `toast ${kind}`;
  item.textContent = message;
  const root = $('#toasts');
  root.append(item);
  // Se vuelve a abrir para quedar por encima de un diálogo que se haya abierto después.
  if (root.matches(':popover-open')) root.hidePopover();
  root.showPopover();
  setTimeout(() => item.remove(), kind === 'error' ? 9000 : Math.max(4000, message.length * 90));
}

/** Espera a que se suelte la tecla, o a que la ventana pierda el foco y ya no se pueda saber. */
function released(code) {
  return new Promise((resolve) => {
    const done = (event) => {
      // En Mac, con Cmd apretado no llega el aviso de que se soltó la otra tecla: vale el de Cmd.
      if (event.type === 'keyup' && event.code !== code && event.key !== 'Meta') return;
      window.removeEventListener('keyup', done, true);
      window.removeEventListener('blur', done);
      resolve();
    };
    window.addEventListener('keyup', done, true);
    window.addEventListener('blur', done);
  });
}

/** Deja de esperar teclas en el campo que las esté esperando: hay una sola captura a la vez. */
let stopCapturing = null;

/**
 * Campo para ver, cambiar y quitar un atajo.
 * `save(shortcut)` guarda y lanza un error con el motivo si no se puede usar. `isBusy()` dice si lo
 * tiene tomado otro programa. `name` es de qué es el atajo, para distinguirlo cuando hay varios.
 */
export function mountShortcutField(root, { current, save, isBusy, name }) {
  const shown = document.createElement('span');
  const change = document.createElement('button');
  const clear = document.createElement('button');
  const message = document.createElement('p');
  shown.className = 'shortcut-value';
  message.className = 'hint';
  message.setAttribute('role', 'status');
  change.type = 'button';
  clear.type = 'button';
  clear.textContent = 'Quitar';
  root.classList.add('shortcut-field');
  root.replaceChildren(shown, change, clear, message);

  // La espera en curso, o null. `releasing` es que ya hay una combinación y falta que se suelte.
  let session = null;

  function render(note = '', isError = false) {
    const shortcut = current();
    const capturing = Boolean(session);
    shown.textContent = capturing ? 'Apretá la combinación…' : shortcut ? shortcutLabel(shortcut) : 'Sin atajo';
    change.textContent = capturing ? 'Cancelar' : shortcut ? 'Cambiar' : 'Poner atajo';
    clear.hidden = capturing || !shortcut;
    for (const button of [change, clear]) button.setAttribute('aria-label', `${button.textContent}: ${name}`);
    root.classList.toggle('capturing', capturing);
    const taken = !capturing && !note && isBusy();
    message.classList.toggle('error', isError || taken);
    message.textContent = taken ? 'Lo tiene ocupado otro programa. Elegí otra combinación.' : note;
  }

  /**
   * Los atajos globales se pausan al capturar: si no, el sistema se queda con la tecla y no llega acá.
   * Los avisos salen en orden y sin esperar respuesta entre medio: si no, al cerrar la ventana justo
   * ahí quedarían en pausa.
   */
  async function capture(active) {
    if (Boolean(session) === active) return;
    if (active) stopCapturing?.();
    stopCapturing = active ? cancel : null;
    session = active ? { releasing: false } : null;
    const listen = active ? 'addEventListener' : 'removeEventListener';
    window[listen]('keydown', onKey, true);
    window[listen]('blur', onBlur);
    await window.botonera.captureShortcut(active);
  }

  function cancel() {
    const resumed = capture(false);
    render();
    return resumed;
  }

  /** Si ya hay una combinación, no se pierde: `released` también termina con esto. */
  function onBlur() {
    if (!session.releasing) cancel();
  }

  async function store(shortcut, note) {
    try {
      await save(shortcut);
      render(note);
    } catch (error) {
      render(error.message, true);
    }
  }

  async function onKey(event) {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') return void cancel();
    if (event.repeat || session.releasing) return;
    const result = fromKeyEvent(event, onMac);
    if (result.status === 'incomplete') return;
    if (result.status === 'invalid') return void render(result.reason, true);
    // Con la tecla todavía apretada, el atajo recién registrado se dispararía solo.
    const mine = session;
    mine.releasing = true;
    await released(event.code);
    // Se pudo cancelar sin soltarla.
    if (session !== mine) return;
    await capture(false);
    const needsNumLock = !onMac && /num[0-9a-z]+$/.test(result.accelerator);
    await store(result.accelerator, result.warning ?? (needsNumLock ? 'El teclado numérico anda con Bloq Num activado.' : ''));
  }

  change.addEventListener('click', async () => {
    if (session) return void cancel();
    const paused = capture(true);
    const mine = session;
    await paused;
    if (session !== mine) return;
    // Las que macOS se guarda para sí ni siquiera llegan a la ventana.
    const reserved = onMac ? ' Si la apretás y no pasa nada, la usa macOS: probá otra.' : '';
    render(`Usá ${modifierNames(onMac)} con una tecla. Las teclas F y el teclado numérico pueden ir solos.${reserved}`);
  });
  clear.addEventListener('click', () => store(null, ''));
  render();
  return { close: cancel };
}
