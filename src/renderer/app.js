import { acceleratorLabel } from '../shared/accelerator.js';
import * as library from '../shared/library.js';
import { COLORS } from '../shared/limits.js';
import { AudioEngine } from './audio-engine.js';
import { DeviceManager } from './devices.js';
import { $, askName, confirmAction, mountShortcutField, openDialog, toast } from './dialogs.js';
import { chooseRanges } from './editor.js';
import { prepareSounds } from './importer.js';
import { createMixer, shortLabel, showPercent, toVolumes } from './mixer.js';

const api = window.botonera;
const { notice, cable: cableInfo, ...initial } = await api.getState();
let state = initial;
let status = null;
let recoveryNotice = notice;

const engine = new AudioEngine();
const buffers = new Map();
const broken = new Set();

const activeBoard = () => library.activeBoard(state);
const findSound = (id) => library.findSound(state, id);
const fail = (error) => toast(error.message, 'error');

function element(tag, { className = '', text = '', ...props } = {}, ...children) {
  const node = Object.assign(document.createElement(tag), { className, ...props });
  if (text) node.textContent = text;
  node.append(...children);
  return node;
}

/** Aplica el estado que devuelve el proceso principal y redibuja sin perder el foco. */
function update(next) {
  // Los ajustes los manda esta ventana: la respuesta puede traer valores de antes del último cambio.
  const { stopShortcut } = next.settings;
  state = { ...next, settings: { ...state.settings, stopShortcut } };
  const focused = document.activeElement?.dataset.key;
  render();
  if (focused) $(`[data-key="${focused}"]`)?.focus();
}

async function run(action) {
  try {
    update(await action());
    return true;
  } catch (error) {
    fail(error);
    return false;
  }
}

// ---------- Ajustes y dispositivos ----------

async function changeSettings(patch) {
  state = { ...state, settings: { ...state.settings, ...patch } };
  engine.setVolumes(toVolumes(state.settings));
  if ('cable' in patch) engine.closeAir();
  mixer.render();
  renderStatus();
  const touchesDevices = ['mic', 'cable', 'monitor', 'noiseSuppression'].some((key) => key in patch);
  if (touchesDevices) devices.refresh();
  await api.updateSettings(patch).catch(fail);
}

async function rescan() {
  await devices.refresh();
  if (!status.cables.length) toast(`No encontré ${cableInfo.name}. Si lo acabás de instalar, reiniciá la computadora.`);
}

const mixer = createMixer({ engine, getSettings: () => state.settings, change: changeSettings, rescan });
const devices = new DeviceManager({
  engine,
  getSettings: () => state.settings,
  onStatus(next) {
    status = next;
    mixer.setStatus(next);
    renderStatus();
  },
});

function statusText() {
  if (!status) return 'Buscando dispositivos de audio…';
  if (!status.airReady) {
    if (status.cableOff) return 'La salida al cable está apagada. Nadie te escucha.';
    if (status.cable) return `Nadie te escucha: el audio no llega por ${shortLabel(status.cable.label)}.`;
    if (status.cables.length) return 'Nadie te escucha: se desconectó el cable que elegiste.';
    return `Nadie te escucha todavía: falta el cable virtual ${cableInfo.name}.`;
  }
  const output = shortLabel(status.cable.label);
  if (!engine.airOpen) return `Comprobando que el audio llegue por ${output}…`;
  if (!status.micReady) return `Solo los sonidos salen por ${output}. No hay micrófono.`;
  if (state.settings.micMuted) return `Solo los sonidos salen por ${output}. Tu voz está silenciada.`;
  return `Tu voz y los sonidos salen por ${output}.`;
}

