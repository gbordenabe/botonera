import * as library from '../shared/library.js';
import { COLORS, COMMANDS, MAX_PRELOAD_SECONDS } from '../shared/limits.js';
import { toLink } from '../shared/link.js';
import { createQueue } from '../shared/queue.js';
import { partsAfter } from '../shared/series.js';
import { shadeOf } from '../shared/split.js';
import { heardSelection } from '../shared/trim.js';
import { AudioEngine } from './audio-engine.js';
import { CABLE_OFF, DeviceManager, isCableOff } from './devices.js';
import {
  $, askName, confirmAction, element, mountShortcutField, onMac, openDialog, shortcutLabel, toast,
} from './dialogs.js';
import { chooseRanges } from './editor.js';
import { createGuide } from './guide.js';
import { prepareSounds, splitName } from './importer.js';
import { createLinks } from './links.js';
import { setUpMenu } from './menu.js';
import { createMixer, shortLabel, showPercent, toVolumes } from './mixer.js';
import { createPacks, isPack } from './packs.js';
import { createPads } from './pads.js';
import { createQueueLine } from './queue-line.js';
import { createRecordings } from './recordings.js';
import { createSettings } from './settings.js';
import { createSpace } from './space.js';
import { createStartup } from './startup.js';
import { createUpdates } from './updates.js';

const api = window.botonera;
const { notice, cable: cableInfo, version, ...initial } = await api.getState();
let state = initial;
let status = null;
let recoveryNotice = notice;

const engine = new AudioEngine();
const buffers = new Map();
const broken = new Set();

const activeBoard = () => library.activeBoard(state);
const findSound = (id) => library.findSound(state, id);
const fail = (error) => toast(error.message, 'error');

