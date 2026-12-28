import { MAX_SECONDS } from '../shared/limits.js';
import {
  formatSeconds, initialSelection, moveEnd, moveStart, moveWhole, parseSeconds, placeEnd, placeStart,
} from '../shared/trim.js';
import { $, openDialog } from './dialogs.js';

const PEAKS_PER_SECOND = 200;
const VIEW_SECONDS = 30;
const PREVIEW_ID = 'tramo';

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

/** Abre el editor y devuelve { name, start, end }, o null si se cancela. */
export async function chooseRange(engine, buffer, name) {
  const dialog = $('#trim-dialog');
  const wave = $('[data-wave]', dialog);
  const overview = $('[data-overview]', dialog);
  const fields = { start: $('[name=start]', dialog), end: $('[name=end]', dialog) };
  const handles = { start: $('[data-drag=start]', wave), end: $('[data-drag=end]', wave) };
  const previewButton = $('[data-preview]', dialog);
  const playhead = $('.wave-playhead', wave);
  const color = getComputedStyle(document.documentElement).getPropertyValue('--texto');

  const { duration } = buffer;
  const viewLength = Math.min(duration, VIEW_SECONDS);
  const peaks = computePeaks(buffer);
  const listeners = new AbortController();
  const on = (target, type, handler) => target.addEventListener(type, handler, { signal: listeners.signal });
  let selection = initialSelection(duration);
  let viewStart = 0;
  let frame = 0;

  $('[data-intro]', dialog).textContent = `«${name}» dura ${formatSeconds(duration)} ${duration < 60 ? 's' : 'min'}. Quedate con ${MAX_SECONDS} segundos o menos.`;
  $('[name=name]', dialog).value = name;
  overview.hidden = duration <= VIEW_SECONDS;

  const percent = (value) => `${value * 100}%`;
  const inView = (seconds) => percent((seconds - viewStart) / viewLength);

  function render() {
    wave.style.setProperty('--start', inView(selection.start));
    wave.style.setProperty('--end', inView(selection.end));
    overview.style.setProperty('--start', percent(selection.start / duration));
    overview.style.setProperty('--end', percent(selection.end / duration));
    for (const edge of ['start', 'end']) {
      if (document.activeElement !== fields[edge]) fields[edge].value = formatSeconds(selection[edge]);
      handles[edge].setAttribute('aria-valuemin', '0');
      handles[edge].setAttribute('aria-valuemax', duration.toFixed(2));
      handles[edge].setAttribute('aria-valuenow', selection[edge].toFixed(2));
      handles[edge].setAttribute('aria-valuetext', `${formatSeconds(selection[edge])} segundos`);
    }
    $('[data-length]', dialog).textContent = `Dura ${formatSeconds(selection.end - selection.start)} s`;
  }

  function drawWave() {
    drawPeaks($('canvas', wave), peaks, viewStart, viewLength, color);
  }

  function select(next) {
    selection = next;
    engine.stop(PREVIEW_ID);
    render();
  }

  /** Centra la vista en el tramo si quedó afuera o pegado a un borde. */
  function follow() {
    const visible = selection.start >= viewStart && selection.end <= viewStart + viewLength;
    if (visible) return;
    const middle = (selection.start + selection.end) / 2;
    viewStart = Math.min(Math.max(middle - viewLength / 2, 0), duration - viewLength);
    drawWave();
    render();
  }

  function drag(event, onMove) {
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const stop = new AbortController();
    target.addEventListener('pointermove', onMove, { signal: stop.signal });
    const finish = () => {
      stop.abort();
      follow();
    };
    target.addEventListener('pointerup', (released) => {
      // En un gesto rápido, el último movimiento puede llegar recién con el momento de soltar.
      onMove(released);
      finish();
    }, { signal: stop.signal });
    target.addEventListener('pointercancel', finish, { signal: stop.signal });
  }

  const secondsAt = (event) => {
    const box = wave.getBoundingClientRect();
    return viewStart + ((event.clientX - box.left) / box.width) * viewLength;
  };

  const movers = { start: moveStart, end: moveEnd };
  const placers = { start: placeStart, end: placeEnd };
  for (const edge of ['start', 'end']) {
    const move = (seconds) => select(movers[edge](selection, seconds, duration));
    on(handles[edge], 'pointerdown', (event) => {
      handles[edge].focus();
      drag(event, (moved) => move(secondsAt(moved)));
    });
    on(handles[edge], 'keydown', (event) => {
      const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      move(selection[edge] + step * (event.shiftKey ? 1 : 0.05));
      follow();
    });
    const commit = () => {
      const seconds = parseSeconds(fields[edge].value);
      if (seconds !== null) select(placers[edge](selection, seconds, duration));
      fields[edge].value = formatSeconds(selection[edge]);
      follow();
    };
    on(fields[edge], 'change', commit);
    on(fields[edge], 'keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      commit();
    });
  }
  on($('[data-drag=whole]', wave), 'pointerdown', (event) => {
    const origin = selection;
    const from = secondsAt(event);
    drag(event, (moved) => select(moveWhole(origin, secondsAt(moved) - from, duration)));
  });
  on(overview, 'pointerdown', (event) => {
    const jump = (moved) => {
      const box = overview.getBoundingClientRect();
      const middle = ((moved.clientX - box.left) / box.width) * duration;
      select(moveWhole(selection, middle - (selection.start + selection.end) / 2, duration));
    };
    jump(event);
    drag(event, jump);
  });
  on(previewButton, 'click', () => {
    if (engine.playing().has(PREVIEW_ID)) return engine.stop(PREVIEW_ID);
    const { start, end } = selection;
    return engine.play(PREVIEW_ID, buffer, { onlyMonitor: true, offset: start, duration: end - start });
  });
  on(window, 'resize', () => {
    drawWave();
    drawPeaks($('canvas', overview), peaks, 0, duration, color);
  });

  function animate() {
    const voice = engine.playing().get(PREVIEW_ID);
    playhead.hidden = !voice;
    previewButton.textContent = voice ? 'Cortar' : 'Escuchar tramo solo yo';
    if (voice) wave.style.setProperty('--playhead', inView(selection.start + voice.progress * (selection.end - selection.start)));
    frame = requestAnimationFrame(animate);
  }

  const answer = openDialog(dialog);
  drawWave();
  if (!overview.hidden) drawPeaks($('canvas', overview), peaks, 0, duration, color);
  render();
  animate();

  const result = await answer;
  cancelAnimationFrame(frame);
  listeners.abort();
  engine.stop(PREVIEW_ID);
  return result === 'ok' ? { name: $('[name=name]', dialog).value.trim() || name, ...selection } : null;
}
