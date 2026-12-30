// La ventana «Agregar desde un link». El audio lo trae el proceso principal: esta ventana no tiene internet.
import { MAX_IMPORT_SECONDS } from '../shared/limits.js';
import { formatClock, parseMoment } from '../shared/trim.js';
import { $, openDialog, toast } from './dialogs.js';

const STEPS = { program: 'Preparando el descargador…', data: 'Buscando el video…', audio: 'Bajando el audio…' };

export function createLinks({ api }) {
  const dialog = $('#link-dialog');
  const linkField = $('[name=link]', dialog);
  const momentField = $('[name=moment]', dialog);
  const long = $('[data-long]', dialog);
  const progress = $('[data-progress]', dialog);
  const bar = $('progress', dialog);
  const error = $('[data-error]', dialog);
  const button = $('button[value=ok]', dialog);

  function showProgress({ step, percent }) {
    progress.textContent = percent === null ? STEPS[step] : `${STEPS[step]} ${percent} %`;
    if (percent === null) bar.removeAttribute('value');
    else bar.value = percent;
  }
  api.onLinkProgress(showProgress);

  function setWorking(working) {
    for (const node of [linkField, momentField, button]) node.disabled = working;
    progress.hidden = !working;
    bar.hidden = !working;
    if (working) {
      error.textContent = '';
      showProgress({ step: 'data', percent: null });
    }
  }

  /**
   * Pide un link y trae su audio: { title, link, original, bytes, ext, convert, offset, at, video }, o
   * null si se cancela. Si el video no entra en el editor y el link no dice el momento, pregunta desde
   * cuál. `at` es ese momento dentro de lo que trajo, que empieza en el segundo `offset` del video.
   *
   * El audio queda guardado en `original`: al terminar hay que avisar con `api.releaseOriginal`. `video`
   * viene solo si quedó una parte afuera, y pasárselo a `ask` ofrece otro pedazo sin volver a bajarlo.
   */
  async function ask({ link, video: known = null }) {
    // El video largo del que falta elegir el momento.
    let video = null;
    let audio = null;
    let closed = false;

    function showLong(found) {
      video = found;
      long.hidden = !found;
      if (!found) return;
      $('[data-video]', dialog).textContent = `«${found.title}» dura ${formatClock(found.duration)}. Entran 20 minutos por vez.`;
      momentField.value = '0:00';
    }

    /** Trae el audio desde `moment`, que es null si hay que ofrecerlo desde el principio. */
    async function bring(found, moment) {
      const { title, original: saved } = found;
      const from = moment ?? 0;
      const part = saved ? { original: saved, ...await api.readOriginal(saved, from) } : await api.downloadLink(found.id, from);
      const rest = found.duration > MAX_IMPORT_SECONDS ? { ...found, original: part.original } : null;
      audio = { title, link: linkField.value, video: rest, ...part, at: moment === null ? null : Math.max(moment - part.offset, 0) };
      if (!closed) dialog.close('ok');
      else api.releaseOriginal(part.original).catch(() => {});
    }

    async function search() {
      const found = await api.inspectLink(linkField.value);
      if (found.original && !closed) toast('Ya tenía el audio de ese link: no lo bajé de nuevo.');
      const fits = !(found.duration > MAX_IMPORT_SECONDS);
      if (fits || (found.start !== null && found.start < found.duration)) await bring(found, found.start);
      else showLong(found);
    }

    async function submit(event) {
      event.preventDefault();
      const from = video && parseMoment(momentField.value);
      if (video && (from === null || from >= video.duration)) {
        error.textContent = from === null
          ? 'Escribí el momento como en YouTube: 12:34 o 1:02:30.'
          : `El video dura ${formatClock(video.duration)}. Elegí un momento anterior.`;
        return;
      }
      setWorking(true);
      try {
        await (video ? bring(video, from) : search());
      } catch (problem) {
        if (closed) return;
        showLong(null);
        error.textContent = problem.message;
      }
      if (closed) return;
      setWorking(false);
      if (video) momentField.select();
    }

    linkField.value = link;
    error.textContent = '';
    showLong(known);
    setWorking(false);
    const listeners = new AbortController();
    const { signal } = listeners;
    $('form', dialog).addEventListener('submit', submit, { signal });
    linkField.addEventListener('input', () => showLong(null), { signal });

    const answer = openDialog(dialog);
    const first = known ? momentField : linkField;
    first.focus();
    first.select();
    const result = await answer;
    closed = true;
    listeners.abort();
    if (result === 'ok') return audio;
    api.cancelLink().catch(() => {});
    return null;
  }

  let last = Promise.resolve();
  return {
    /** De a una: comparten la ventana, así que otra que llegue en el medio espera a que se cierre. */
    ask(request) {
      const answer = last.then(() => ask(request));
      last = answer.catch(() => {});
      return answer;
    },
  };
}
