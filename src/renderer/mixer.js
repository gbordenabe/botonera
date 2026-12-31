import { CABLE_OFF, NO_CABLE } from './devices.js';
import { $ } from './dialogs.js';

const METERS = { mic: '#mic-meter', sounds: '#sounds-meter', monitor: '#monitor-meter', air: '#air-meter' };
const FLOOR_DB = -60;

/** Cuánto llena un medidor ese pico, de 0 a 1. */
export const toLevel = (peak) => Math.min(Math.max(1 - (20 * Math.log10(peak || 1e-9)) / FLOOR_DB, 0), 1).toFixed(3);

const withoutUsbId = (label) => label.replace(/ \([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '');
export const shortLabel = (label) => withoutUsbId(label).replace(/ \(.*\)$/, '');

export function showPercent(input) {
  $('output', input.parentElement).textContent = `${Math.round(input.value * 100)} %`;
}

function fillSelect(select, options, value) {
  // No se toca mientras está desplegado: cambiarle las opciones lo cierra.
  const next = JSON.stringify([options, value]);
  if (select.dataset.shown === next) return;
  select.dataset.shown = next;
  select.replaceChildren(...options.map(([id, label]) => new Option(label, id, false, id === value)));
}

/** Conecta la consola: volúmenes, dispositivos y medidores. `change(patch)` guarda y aplica. */
export function createMixer({ engine, getSettings, change, rescan }) {
  let status = null;

  const faders = { micVolume: '#mic-volume', soundsVolume: '#sounds-volume', monitorVolume: '#monitor-volume' };
  for (const [key, selector] of Object.entries(faders)) {
    const input = $(selector);
    input.addEventListener('input', () => {
      showPercent(input);
      engine.setVolumes(toVolumes({ ...getSettings(), [key]: Number(input.value) }));
    });
    input.addEventListener('change', () => change({ [key]: Number(input.value) }));
  }
  $('#mic-mute').addEventListener('click', () => change({ micMuted: !getSettings().micMuted }));
  $('#noise').addEventListener('change', (event) => change({ noiseSuppression: event.target.checked }));
  $('#rescan').addEventListener('click', rescan);

  const pickers = { mic: ['#mic-select', 'mics'], cable: ['#cable-select', 'cables'], monitor: ['#monitor-select', 'monitors'] };
  for (const [key, [selector, listName]] of Object.entries(pickers)) {
    $(selector).addEventListener('change', ({ target }) => {
      if (target.value === '') return change({ [key]: null });
      if (target.value === NO_CABLE) return change({ [key]: CABLE_OFF });
      const device = status[listName].find((item) => item.deviceId === target.value);
      return change({ [key]: device ? { id: device.deviceId, label: device.label } : getSettings()[key] });
    });
  }

  /** Opciones de un selector. Si lo elegido no está enchufado, se muestra igual. */
  function options(automatic, list, saved, current) {
    const items = [['', automatic], ...list.map((device) => [device.deviceId, withoutUsbId(device.label)])];
    if (!saved) return [items, ''];
    // Recién apagada o encendida, `current` todavía es el de antes.
    if (saved.id === NO_CABLE) return [items, NO_CABLE];
    const device = current ?? list.find((item) => item.deviceId === saved.id);
    if (device) return [items, device.deviceId];
    items.push([saved.id, `${withoutUsbId(saved.label)} (desconectado)`]);
    return [items, saved.id];
  }

  function render() {
    const settings = getSettings();
    for (const [key, selector] of Object.entries(faders)) {
      const input = $(selector);
      // Si se está arrastrando, manda la mano: el valor se guarda al soltar.
      if (!input.matches(':active')) input.value = settings[key];
      showPercent(input);
    }
    const mute = $('#mic-mute');
    mute.setAttribute('aria-pressed', settings.micMuted);
    mute.textContent = settings.micMuted ? 'Activar mi voz' : 'Silenciar mi voz';
    $('#noise').checked = settings.noiseSuppression;
    if (!status) return;

    const { mics, cables, monitors, mic, cable, monitor } = status;
    const automaticMic = mic && !settings.mic ? `Automático: ${withoutUsbId(mic.label)}` : 'Automático';
    fillSelect($('#mic-select'), ...options(automaticMic, mics, settings.mic, mic));
    fillSelect($('#monitor-select'), ...options('La salida por defecto del sistema', monitors, settings.monitor, monitor));
    const [cableOptions, cableValue] = options(
      cables.length ? `Automático: ${withoutUsbId((settings.cable ? cables[0] : cable ?? cables[0]).label)}` : 'No hay ningún cable instalado',
      cables, settings.cable, cable,
    );
    cableOptions.push([NO_CABLE, 'Apagada: no mandar nada']);
    fillSelect($('#cable-select'), cableOptions, cableValue);
  }

  function drawMeters() {
    const levels = engine.levels();
    for (const [key, selector] of Object.entries(METERS)) $(selector).style.setProperty('--level', toLevel(levels[key]));
  }

  return {
    render,
    drawMeters,
    setStatus(next) {
      status = next;
      render();
    },
  };
}

export const toVolumes = (settings) => ({
  mic: settings.micVolume,
  sounds: settings.soundsVolume,
  monitor: settings.monitorVolume,
  muted: settings.micMuted,
});
