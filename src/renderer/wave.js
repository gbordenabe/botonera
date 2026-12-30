// La onda del editor, su vista general y la vista previa. Las comparten los dos modos.
import { $ } from './dialogs.js';

const PEAKS_PER_SECOND = 200;
const VIEW_SECONDS = 30;
// Para ver entero un tramo más largo que lo anterior, que puede llegar a un minuto.
const WIDE_VIEW_SECONDS = 75;
const PREVIEW_ID = 'tramo';
const TINY = 1e-6;

function computePeaks(buffer) {
  const size = buffer.sampleRate / PEAKS_PER_SECOND;
  const peaks = new Float32Array(Math.ceil(buffer.length / size));
  for (let channel = 0; channel < Math.min(buffer.numberOfChannels, 2); channel += 1) {
    const samples = buffer.getChannelData(channel);
    for (let i = 0; i < samples.length; i += 1) {
      const bucket = Math.floor(i / size);
      const level = Math.abs(samples[i]);
      if (level > peaks[bucket]) peaks[bucket] = level;
    }
  }
  return peaks;
}

function drawPeaks(canvas, peaks, from, seconds, color) {
  const ratio = window.devicePixelRatio;
  const width = Math.round(canvas.clientWidth * ratio);
  const height = Math.round(canvas.clientHeight * ratio);
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  context.fillStyle = color;
  const perPixel = (seconds * PEAKS_PER_SECOND) / width;
  const first = from * PEAKS_PER_SECOND;
  for (let x = 0; x < width; x += 1) {
    let peak = 0;
    const end = Math.max(first + (x + 1) * perPixel, Math.floor(first + x * perPixel) + 1);
    for (let i = Math.floor(first + x * perPixel); i < end && i < peaks.length; i += 1) peak = Math.max(peak, peaks[i]);
    const bar = Math.max(peak * height * 0.94, ratio);
    context.fillRect(x, (height - bar) / 2, 1, bar);
  }
}

/** Llama a `commit` cuando se termina de escribir: al salir del campo o con Enter. */
export function onCommit(input, commit, signal) {
  input.addEventListener('change', commit, { signal });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') commit();
  }, { signal });
}

/** Sigue el puntero desde que se aprieta hasta que se suelta. */
export function drag(event, onMove, onEnd) {
  event.preventDefault();
  const target = event.currentTarget;
  target.setPointerCapture(event.pointerId);
  const stop = new AbortController();
  const finish = () => {
    stop.abort();
    onEnd();
  };
  target.addEventListener('pointermove', onMove, { signal: stop.signal });
  target.addEventListener('pointerup', (released) => {
    // En un gesto rápido, el último movimiento puede llegar recién con el momento de soltar.
    onMove(released);
    finish();
  }, { signal: stop.signal });
  target.addEventListener('pointercancel', finish, { signal: stop.signal });
}

/**
 * `mode` es quien dibuja encima: render() ubica sus marcas, jump(segundos) responde a la vista
 * general, showPreview(tramo) recibe lo que está sonando, o null, y follow() acomoda la vista a lo
 * elegido.
 */