function currentNotices() {
  const list = [];
  if (recoveryNotice) {
    const text = recoveryNotice === 'backup'
      ? 'El archivo de datos estaba dañado y recuperé la última copia. Puede faltar tu último cambio.'
      : 'No pude leer tus datos y arranqué con un tablero vacío. El archivo dañado quedó en la carpeta de datos.';
    const dismiss = () => {
      recoveryNotice = null;
      renderStatus();
    };
    list.push({ text, actions: [['Entendido', dismiss]] });
  }
  if (!status) return list;
  const { settings } = state;
  if (!status.cables.length) {
    list.push({
      text: `Para que te escuchen en Discord hace falta un cable virtual, y no encontré ${cableInfo.name}. Es gratis; después de instalarlo, reiniciá la computadora.`,
      actions: [[`Descargar ${cableInfo.name}`, () => api.openCableDownload().catch(fail)], ['Volver a buscar', rescan]],
    });
  } else if (!status.airReady && !status.cableOff) {
    let text;
    if (!status.cable) {
      text = `Se desconectó ${shortLabel(settings.cable.label)}. Lo vuelvo a usar cuando aparezca, o elegí otro cable.`;
    } else if (!status.cable.otherEnd) {
      text = `No encuentro la otra punta del cable, ${cableInfo.output}. Habilitala en los dispositivos de grabación del sistema: Discord también la necesita.`;
    } else {
      text = `El audio no llega por ${shortLabel(status.cable.label)}, así que no mando nada. Puede que otro programa lo tenga tomado, o que esté silenciado en el sistema. Reintento cada unos segundos.`;
    }
    list.push({ text, actions: [['Volver a buscar', rescan]] });
  }
  if (status.defaultOutputIsCable) {
    const consequence = settings.monitor ? '' : ' Dejé el monitor mudo para que tus amigos no escuchen los sonidos dos veces.';
    list.push({
      text: `La salida por defecto del sistema quedó en el cable: tus amigos van a escuchar todo lo que suene en la computadora. Cambiala a tus auriculares en la configuración de sonido.${consequence}`,
      actions: [],
    });
  }
  if (!status.micReady) {
    let text = 'No encontré ningún micrófono. Enchufá uno y lo uso apenas aparezca.';
    if (status.micDenied) text = 'El sistema no me deja usar el micrófono. Habilitalo en la configuración de privacidad.';
    else if (status.mic) text = `No pude abrir ${shortLabel(status.mic.label)}. Puede que lo esté usando otro programa.`;
    else if (settings.mic) text = `Se desconectó tu micrófono, ${shortLabel(settings.mic.label)}. Lo vuelvo a usar cuando aparezca.`;
    list.push({ text, actions: [] });
  }
  if (settings.noiseSuppression && engine.filterProblem) {
    list.push({
      text: engine.filterProblem === 'failed'
        ? 'No pude usar el filtro de ruido, así que tu voz sale sin filtrar. Apagalo y volvé a prenderlo para reintentar.'
        : 'La computadora no llega a usar el filtro de ruido y tu voz puede salir entrecortada. Si pasa, apagalo.',
      actions: [],
    });
  }
  if (!status.monitorReady && !(status.defaultOutputIsCable && !settings.monitor)) {
    const text = settings.monitor && !status.monitor
      ? `Se desconectó ${shortLabel(settings.monitor.label)}. No vas a escuchar los sonidos hasta que vuelva o elijas otra salida.`
      : 'No pude abrir la salida del monitor. No vas a escuchar los sonidos.';
    list.push({ text, actions: [] });
  }
  return list;
}

function renderStatus() {
  $('#sign').classList.toggle('lit', Boolean(status?.airReady && engine.airOpen));
  const text = statusText();
  if ($('#status').textContent !== text) $('#status').textContent = text;

  const list = currentNotices();
  const shown = JSON.stringify(list.map((item) => item.text));
  const root = $('#notices');
  if (root.dataset.shown === shown) return;
  root.dataset.shown = shown;
  root.replaceChildren(...list.map(({ text: message, actions }) => element(
    'div', { className: 'notice' },
    element('p', { text: message }),
    ...actions.map(([label, onclick]) => element('button', { type: 'button', text: label, onclick })),
  )));
}

// ---------- Sonidos ----------

function loadBuffer(id) {
  if (!buffers.has(id)) {
    const loading = api.readSound(id).then((bytes) => engine.decode(bytes.slice().buffer));
    buffers.set(id, loading);
    loading.catch(() => {
      buffers.delete(id);
      broken.add(id);
      renderPads();
    });
  }
  return buffers.get(id);
}

/** Tiene decodificados los sonidos a la vista y los que tienen atajo, para que suenen al instante. */
function preload() {
  const reachable = [...library.soundsInView(state), ...library.liveSounds(state).filter((sound) => sound.shortcut)];
  const wanted = new Set(reachable.map((sound) => sound.id));
  for (const id of buffers.keys()) if (!wanted.has(id)) buffers.delete(id);
  for (const id of wanted) if (!broken.has(id)) loadBuffer(id).catch(() => {});
}

let cuts = 0;

function stopAll() {
  cuts += 1;
  engine.stopAll();
}

async function playSound(id, onlyMonitor = false) {
  const sound = findSound(id);
  if (!sound) return;
  const cutsBefore = cuts;
  try {
    const buffer = await loadBuffer(id);
    // Mientras cargaba se pudo cortar todo o borrar el sonido.
    if (cuts === cutsBefore && findSound(id)) engine.play(id, buffer, { volume: findSound(id).volume, onlyMonitor });
  } catch {
    toast(`No encuentro el audio de «${sound.name}». Borralo y volvé a agregarlo.`, 'error');
  }
}