/** Aplica el estado que devuelve el proceso principal y redibuja sin perder el foco. */
function update(next) {
  // Los ajustes los manda esta ventana: la respuesta puede traer valores de antes del último cambio.
  const { stopShortcut, recordShortcut } = next.settings;
  state = { ...next, settings: { ...state.settings, stopShortcut, recordShortcut } };
  const focused = document.activeElement?.dataset.key;
  render();
  if (focused) $(`[data-key="${focused}"]`)?.focus({ preventScroll: true });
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

async function changeSettings(changes) {
  const turnsOff = changes.cable === CABLE_OFF && !isCableOff(state.settings);
  const patch = turnsOff ? { ...changes, lastCable: state.settings.cable } : changes;
  state = { ...state, settings: { ...state.settings, ...patch } };
  engine.setVolumes(toVolumes(state.settings));
  if ('cable' in patch) engine.closeAir();
  if ('padSize' in patch) pads.render();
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

const updates = createUpdates({ api, initial: version, redraw: renderStatus });

function switchPower(on) {
  const off = isCableOff(state.settings);
  if (!on && !off) changeSettings({ cable: CABLE_OFF });
  if (on && off) changeSettings({ cable: state.settings.lastCable });
  if (on && !off && !engine.airOpen) rescan();
}

function statusText() {
  if (isCableOff(state.settings)) return 'La salida al cable está apagada. Nadie te escucha.';
  // El cable puede estar listo antes que el micrófono, que a veces tarda.
  if (engine.airOpen && !status?.airReady) return 'Ya sale audio por el cable. Reviso los demás dispositivos…';
  if (!status) return 'Buscando dispositivos de audio…';
  if (!status.airReady) {
    // Se acaba de encender: lo que se sabe es de antes.
    if (status.cableOff) return 'Buscando el cable…';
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

const openAudio = () => settingsWindow.open('audio');

/**
 * Los avisos de arriba: { text, actions, key }. `key` es para los que van cambiando de texto, y `actions`
 * son sus botones: [[texto, qué hacer]].
 */
function currentNotices() {
  const list = packs.notices();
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
  const newVersion = updates.notice();
  if (newVersion) list.push(newVersion);
  if (!status) return list;
  const { settings } = state;
  if (!status.cables.length) {
    list.push({
      text: `Para que te escuchen en Discord hace falta un cable virtual, y no encontré ${cableInfo.name}. Es gratis; después de instalarlo, reiniciá la computadora.`,
      actions: [[`Descargar ${cableInfo.name}`, () => api.openCableDownload().catch(fail)], ['Volver a buscar', rescan]],
    });
  } else if (!status.airReady && !status.cableOff && !status.micDenied) {
    // Sin permiso de micrófono tampoco se puede comprobar el cable: alcanza con el aviso del permiso.
    const actions = [['Volver a buscar', rescan]];
    let text;
    if (!status.cable) {
      text = `Se desconectó ${shortLabel(settings.cable.label)}. Lo vuelvo a usar cuando aparezca.`;
      actions.unshift(['Elegir otro', openAudio]);
    } else if (!status.cable.otherEnd) {
      text = `No encuentro la otra punta del cable, ${cableInfo.output}. Habilitala en los dispositivos de grabación del sistema: Discord también la necesita.`;
    } else {
      text = `El audio no llega por ${shortLabel(status.cable.label)}, así que no mando nada. Puede que otro programa lo tenga tomado, o que esté silenciado en el sistema. Reintento cada unos segundos.`;
    }
    list.push({ text, actions });
  }
  if (status.defaultOutputIsCable) {
    const consequence = settings.monitor ? '' : ' Dejé el monitor mudo para que tus amigos no escuchen los sonidos dos veces.';
    list.push({
      text: `La salida por defecto del sistema quedó en el cable: tus amigos van a escuchar todo lo que suene en la computadora. Cambiala a tus auriculares en la configuración de sonido.${consequence}`,
      actions: settings.monitor ? [] : [['Elegir monitor', openAudio]],
    });
  }
  if (!status.micReady) {
    let text = 'No encontré ningún micrófono. Enchufá uno y lo uso apenas aparezca.';
    const actions = status.mics.length && !status.micDenied ? [['Elegir otro', openAudio]] : [];
    if (status.micDenied) {
      text = onMac
        ? 'macOS no me deja usar el micrófono, y sin eso no puedo mandar nada. Habilitá Botonera en Configuración del Sistema → Privacidad y seguridad → Micrófono, y volvé a abrirla.'
        : 'El sistema no me deja usar el micrófono. Habilitalo en la configuración de privacidad.';
    } else if (status.mic) text = `No pude abrir ${shortLabel(status.mic.label)}. Puede que lo esté usando otro programa.`;
    else if (settings.mic) text = `Se desconectó tu micrófono, ${shortLabel(settings.mic.label)}. Lo vuelvo a usar cuando aparezca.`;
    list.push({ text, actions });
  }
  if (settings.noiseSuppression && engine.filterProblem) {
    list.push({
      text: engine.filterProblem === 'failed'
        ? 'No pude usar el filtro de ruido, así que tu voz sale sin filtrar. Apagalo y volvé a prenderlo para reintentar.'
        : 'La computadora no llega a usar el filtro de ruido y tu voz puede salir entrecortada. Si pasa, apagalo.',
      actions: [['Abrir Audio', openAudio]],
    });
  }
  if (!status.monitorReady && !(status.defaultOutputIsCable && !settings.monitor)) {
    const text = settings.monitor && !status.monitor
      ? `Se desconectó ${shortLabel(settings.monitor.label)}. No vas a escuchar los sonidos hasta que vuelva o elijas otra salida.`
      : 'No pude abrir la salida del monitor. No vas a escuchar los sonidos.';
    list.push({ text, actions: [['Elegir otra', openAudio]] });
  }
  return list;
}

function renderStatus() {
  // Encendido es lo que pasa de verdad: el audio llega por el cable, ya comprobado.
  $('#sign').classList.toggle('lit', engine.airOpen);
  $('#power-on').setAttribute('aria-pressed', engine.airOpen);
  $('#power-off').setAttribute('aria-pressed', !engine.airOpen);
  const text = statusText();
  if ($('#status').textContent !== text) $('#status').textContent = text;

  drawNotices();
}

let shownNotices = new Map();

/** El que ya se ve queda como está: si se rehiciera al apretar uno de sus botones, el clic se perdería. */
function drawNotices() {
  const list = currentNotices();
  const next = new Map(list.map((item) => [item.key ?? JSON.stringify([item.text, item.actions.map(([label]) => label)]), item]));
  const root = $('#notices');
  for (const [key, node] of shownNotices) if (!next.has(key)) node.remove();
  shownNotices = new Map([...next].map(([key, item], index) => {
    const { text: message, actions } = item;
    const node = shownNotices.get(key) ?? element(
      'div', { className: 'notice' },
      element('p'),
      ...actions.map(([label, onclick]) => element('button', { type: 'button', text: label, onclick })),
    );
    // Uno que cambia a cada rato no se lee en voz alta cada vez.
    if (key === item.key) node.setAttribute('aria-live', 'off');
    const paragraph = $('p', node);
    if (paragraph.textContent !== message) paragraph.textContent = message;
    if (root.children[index] !== node) root.insertBefore(node, root.children[index] ?? null);
    return [key, node];
  }));
}

// ---------- Sonidos ----------

function loadBuffer(id) {
  if (!buffers.has(id)) {
    const loading = api.readSound(id).then((bytes) => engine.decode(bytes.slice().buffer));
    buffers.set(id, loading);
    loading.catch(() => {
      buffers.delete(id);
      broken.add(id);
      pads.render();
    });
  }
  return buffers.get(id);
}

// Del último al primero.
let recent = [];
// De los que esperan, cuántos se tienen listos. Todos podrían ser decenas de partes de un minuto.
const UP_NEXT = 3;

/**
 * Tiene decodificados los sonidos que más se usan, para que suenen al instante, y suelta los demás:
 * con sonidos de un minuto, tenerlos todos ocuparía cientos de MB. El resto se carga al tocarlo.
 */
function preload() {
  const likely = library.soundsToPreload(state, MAX_PRELOAD_SECONDS, recent).map((sound) => sound.id);
  const wanted = new Set([...likely, ...queue.waiting().slice(0, UP_NEXT).map(({ id }) => id)]);
  for (const id of buffers.keys()) if (!wanted.has(id)) buffers.delete(id);
  for (const id of wanted) if (!broken.has(id)) loadBuffer(id).catch(() => {});
}

let cuts = 0;
// Cuántos están por sonar: también se pueden detener.
let loading = 0;

function stopAll() {
  cuts += 1;
  loading = 0;
  queue.clear();
  engine.stopAll();
  drawQueue();
}

/** Corta esos sonidos y los saca de la cola, porque dejan de estar disponibles. */
function silence(ids) {
  queue.remove(ids);
  ids.forEach((id) => engine.stop(id));
  drawQueue();
}

async function playSound(id, onlyMonitor = false) {
  const sound = findSound(id);
  if (!sound) return;
  const cutsBefore = cuts;
  loading += 1;
  drawStop();
  try {
    const buffer = await loadBuffer(id);
    // Mientras cargaba se pudo detener todo o borrar el sonido.
    if (cuts === cutsBefore && findSound(id)) engine.play(id, buffer, { volume: findSound(id).volume, onlyMonitor });
    recent = [id, ...recent.filter((other) => other !== id)];
    preload();
  } catch {
    toast(`No encuentro el audio de «${sound.name}». Borralo y volvé a agregarlo.`, 'error');
  } finally {
    if (cuts === cutsBefore) loading -= 1;
  }
}

/** Se enciende solo si hay algo que detener: así se ve de lejos que algo está sonando. */
function drawStop() {
  $('#stop-all').disabled = engine.playing().size === 0 && queue.waiting().length === 0 && loading === 0;
}

const queue = createQueue({
  // Lo que se escucha solo en el monitor no ocupa turno.
  isBusy: () => [...engine.playing().values()].some((voice) => !voice.onlyMonitor),
  play: (id) => playSound(id),
});

/** Lo que pasa al tocar un sonido o su atajo: en cola, espera a que termine el anterior. */
function trigger(id, onlyMonitor = false) {
  if (onlyMonitor || !state.settings.queueSounds) return void playSound(id, onlyMonitor);
  if (findSound(id)) enqueue([id]);
}

/** Los suma al final de la cola. Si no suena nada, el primero arranca. */
function enqueue(ids) {
  ids.forEach(queue.add);
  preload();
  drawQueue();
}

/** Clic derecho: para al que está sonando, y a cualquier otro lo encola, esté o no prendida la cola. */
function stopOrQueue(id) {
  if (engine.playing().has(id)) engine.stop(id);
  else enqueue([id]);
}

/** Encola ese sonido y las partes que le siguen. Si es el que está sonando, solo las que siguen. */
function playSeries(id) {
  const next = partsAfter(library.boardOf(state, id).sounds, id).map((sound) => sound.id);
  const voice = engine.playing().get(id);
  enqueue(voice && !voice.onlyMonitor ? next : [id, ...next]);
}

/** Para los cambios hechos desde la línea de la cola. */
function changeQueue(change) {
  change();
  preload();
  drawQueue();
}

const queueLine = createQueueLine({
  waiting: queue.waiting,
  findSound,
  drop: (turn) => changeQueue(() => queue.drop(turn)),
  move: (turn, before) => changeQueue(() => queue.move(turn, before)),
  clear: () => changeQueue(queue.clear),
});

function drawQueue() {
  const button = $('#queue');
  const { length } = queue.waiting();
  const label = length ? `En cola (${length})` : 'En cola';
  if (button.textContent !== label) button.textContent = label;
  button.setAttribute('aria-pressed', state.settings.queueSounds);
  drawStop();
  queueLine.draw();
  pads.drawVoices();
}

let importing = Promise.resolve();
let importingPacks = false;

/** Guarda el archivo del que salen unos tramos, para poder alargarlos después. '' si no se pudo. */
async function keepOriginal(file, label) {
  const { name: title, ext } = splitName(file.name);
  try {
    return await api.keepOriginal({ title, ext, bytes: new Uint8Array(await file.arrayBuffer()) });
  } catch {
    toast(`«${label}»: no pude guardar el audio original. El sonido queda, pero después no lo vas a poder alargar.`, 'error');
    return '';
  }
}

/**
 * Suma un audio al tablero, entero o en los tramos que se elijan. `at` es desde dónde ofrecer el
 * tramo, u `offered`, cuál ofrecer. `options` es lo que haga falta para leerlo (ver prepareSounds). Con
 * `hasMore`, es una parte de algo más largo: devuelve si se quiere sacar otra. `source` es de dónde
 * salió, si ya está guardado entero: { original, offset }, con el segundo en que empieza `file`.
 */
async function addAudio(boardId, {
  file, label = file.name, at = null, offered = null, hasMore = false, source = null, options = {},
}) {
  // Las partes de un mismo audio comparten color, de más claro a más oscuro.
  const color = library.nextColor(state.boards.find((board) => board.id === boardId)?.sounds ?? []);
  let total = 1;
  let saved = 0;
  let again = false;
  let original = source?.original;
  try {
    const sounds = prepareSounds(file, {
      decode: (bytes) => engine.decode(bytes),
      ...options,
      async chooseRanges(buffer, name) {
        const chosen = await chooseRanges(engine, buffer, name, { at, offered, hasMore });
        total = chosen.ranges.length;
        again = chosen.again;
        return chosen.ranges;
      },
    });
    for await (const { sound, start, end, whole } of sounds) {
      // Un archivo entero ya es su propio original.
      const needsOriginal = source || !whole;
      if (needsOriginal) original ??= await keepOriginal(file, label);
      const offset = source?.offset ?? 0;
      const cut = needsOriginal && original ? { cut: { original, start: offset + start, end: offset + end } } : {};
      update(await api.addSound(boardId, { ...sound, ...cut, color, shade: shadeOf(saved, total) }));
      saved += 1;
    }
  } catch (error) {
    const progress = saved ? `guardé ${saved} de ${total} sonidos y no pude seguir. ` : '';
    toast(`«${label}»: ${progress}${error.message}`, 'error');
  }
  if (original && !source) api.releaseOriginal(original).catch(() => {});
  return again;
}

/** Hace `add`, que suma audios a ese tablero, cuando termine lo que ya se estaba agregando. */
function whenFree(boardId, add) {
  // Desde Favoritos o Archivados van al último tablero: se abre para que se vea dónde quedan.
  openBoard(boardId);
  // En fila: si hay varios archivos largos, el editor se abre de a uno.
  importing = importing.then(async () => {
    const button = $('#add-sounds');
    const label = button.textContent;
    // Se puede seguir usando: lo que se agregue espera su turno, y grabar no espera a nadie.
    button.textContent = 'Cargando…';
    await add();
    button.textContent = label;
  });
}

/** Vuelve a abrir en el editor un sonido ya hecho, y cambia su audio por el tramo que se elija. */
async function recut(id) {
  const { name } = findSound(id) ?? {};
  if (!name) return;
  try {
    const { own, title = name, bytes, ext, convert, offset, ...saved } = await api.openSound(id);
    const sounds = prepareSounds(new File([bytes], `${title}.${ext}`), {
      alwaysChoose: true,
      convert,
      decode: (audio) => engine.decode(audio),
      async chooseRanges(buffer, shownName) {
        const current = { start: saved.start - offset, end: Math.min(saved.end - offset, buffer.duration) };
        const hint = own
          ? 'No tengo su audio original, así que solo se puede acortar.'
          : 'Mové los bordes para acortarlo o alargarlo, hasta 1 minuto.';
        const { ranges } = await chooseRanges(engine, buffer, shownName, { current, hint });
        const same = ({ start, end }) => Math.abs(start - current.start) < 0.001 && Math.abs(end - current.end) < 0.001;
        return ranges.filter((range) => !same(range));
      },
    });
    for await (const { sound: { name: _name, ...audio }, start, end } of sounds) {
      const next = await api.recutSound(id, { ...audio, start: offset + start, end: offset + end });
      // Es otro audio, con otro id: los turnos que tenía pasan al nuevo, y el viejo se calla.
      queue.replace(id, next.id);
      update(next.state);
      engine.stop(id);
      $(`[data-key="edit-${next.id}"]`)?.focus();
    }
  } catch (error) {
    toast(`«${name}»: ${error.message}`, 'error');
  }
}

const links = createLinks({ api });

async function addLink(link = '') {
  const boardId = state.activeBoardId;
  const first = await links.ask({ link });
  if (!first) return;
  whenFree(boardId, async () => {
    for (let audio = first; audio;) {
      const { title, bytes, ext, convert, at, offset, video, original } = audio;
      const again = await addAudio(boardId, {
        file: new File([bytes], `${title}.${ext}`),
        label: title,
        at,
        hasMore: Boolean(video),
        source: { original, offset },
        options: { alwaysChoose: true, convert },
      });
      audio = again ? await links.ask(audio) : null;
      if (audio?.original !== original) api.releaseOriginal(original).catch(() => {});
    }
  });
}

/** Abre en el editor una grabación guardada, para sacarle sonidos. Si no se oye nada, avisa y la borra. */
function cutRecording(id) {
  const boardId = state.activeBoardId;
  const { title } = state.originals.find((original) => original.id === id);
  whenFree(boardId, async () => {
    try {
      const { bytes, ext, convert } = await api.readOriginal(id, 0);
      const buffer = await engine.decode(bytes.slice().buffer);
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel));
      const offered = heardSelection(channels, buffer.sampleRate);
      if (!offered) {
        await run(() => api.deleteOriginals([id]));
        toast('No se grabó nada: mientras grababas no sonó nada en la computadora.', 'error');
        return;
      }
      await addAudio(boardId, {
        file: new File([bytes], `${title}.${ext}`),
        label: title,
        offered,
        source: { original: id, offset: 0 },
        options: { alwaysChoose: true, convert, decode: async () => buffer },
      });
    } catch (error) {
      toast(`«${title}»: no pude abrir la grabación. ${error.message}`, 'error');
    }
  });
}

const recordings = createRecordings({ api, getState: () => state, update, cut: cutRecording });

const packs = createPacks({ api, decode: (bytes) => engine.decode(bytes), update, redraw: drawNotices });

/** Los .zip se importan y los audios sueltos se agregan, vengan del botón o arrastrados. */
function receiveFiles(files) {
  const zips = files.filter(isPack);
  const audios = files.filter((file) => !isPack(file));
  const boardId = state.activeBoardId;
  if (zips.length) importing = importing.then(() => importPacks(zips, boardId)).catch(fail);
  if (!audios.length) return;
  // De a varios, los cortos entran directo: si no, habría que cerrar un editor por cada uno.
  const options = { alwaysChoose: audios.length === 1 };
  whenFree(boardId, async () => {
    for (const file of audios) await addAudio(boardId, { file, options });
  });
}

async function importPacks(files, boardId) {
  importingPacks = true;
  renderBoardActions();
  try {
    await packs.importPacks(files, boardId);
  } finally {
    importingPacks = false;
    renderBoardActions();
  }
}

async function removeSounds(ids) {
  const confirmed = await confirmAction({
    title: ids.length === 1 ? `¿Borrar «${findSound(ids[0]).name}»?` : `¿Borrar ${ids.length} sonidos?`,
    detail: ids.length === 1
      ? 'Se borra de la botonera. Tu archivo original no se toca.'
      : 'Se borran de la botonera. Tus archivos originales no se tocan.',
    action: ids.length === 1 ? 'Borrar sonido' : 'Borrar sonidos',
  });
  if (!confirmed) return false;
  silence(ids);
  return run(() => api.deleteSounds(ids));
}

async function archiveSounds(ids, archived) {
  const withShortcut = ids.map(findSound).filter((sound) => sound.shortcut);
  if (archived) silence(ids);
  if (!(await run(() => api.updateSounds(ids, { archived })))) return false;
  const lost = withShortcut.filter((sound) => !findSound(sound.id)?.shortcut);
  if (lost.length === 1) toast(`«${lost[0].name}» volvió sin su atajo, porque ahora lo usa otro.`);
  if (lost.length > 1) toast(`${lost.length} sonidos volvieron sin su atajo, porque ahora los usan otros.`);
  return true;
}

/** Pasa sonidos a otro tablero. Los que ya estaban ahí quedan en su lugar. */
async function sendSounds(ids, boardId) {
  const board = state.boards.find(({ id }) => id === boardId);
  const moving = ids.filter((id) => !board.sounds.some((sound) => sound.id === id));
  if (!moving.length) {
    toast(ids.length === 1 ? `«${findSound(ids[0]).name}» ya está en «${board.name}».` : `Ya están en «${board.name}».`);
    return true;
  }
  if (!(await run(() => api.moveSounds(moving, boardId, null)))) return false;
  toast(`Moví ${moving.length === 1 ? `«${findSound(moving[0]).name}»` : `${moving.length} sonidos`} a «${board.name}».`);
  return true;
}

/** Pregunta a qué tablero pasar esos sonidos, y los pasa. */
async function chooseBoard(ids) {
  const dialog = $('#move-dialog');
  const others = state.boards.filter(({ id }) => state.view !== 'board' || id !== state.activeBoardId);
  $('h2', dialog).textContent = ids.length === 1 ? `Mover «${findSound(ids[0]).name}» a…` : `Mover ${ids.length} sonidos a…`;
  $('p', dialog).hidden = others.length > 0;
  $('[data-list]', dialog).replaceChildren(...others.map(({ id, name }) => element('li', {}, element('button', {
    type: 'button', text: name, onclick: () => dialog.close(id),
  }))));
  const boardId = await openDialog(dialog);
  return boardId !== '' && sendSounds(ids, boardId);
}

/** Campo del atajo de un sonido, o de uno de COMMANDS. */
function shortcutField(target) {
  const command = COMMANDS[target];
  const current = () => (command ? state.settings[command.setting] : findSound(target)?.shortcut);
  return {
    name: command?.name ?? findSound(target).name,
    current,
    isBusy: () => state.busyShortcuts.includes(current()),
    save: async (shortcut) => update(await api.setShortcut(target, shortcut)),
  };
}

/** La sección «Atajos» de Ajustes: los de COMMANDS y los de los sonidos que tienen uno. */
function createShortcuts() {
  let mounted = [];
  return {
    enter() {
      const withShortcut = library.liveSounds(state).filter((sound) => sound.shortcut).map((sound) => sound.id);
      mounted = [];
      $('#shortcuts-panel [data-list]').replaceChildren(...[...Object.keys(COMMANDS), ...withShortcut].map((target) => {
        const field = shortcutField(target);
        const root = element('div');
        mounted.push(mountShortcutField(root, field));
        return element('li', {}, element('strong', { text: field.name }), root);
      }));
    },
    leave: () => mounted.forEach((field) => field.close()),
  };
}

/** La sección «Aspecto» de Ajustes. */
function createLook() {
  const options = [...document.querySelectorAll('[name=pad-size]')];
  for (const option of options) option.addEventListener('change', () => changeSettings({ padSize: option.value }));
  return {
    enter() {
      for (const option of options) option.checked = option.value === state.settings.padSize;
    },
  };
}

const settingsWindow = createSettings({
  sections: {
    look: createLook(),
    shortcuts: createShortcuts(),
    startup: createStartup({ api }),
    space: createSpace({ api, getState: () => state, update }),
  },
  fail,
});

const pads = createPads({
  getState: () => state,
  playing: () => engine.playing(),
  waiting: () => queue.waiting(),
  isBroken: (id) => broken.has(id),
  play: trigger,
  playSeries,
  stopOrQueue,
  edit: editSound,
  actions: {
    favorite: (ids, favorite) => run(() => api.updateSounds(ids, { favorite })),
    reorder: (ids, before) => run(() => api.moveSounds(ids, state.activeBoardId, before)),
    send: sendSounds,
    move: chooseBoard,
    archive: archiveSounds,
    export: packs.exportPack,
    remove: removeSounds,
  },
});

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
  const board = $('[name=board]', dialog);
  const showBoard = () => {
    board.value = library.boardOf(state, id).id;
  };
  board.replaceChildren(...state.boards.map((item) => element('option', { value: item.id, text: item.name })));
  showBoard();
  board.onchange = async () => {
    await sendSounds([id], board.value);
    showBoard();
  };
  volume.value = sound.volume;
  showPercent(volume);
  volume.oninput = () => {
    showPercent(volume);
    engine.setVoiceVolume(id, Number(volume.value));
  };
  volume.onchange = () => save({ volume: Number(volume.value) });
  // Cambiar el color conserva el tono: cada muestra es como va a quedar.
  $('.swatches', dialog).style.setProperty('--shade', sound.shade);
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
  const shortcut = mountShortcutField($('[data-shortcut]', dialog), shortcutField(id));
  $('[data-delete]', dialog).onclick = async () => {
    if (await removeSounds([id])) dialog.close('');
  };
  $('[data-archive]', dialog).onclick = async () => {
    if (await archiveSounds([id], true)) dialog.close('');
  };

  $('[data-cut-hint]', dialog).textContent = sound.cut ? '' : 'Solo se puede acortar.';
  $('[data-cut]', dialog).onclick = () => dialog.close('cut');

  const result = await openDialog(dialog);
  await shortcut.close();
  $(`[data-key="edit-${id}"]`)?.focus();
  // En fila con lo que se esté agregando: el editor es uno solo.
  if (result === 'cut') importing = importing.then(() => recut(id));
}

// ---------- Dibujo ----------

const TAB_NAMES = { favorites: 'Favoritos', archive: 'Archivados' };

function setCurrent(button, isCurrent) {
  if (isCurrent) button.setAttribute('aria-current', 'true');
  else button.removeAttribute('aria-current');
}

let shownTab = null;

function renderBoards() {
  const onBoard = state.view === 'board';
  $('#board-list').replaceChildren(...state.boards.map((board) => {
    const button = element('button', { type: 'button', text: board.name, onclick: () => openBoard(board.id) });
    button.dataset.key = `board-${board.id}`;
    button.dataset.board = board.id;
    setCurrent(button, onBoard && board.id === state.activeBoardId);
    return element('li', {}, button);
  }));
  const archived = library.archivedSounds(state).length;
  setCurrent($('#favorites-tab'), state.view === 'favorites');
  setCurrent($('#archive-tab'), state.view === 'archive');
  $('#favorites-tab [data-count]').textContent = library.favoriteSounds(state).length || '';
  $('#archive-tab [data-count]').textContent = archived;
  $('#archive-tab').hidden = archived === 0;
  $('#recordings').hidden = !state.originals.some(({ recorded }) => recorded);

  $('#board-name').textContent = onBoard ? activeBoard().name : TAB_NAMES[state.view];
  for (const id of ['#board-more', '#add-sounds']) $(id).hidden = !onBoard;
  renderBoardActions();
  const tab = onBoard ? state.activeBoardId : state.view;
  if (tab !== shownTab) showCurrentTab();
  shownTab = tab;
}

/** Con muchos tableros, el abierto puede quedar fuera de la vista. */
const showCurrentTab = () => $('.boards [aria-current]').scrollIntoView({ block: 'nearest' });

/** Lo que se está importando busca los tableros por su nombre: mientras tanto no se tocan. */
function renderBoardActions() {
  $('#rename-board').disabled = importingPacks;
  $('#delete-board').disabled = importingPacks || state.boards.length === 1;
}

function renderStopShortcut() {
  const { stopShortcut } = state.settings;
  const busy = state.busyShortcuts.includes(stopShortcut);
  $('#stop-all [data-keys]').textContent = stopShortcut && !busy ? shortcutLabel(stopShortcut) : '';
  $('#stop-shortcut').hidden = !busy;
}

function render() {
  renderBoards();
  pads.render();
  renderStopShortcut();
  preload();
}

function openBoard(id) {
  if (id !== state.activeBoardId || state.view !== 'board') run(() => api.activateBoard(id));
}

// ---------- Eventos ----------

$('#power-on').addEventListener('click', () => switchPower(true));
$('#power-off').addEventListener('click', () => switchPower(false));
$('#stop-all').addEventListener('click', stopAll);
$('#queue').addEventListener('click', () => {
  changeSettings({ queueSounds: !state.settings.queueSounds });
  drawQueue();
});
$('#stop-shortcut').addEventListener('click', () => settingsWindow.open('shortcuts'));
$('#settings').addEventListener('click', () => settingsWindow.open());
const openGuide = createGuide({ cableOutput: cableInfo.output });
for (const button of [$('#how-to'), $('[data-guide]')]) button.addEventListener('click', openGuide);
const commands = { stop: stopAll, record: recordings.toggle };
api.onShortcut((target) => (commands[target] ? commands[target]() : trigger(target)));

$('#favorites-tab').addEventListener('click', () => run(() => api.showView('favorites')));
$('#archive-tab').addEventListener('click', () => run(() => api.showView('archive')));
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
  const board = activeBoard();
  const confirmed = await confirmAction({
    title: `¿Borrar «${board.name}»?`,
    detail: board.sounds.length
      ? `Se borra el tablero con ${library.describeSounds(board)}. Tus archivos originales no se tocan.`
      : 'El tablero está vacío.',
    action: 'Borrar tablero',
  });
  if (!confirmed) return;
  stopAll();
  run(() => api.deleteBoard(board.id));
});

