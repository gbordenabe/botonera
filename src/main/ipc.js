import { ipcMain, shell } from 'electron';
import { cableInfo } from '../shared/cable.js';
import {
  asBoolean, asId, asIds, asName, asSettingsPatch, asShortcut, asSoundImport, asSoundPatch, asView,
} from './validate.js';

export function registerIpc({ origin, store, shortcuts }) {
  const snapshot = () => ({
    boards: store.state.boards,
    activeBoardId: store.state.activeBoardId,
    view: store.state.view,
    settings: store.state.settings,
    busyShortcuts: shortcuts.busy(),
  });

  /** Registra un canal: verifica quién llama y devuelve los errores como datos. */
  function handle(channel, action) {
    ipcMain.handle(channel, (event, ...args) => {
      const frame = event.senderFrame;
      if (!frame || frame.parent !== null || frame.origin !== origin) return { ok: false, error: 'Origen no autorizado' };
      try {
        return { ok: true, value: action(...args) };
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

  handle('state:get', () => {
    // Si la interfaz se recargó mientras capturaba un atajo, los globales quedaron suspendidos.
    shortcuts.resume();
    return { ...snapshot(), notice: store.notice, cable: cableInfo(process.platform) };
  });
  handle('settings:update', (patch) => store.updateSettings(asSettingsPatch(patch)));

  mutate('board:create', (name) => store.createBoard(asName(name)));
  mutate('board:rename', (id, name) => store.renameBoard(asId(id), asName(name)));
  mutate('board:activate', (id) => store.activateBoard(asId(id)));
  mutate('board:delete', (id) => store.deleteBoard(asId(id)));

  mutate('view:show', (view) => store.showView(asView(view)));

  mutate('sound:add', (boardId, sound) => store.addSound(asId(boardId), asSoundImport(sound)));
  mutate('sounds:update', (ids, patch) => store.updateSounds(asIds(ids), asSoundPatch(patch)));
  mutate('sounds:delete', (ids) => store.deleteSounds(asIds(ids)));
  handle('sound:read', (id) => store.readSound(asId(id)));

  handle('shortcut:capture', (active) => (asBoolean(active) ? shortcuts.suspend() : shortcuts.resume()));
  mutate('shortcut:set', (target, value) => {
    const shortcut = asShortcut(value);
    const id = target === 'stop' ? target : asId(target);
    if (shortcut) {
      const owner = store.shortcutOwner(shortcut, id);
      if (owner) throw new Error(`Ese atajo ya lo usa «${owner}».`);
      if (!shortcuts.isFree(shortcut)) throw new Error('Ese atajo lo tiene ocupado otro programa o Windows.');
    }
    if (id === 'stop') store.setStopShortcut(shortcut);
    else store.setSoundShortcut(id, shortcut);
  });

  handle('cable:download', () => {
    shell.openExternal(cableInfo(process.platform).url);
  });
}