let importing = Promise.resolve();

function addFiles(files) {
  const boardId = state.activeBoardId;
  // En fila: si hay varios archivos largos, el editor se abre de a uno.
  importing = importing.then(async () => {
    const button = $('#add-sounds');
    button.disabled = true;
    button.textContent = 'Cargando…';
    for (const file of files) {
      let total = 1;
      let saved = 0;
      try {
        const sounds = prepareSounds(file, {
          decode: (bytes) => engine.decode(bytes),
          async chooseRanges(buffer, name) {
            const ranges = await chooseRanges(engine, buffer, name);
            total = ranges.length;
            return ranges;
          },
        });
        for await (const sound of sounds) {
          update(await api.addSound(boardId, sound));
          saved += 1;
        }
      } catch (error) {
        const progress = saved ? `guardé ${saved} de ${total} sonidos y no pude seguir. ` : '';
        toast(`«${file.name}»: ${progress}${error.message}`, 'error');
      }
    }
    button.disabled = false;
    button.textContent = 'Agregar sonidos';
  });
  return importing;
}

async function editSound(id) {
  const dialog = $('#sound-dialog');
  const sound = findSound(id);
  const name = $('[name=name]', dialog);
  const volume = $('[name=volume]', dialog);
  const save = (patch) => run(() => api.updateSounds([id], patch));

  name.value = sound.name;
  name.onchange = async () => {
    if (!name.value.trim() || !(await save({ name: name.value }))) name.value = findSound(id).name;
  };
  volume.value = sound.volume;
  showPercent(volume);
  volume.oninput = () => {
    showPercent(volume);
    engine.setVoiceVolume(id, Number(volume.value));
  };
  volume.onchange = () => save({ volume: Number(volume.value) });
  $('.swatches', dialog).replaceChildren(
    element('legend', { text: 'Color' }),
    ...COLORS.map((color) => {
      const input = element('input', { type: 'radio', name: 'color', value: color, checked: color === sound.color });
      input.setAttribute('aria-label', color);
      input.dataset.color = color;
      input.onchange = () => save({ color });
      return input;
    }),
  );
  const field = mountShortcutField($('[data-shortcut]', dialog), {
    current: () => findSound(id)?.shortcut,
    save: async (shortcut) => update(await api.setShortcut(id, shortcut)),
  });
  $('[data-delete]', dialog).onclick = async () => {
    const confirmed = await confirmAction({
      title: `¿Borrar «${findSound(id).name}»?`,
      detail: 'Se borra de la botonera. Tu archivo original no se toca.',
      action: 'Borrar sonido',
    });
    if (!confirmed) return;
    engine.stop(id);
    dialog.close('');
    await run(() => api.deleteSounds([id]));
  };

  await openDialog(dialog);
  await field.close();
  $(`[data-key="edit-${id}"]`)?.focus();
}

// ---------- Dibujo ----------

function renderBoards() {
  $('#board-list').replaceChildren(...state.boards.map((board) => {
    const button = element('button', { type: 'button', text: board.name, onclick: () => openBoard(board.id) });
    button.dataset.key = `board-${board.id}`;
    if (board.id === state.activeBoardId) button.setAttribute('aria-current', 'true');
    return element('li', {}, button);
  }));
  $('#board-name').textContent = activeBoard().name;
  $('#delete-board').disabled = state.boards.length === 1;
}

function renderPad(sound) {
  const key = element(
    'button', { type: 'button', className: 'pad-key', onclick: () => playSound(sound.id) },
    element('span', { className: 'pad-name', text: sound.name }),
  );
  key.dataset.key = `play-${sound.id}`;
  if (broken.has(sound.id)) key.append(element('span', { className: 'pad-problem', text: 'Falta el audio' }));
  if (sound.shortcut) {
    const busy = state.busyShortcuts.includes(sound.shortcut);
    const label = acceleratorLabel(sound.shortcut);
    key.append(element('span', {
      className: busy ? 'pad-shortcut busy' : 'pad-shortcut',
      text: busy ? `${label} (ocupado)` : label,
      title: busy ? 'Otro programa está usando este atajo. Cambialo en Editar.' : '',
    }));
  }
  const listen = element('button', { type: 'button', text: 'Escuchar solo yo', onclick: () => playSound(sound.id, true) });
  const edit = element('button', { type: 'button', text: 'Editar', onclick: () => editSound(sound.id) });
  listen.dataset.key = `listen-${sound.id}`;
  edit.dataset.key = `edit-${sound.id}`;
  edit.setAttribute('aria-label', `Editar ${sound.name}`);
  listen.setAttribute('aria-label', `Escuchar solo yo ${sound.name}`);
  const pad = element('article', { className: 'pad' }, key, element('div', { className: 'pad-actions' }, listen, edit));
  pad.dataset.color = sound.color;
  pad.dataset.id = sound.id;
  return pad;
}

