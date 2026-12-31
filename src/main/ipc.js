import path from 'node:path';
import { ipcMain, shell } from 'electron';
import { takenReason } from '../shared/accelerator.js';
import { cableInfo } from '../shared/cable.js';
import { recordingName } from '../shared/library.js';
import { COMMANDS } from '../shared/limits.js';
import { createLinks } from './links.js';
import { openPack, writePack } from './packs.js';
import {
  asBoolean, asId, asIds, asLink, asLinkId, asMoment, asName, asOriginalFile, asRecording, asRecut, asSettingsPatch,
  asShortcut, asSoundImport, asSoundPatch, asView,
} from './validate.js';

/**
 * `choosePackFile` le pregunta a la persona dónde guardar un .zip. `ignoreMenu(sí o no)` apaga las
 * teclas del menú de la app, que solo existe en Mac. `sendLinkProgress` le cuenta a la ventana cómo va
 * el link que está trayendo `downloader`. `showWindow` trae la ventana adelante.
 * `autostart` es iniciarla con el sistema (ver tray.js), o null si no está instalada.
 */
export function registerIpc({
  origin, store, shortcuts, downloader, updates, autostart, choosePackFile, ignoreMenu, sendLinkProgress, showWindow,
}) {
  const links = createLinks({ store, downloader });
  const snapshot = () => ({
    boards: store.state.boards,
    originals: store.state.originals,
    activeBoardId: store.state.activeBoardId,
    view: store.state.view,
    settings: store.state.settings,
    busyShortcuts: shortcuts.busy(),
  });

  /** Registra un canal: verifica quién llama y devuelve los errores como datos. */
  function handle(channel, action) {
    ipcMain.handle(channel, async (event, ...args) => {
      const frame = event.senderFrame;
      if (!frame || frame.parent !== null || frame.origin !== origin) return { ok: false, error: 'Origen no autorizado' };
      try {
        return { ok: true, value: await action(...args) };
      } catch (error) {
        return { ok: false, error: error.message };
      }
    });
  }

  /** Como handle, pero para cambios: vuelve a registrar atajos y devuelve el estado nuevo. */
  function mutate(channel, action) {
    handle(channel, (...args) => {
      action(...args);
      shortcuts.apply(store.state);
      return snapshot();
    });
  }

  /** Mientras se elige un atajo, ninguna combinación tiene que hacer otra cosa: ni sonar ni cerrar la app. */
  function capture(active) {
    if (active) shortcuts.suspend();
    else shortcuts.resume();
    ignoreMenu(active);
  }

  handle('state:get', () => {
    // La interfaz se pudo recargar mientras se elegía un atajo, se traía un link o se recortaba.
    capture(false);
    store.releaseUnused();
    downloader.cancel().catch(() => {});
    return { ...snapshot(), notice: store.notice, cable: cableInfo(process.platform), version: updates.status() };
  });
  handle('settings:update', (patch) => store.updateSettings(asSettingsPatch(patch)));

  mutate('board:create', (name) => store.createBoard(asName(name)));
  mutate('board:rename', (id, name) => store.renameBoard(asId(id), asName(name)));
  mutate('board:activate', (id) => store.activateBoard(asId(id)));
  mutate('board:delete', (id) => store.deleteBoard(asId(id)));

  handle('window:show', () => showWindow());
  mutate('view:show', (view) => store.showView(asView(view)));

  mutate('sound:add', (boardId, sound) => store.addSound(asId(boardId), asSoundImport(sound)));
  mutate('sounds:update', (ids, patch) => store.updateSounds(asIds(ids), asSoundPatch(patch)));
  mutate('sounds:move', (ids, boardId, before) => (
    store.moveSounds(asIds(ids), asId(boardId), before === null ? null : asId(before))
  ));
  mutate('sounds:delete', (ids) => store.deleteSounds(asIds(ids)));
  handle('sound:read', (id) => store.readSound(asId(id)));

  handle('original:keep', (file) => store.keepOriginal(asOriginalFile(file)));
  handle('sound:open', (id) => store.openSound(asId(id)));
  handle('sound:recut', (id, audio) => {
    const newId = store.replaceAudio(asId(id), asRecut(audio));
    shortcuts.apply(store.state);
    return { id: newId, state: snapshot() };
  });

  /** Lo entero, o el pedazo que empieza en `from` si es larguísimo. */
  handle('original:read', (id, from) => store.readOriginal(asId(id), asMoment(from)));
  handle('originals:sizes', () => store.originalSizes());
  mutate('originals:delete', (ids) => store.deleteOriginals(asIds(ids)));
  handle('original:release', (id) => store.releaseOriginal(asId(id)));
  handle('recording:save', async (value) => {
    const id = await store.keepRecording({ ...asRecording(value), title: recordingName(new Date()) });
    return { id, state: snapshot() };
  });

  handle('pack:export', async (ids) => {
    const sounds = store.soundsToExport(ids === null ? null : asIds(ids));
    if (sounds.length === 0) throw new Error('Todavía no hay sonidos para exportar.');
    const { canceled, filePath } = await choosePackFile();
    if (canceled) return null;
    return { ...await writePack(filePath, sounds), name: path.basename(filePath) };
  });

  // Hay un solo .zip abierto a la vez. La ventana pide sus sonidos por posición, nunca por nombre.
  let pack = null;
  function packSound(index) {
    const sound = Number.isInteger(index) ? pack?.sounds[index] : null;
    if (!sound) throw new Error('Ese sonido no está en el .zip');
    return sound;
  }
  function closePack() {
    pack?.close();
    pack = null;
  }
  handle('pack:open', async (file) => {
    if (typeof file !== 'string' || !/\.zip$/i.test(file)) throw new Error('Elegí un archivo .zip.');
    closePack();
    pack = await openPack(file);
    return pack.sounds.map(({ name, ext, long }) => ({ fileName: `${name}.${ext}`, long }));
  });
  /** El audio, o null si ya está en la botonera. */
  handle('pack:read', async (index) => {
    packSound(index);
    const bytes = await pack.read(index);
    return await store.hasAudio(bytes) ? null : bytes;
  });
  handle('pack:add', async (index, boardId, value) => {
    const { name, color, shade, volume, board } = packSound(index);
    const { ext, duration, bytes } = asSoundImport(value);
    // Se controla otra vez porque al prepararlo se pudo haber convertido a otro formato.
    const added = !(await store.hasAudio(bytes));
    if (added) store.importSound({ name, color, shade, volume, board, boardId: asId(boardId), ext, duration, bytes });
    return { added, state: snapshot() };
  });
  handle('pack:close', () => {
    closePack();
    return snapshot();
  });

  handle('link:inspect', (link) => links.inspect(asLink(link), sendLinkProgress));
  handle('link:download', (id, from) => links.download(asLinkId(id), asMoment(from), sendLinkProgress));
  handle('link:cancel', () => downloader.cancel());

  handle('shortcut:capture',(active) => capture(asBoolean(active)));
  mutate('shortcut:set', (target, value) => {
    const shortcut = asShortcut(value);
    const isCommand = Object.hasOwn(COMMANDS, target);
    const id = isCommand ? target : asId(target);
    if (shortcut) {
      const owner = store.shortcutOwner(shortcut, id);
      if (owner) throw new Error(`Ese atajo ya lo usa «${owner}».`);
      if (!shortcuts.isFree(shortcut)) throw new Error(takenReason(shortcut, process.platform === 'darwin'));
    }
    if (isCommand) store.setCommandShortcut(id, shortcut);
    else store.setSoundShortcut(id, shortcut);
  });

  handle('update:check', () => updates.check());
  handle('update:start', () => updates.start());
  handle('update:install', () => updates.install());
  handle('update:notes', () => {
    shell.openExternal('https://github.com/gbordenabe/botonera/releases');
  });

  const startup = () => ({
    available: autostart !== null, withSystem: autostart?.isOn() ?? false, hidden: store.state.settings.startHidden,
  });
  handle('startup:get', startup);
  handle('startup:set', (value) => {
    if (!autostart) throw new Error('Solo anda con Botonera instalada.');
    if (!autostart.set(asBoolean(value))) {
      throw new Error(process.platform === 'darwin'
        ? 'macOS no aceptó el cambio. Hacelo a mano en Configuración del Sistema → General → Ítems de inicio.'
        : 'Windows no aceptó el cambio. Fijate en Configuración → Aplicaciones → Inicio.');
    }
    return startup();
  });

  handle('cable:download', () => {
    shell.openExternal(cableInfo(process.platform).url);
  });
}