for (const menu of document.querySelectorAll('.menu')) setUpMenu(menu);
for (const [button, input] of [[$('#add-files'), $('#file-input')], [$('#import-packs'), $('#pack-input')]]) {
  button.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    // Cómo va se ve en la pantalla.
    settingsWindow.close();
    receiveFiles([...input.files]);
    input.value = '';
  });
}
$('#export-all').addEventListener('click', () => packs.exportPack(null));

const modalOpen = () => Boolean($('dialog[open]'));
$('#add-link').addEventListener('click', () => addLink());
window.addEventListener('paste', (event) => {
  const link = toLink(event.clipboardData.getData('text/plain'));
  if (link && !modalOpen()) addLink(link);
});

const carriesFiles = (event) => event.dataTransfer?.types.includes('Files');
window.addEventListener('dragover', (event) => {
  if (pads.isDragging() || queueLine.isDragging()) return;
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
  if (carriesFiles(event) && !modalOpen()) receiveFiles([...event.dataTransfer.files]);
});

engine.addEventListener('voices', () => {
  drawQueue();
  // Al terminar de atender lo que pasó: reiniciar un sonido lo corta y lo arranca en el mismo momento.
  queueMicrotask(queue.advance);
});
engine.addEventListener('air', renderStatus);
engine.addEventListener('filter', renderStatus);

function animate() {
  mixer.drawMeters();
  recordings.draw();
  drawQueue();
  requestAnimationFrame(animate);
}

engine.setVolumes(toVolumes(state.settings));
render();
mixer.render();
renderStatus();
animate();
await devices.refresh();
// Los avisos que aparecieron recién le sacaron lugar a la lista.
showCurrentTab();
document.documentElement.dataset.ready = 'true';