function renderPads() {
  const { sounds } = activeBoard();
  $('#pads').replaceChildren(...sounds.map(renderPad));
  $('#empty').hidden = sounds.length > 0;
  drawVoices();
}

function drawVoices() {
  const playing = engine.playing();
  for (const pad of document.querySelectorAll('.pad')) {
    const voice = playing.get(pad.dataset.id);
    pad.classList.toggle('playing', Boolean(voice));
    pad.classList.toggle('private', Boolean(voice?.onlyMonitor));
    pad.style.setProperty('--progress', voice ? voice.progress.toFixed(3) : 0);
  }
}

function renderStopShortcut() {
  const { stopShortcut } = state.settings;
  const busy = state.busyShortcuts.includes(stopShortcut);
  const label = stopShortcut ? acceleratorLabel(stopShortcut) : 'Poner atajo';
  $('#stop-shortcut').textContent = busy ? `${label} (ocupado)` : label;
  $('#stop-shortcut').title = busy ? 'Otro programa está usando este atajo. Cambialo.' : 'Cambiar el atajo para cortar todo';
}

function render() {
  renderBoards();
  renderPads();
  renderStopShortcut();
  preload();
}

function openBoard(id) {
  if (id !== state.activeBoardId) run(() => api.activateBoard(id));
}

// ---------- Eventos ----------

$('#stop-all').addEventListener('click', stopAll);
$('#stop-shortcut').addEventListener('click', async () => {
  const dialog = $('#shortcut-dialog');
  const field = mountShortcutField($('[data-shortcut]', dialog), {
    current: () => state.settings.stopShortcut,
    save: async (shortcut) => update(await api.setShortcut('stop', shortcut)),
  });
  await openDialog(dialog);
  await field.close();
});
api.onShortcut((target) => (target === 'stop' ? stopAll() : playSound(target)));

$('#new-board').addEventListener('click', async () => {
  const name = await askName({ title: 'Nuevo tablero', action: 'Crear tablero' });
  if (name) run(() => api.createBoard(name));
});
$('#rename-board').addEventListener('click', async () => {
  const { id, name: value } = activeBoard();
  const name = await askName({ title: 'Renombrar tablero', action: 'Renombrar', value });
  if (name) run(() => api.renameBoard(id, name));
});
$('#delete-board').addEventListener('click', async () => {
  const { id, name, sounds } = activeBoard();
  const count = sounds.length === 1 ? 'su sonido' : `sus ${sounds.length} sonidos`;
  const confirmed = await confirmAction({
    title: `¿Borrar «${name}»?`,
    detail: sounds.length ? `Se borra el tablero con ${count}. Tus archivos originales no se tocan.` : 'El tablero está vacío.',
    action: 'Borrar tablero',
  });
  if (!confirmed) return;
  stopAll();
  run(() => api.deleteBoard(id));
});

const fileInput = $('#file-input');
$('#add-sounds').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  addFiles([...fileInput.files]);
  fileInput.value = '';
});

const carriesFiles = (event) => event.dataTransfer?.types.includes('Files');
const modalOpen = () => Boolean($('dialog[open]'));
window.addEventListener('dragover', (event) => {
  event.preventDefault();
  const allowed = carriesFiles(event) && !modalOpen();
  event.dataTransfer.dropEffect = allowed ? 'copy' : 'none';
  $('#board').classList.toggle('dropping', allowed);
});
window.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) $('#board').classList.remove('dropping');
});
window.addEventListener('drop', (event) => {
  event.preventDefault();
  $('#board').classList.remove('dropping');
  if (carriesFiles(event) && !modalOpen()) addFiles([...event.dataTransfer.files]);
});

engine.addEventListener('voices', drawVoices);
engine.addEventListener('air', renderStatus);
engine.addEventListener('filter', renderStatus);

function animate() {
  mixer.drawMeters();
  drawVoices();
  requestAnimationFrame(animate);
}

engine.setVolumes(toVolumes(state.settings));
render();
mixer.render();
renderStatus();
animate();
await devices.refresh();
document.documentElement.dataset.ready = 'true';