export function createWave({ dialog, engine, buffer, signal }) {
  const box = $('[data-wave]', dialog);
  const overview = $('[data-overview]', dialog);
  const playhead = $('.wave-playhead', box);
  const color = getComputedStyle(document.documentElement).getPropertyValue('--texto');
  const { duration } = buffer;
  const peaks = computePeaks(buffer);
  let mode = null;
  let viewStart = 0;
  let viewLength = Math.min(duration, VIEW_SECONDS);
  let preview = null;

  const percent = (value) => `${value * 100}%`;
  const inView = (seconds) => percent((seconds - viewStart) / viewLength);
  const drawWave = () => drawPeaks($('canvas', box), peaks, viewStart, viewLength, color);

  function mark(node, start, end) {
    node.style.setProperty('--start', start);
    node.style.setProperty('--end', end);
  }

  function showFrom(seconds) {
    viewStart = Math.min(Math.max(seconds, 0), duration - viewLength);
    drawWave();
    mode.render();
  }

  const wave = {
    duration,

    setMode(next) {
      wave.stop();
      mode = next;
      mode.render();
      mode.follow();
    },

    draw() {
      drawWave();
      if (!overview.hidden) drawPeaks($('canvas', overview), peaks, 0, duration, color);
    },

    /** Segundo que hay debajo del puntero. */
    secondsAt(event) {
      const { left, width } = box.getBoundingClientRect();
      return viewStart + ((event.clientX - left) / width) * viewLength;
    },

    /** Marca un tramo sobre la onda, aunque se salga de la vista. */
    markRange: (start, end) => mark(box, inView(start), inView(end)),

    /** Ubica una parte recortada a lo que se ve. Devuelve si su final quedó a la vista. */
    placePart(node, { start, end }) {
      const viewEnd = viewStart + viewLength;
      node.hidden = end <= viewStart + TINY || start >= viewEnd - TINY;
      mark(node, inView(Math.max(start, viewStart)), inView(Math.min(end, viewEnd)));
      return end <= viewEnd + TINY;
    },

    /** Ubica una marca en la vista general, que muestra el audio entero. */
    placeOnOverview: (node, { start, end }) => mark(node, percent(start / duration), percent(end / duration)),
    markOverview: (start, end) => wave.placeOnOverview(overview, { start, end }),
    markView: () => wave.markOverview(viewStart, viewStart + viewLength),

    centerOn: (seconds) => showFrom(seconds - viewLength / 2),

    /** Aleja la onda si un tramo de ese largo no entra, y la vuelve a acercar cuando ya no hace falta. */
    zoomFor(seconds) {
      const needed = Math.min(duration, seconds > VIEW_SECONDS + TINY ? WIDE_VIEW_SECONDS : VIEW_SECONDS);
      if (needed === viewLength) return;
      viewLength = needed;
      showFrom(viewStart);
    },

    /** Mueve la vista solo si el tramo no se ve entero. */
    reveal({ start, end }) {
      wave.zoomFor(end - start);
      if (start < viewStart - TINY || end > viewStart + viewLength + TINY) wave.centerOn((start + end) / 2);
    },

    /** Reproduce un tramo solo por el monitor, o lo corta si ya estaba sonando. */
    togglePreview(range) {
      const same = preview?.start === range.start && preview.end === range.end;
      if (engine.playing().has(PREVIEW_ID) && same) return wave.stop();
      preview = range;
      return engine.play(PREVIEW_ID, buffer, { onlyMonitor: true, offset: range.start, duration: range.end - range.start });
    },

    stop: () => engine.stop(PREVIEW_ID),
  };

  // Antes de arrastrar se confirma lo que se estaba escribiendo. Si el campo conservara el foco,
  // al perderlo después volvería a aplicar su valor y desharía el arrastre.
  for (const node of [box, overview]) {
    node.addEventListener('pointerdown', () => document.activeElement.blur(), { signal, capture: true });
  }
  overview.hidden = duration <= VIEW_SECONDS;
  overview.addEventListener('pointerdown', (event) => {
    const jump = (moved) => {
      const { left, width } = overview.getBoundingClientRect();
      mode.jump(((moved.clientX - left) / width) * duration);
    };
    jump(event);
    drag(event, jump, () => mode.render());
  }, { signal });
  window.addEventListener('resize', wave.draw, { signal });

  function animate() {
    if (signal.aborted) return;
    const voice = engine.playing().get(PREVIEW_ID);
    playhead.hidden = !voice;
    if (voice) box.style.setProperty('--playhead', inView(preview.start + voice.progress * (preview.end - preview.start)));
    mode?.showPreview(voice ? preview : null);
    requestAnimationFrame(animate);
  }
  animate();

  return wave;
}
