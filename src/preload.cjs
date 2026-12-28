const { contextBridge, ipcRenderer } = require('electron');

async function call(channel, ...args) {
  const result = await ipcRenderer.invoke(channel, ...args);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

contextBridge.exposeInMainWorld('botonera', {
  getState: () => call('state:get'),
  updateSettings: (patch) => call('settings:update', patch),
  createBoard: (name) => call('board:create', name),
  renameBoard: (id, name) => call('board:rename', id, name),
  activateBoard: (id) => call('board:activate', id),
  deleteBoard: (id) => call('board:delete', id),
  addSound: (boardId, sound) => call('sound:add', boardId, sound),
  updateSound: (id, patch) => call('sound:update', id, patch),
  deleteSound: (id) => call('sound:delete', id),
  readSound: (id) => call('sound:read', id),
  setShortcut: (target, shortcut) => call('shortcut:set', target, shortcut),
  captureShortcut: (active) => call('shortcut:capture', active),
  openCableDownload: () => call('cable:download'),
  onShortcut: (listener) => {
    ipcRenderer.on('shortcut:fired', (_event, target) => listener(target));
  },
});
