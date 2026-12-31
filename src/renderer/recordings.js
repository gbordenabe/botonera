// Las grabaciones: el botón Grabar, la línea que se ve mientras tanto y la lista de las guardadas.
import { describeLoss, formatSize, listRecordings } from '../shared/library.js';
import { formatClock } from '../shared/trim.js';
import { $, confirmAction, element, onMac, openDialog, toast } from './dialogs.js';
import { toLevel } from './mixer.js';
import { createRecorder } from './recorder.js';
import { NO_SOUNDS } from './space.js';

const CANNOT_RECORD = onMac
  ? 'No pude grabar lo que suena. Hace falta macOS 14.2 o más nuevo, y habilitar a Botonera en Configuración del Sistema → Privacidad y seguridad → Grabación de pantalla y audio del sistema.'
  : 'No pude grabar lo que suena en la computadora. Hace falta Windows 10 de 2020 o más nuevo. Si lo tenés, probá de nuevo.';
const ENDINGS = {
  limit: 'La grabación llegó a los 20 minutos, que es lo que entra en el editor, y se detuvo sola.',
  cut: 'La grabación se cortó sola. Guardé lo que se llegó a grabar.',
};

/** `update` recibe el estado nuevo para dibujarlo, y `cut(id)` abre el editor con esa grabación. */
export function createRecordings({ api, getState, update, cut }) {
  const button = $('#record');
  const line = $('#record-line');
  const time = $('[data-time]', line);
  const meter = $('.meter', line);
  const dialog = $('#recordings-dialog');

  const recorder = createRecorder({
    async onEnd({ blob, duration, reason }) {
      draw();
      if (reason === 'discarded') return;
      // Con la tecla se termina desde otro programa: lo que sigue es recortar.
      if (reason === 'asked') bringForward();
      // Se cortó apenas empezó: no es una grabación, es que el sistema no deja.
      if (blob.size === 0 || (reason === 'cut' && duration < 1)) return void toast(CANNOT_RECORD, 'error');
      const id = await save({ bytes: new Uint8Array(await blob.arrayBuffer()), duration });
      if (!id) return;
      if (ENDINGS[reason]) toast(ENDINGS[reason]);
      cut(id);
    },
  });

  const bringForward = () => api.showWindow().catch(() => {});

  /** Devuelve su id, o null si no se pudo y no quieren insistir. Lo grabado no se puede volver a bajar. */
  async function save(recording) {
    for (;;) {
      try {
        const { id, state } = await api.saveRecording(recording);
        update(state);
        return id;
      } catch (error) {
        const again = await confirmAction({
          title: 'No pude guardar la grabación',
          detail: `${error.message} Si cancelás, la grabación se pierde.`,
          action: 'Reintentar',
        });
        if (!again) return null;
      }
    }
  }

  async function start() {
    button.disabled = true;
    try {
      await recorder.start();
    } catch {
      toast(CANNOT_RECORD, 'error');
      bringForward();
    }
    draw();
  }

  /** Corre en cada cuadro. */
  function draw() {
    const status = recorder.status();
    button.disabled = status !== null;
    line.hidden = status === null;
    if (!status) return;
    const clock = formatClock(status.seconds);
    if (time.textContent !== clock) time.textContent = clock;
    meter.style.setProperty('--level', toLevel(status.peak));
  }

  async function remove(recording) {
    const confirmed = await confirmAction({
      title: `¿Borrar «${recording.title}»?`, detail: describeLoss([recording]), action: 'Borrar grabación',
    });
    if (!confirmed) return;
    try {
      update(await api.deleteOriginals([recording.id]));
      await drawList();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function drawList() {
    const list = listRecordings(getState(), await api.originalSizes());
    if (!list.length) return dialog.close('');
    $('[data-list]', dialog).replaceChildren(...list.map((recording) => {
      const { id, title, bytes, duration, places } = recording;
      const cutButton = element('button', { type: 'button', text: 'Sacar un sonido', onclick: () => dialog.close(id) });
      const removeButton = element('button', { type: 'button', text: 'Borrar', onclick: () => remove(recording) });
      for (const node of [cutButton, removeButton]) node.setAttribute('aria-label', `${node.textContent}: ${title}`);
      return element(
        'li', {},
        element('strong', { text: title }),
        element('span', { className: 'recording-size', text: `${formatClock(duration)} · ${formatSize(bytes)}` }),
        element('p', { className: 'hint', text: places || NO_SOUNDS, title: places }),
        cutButton,
        removeButton,
      );
    }));
    return undefined;
  }

  async function openList() {
    await drawList();
    const id = await openDialog(dialog);
    if (id) cut(id);
  }

  button.addEventListener('click', start);
  $('[data-stop]', line).addEventListener('click', recorder.stop);
  $('[data-discard]', line).addEventListener('click', recorder.discard);
  $('#recordings').addEventListener('click', () => openList().catch((error) => toast(error.message, 'error')));

  return {
    draw,
    /** Lo que hace la tecla. */
    toggle: () => (recorder.status() ? recorder.stop() : start()),
  };
}
