const { contextBridge, ipcRenderer, webUtils } = require('electron');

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
  showWindow: () => call('window:show'),
  showView: (view) => call('view:show', view),
  addSound: (boardId, sound) => call('sound:add', boardId, sound),
  updateSounds: (ids, patch) => call('sounds:update', ids, patch),
  moveSounds: (ids, boardId, before) => call('sounds:move', ids, boardId, before),
  deleteSounds: (ids) => call('sounds:delete', ids),
  readSound: (id) => call('sound:read', id),
  openSound: (id) => call('sound:open', id),
  recutSound: (id, audio) => call('sound:recut', id, audio),
  keepOriginal: (file) => call('original:keep', file),
  readOriginal: (id, from) => call('original:read', id, from),
  originalSizes: () => call('originals:sizes'),
  deleteOriginals: (ids) => call('originals:delete', ids),
  releaseOriginal: (id) => call('original:release', id),
  saveRecording: (recording) => call('recording:save', recording),
  exportPack: (ids) => call('pack:export', ids),
  // La ruta sale del archivo que eligió la persona: la ventana no puede pedir una cualquiera.
  openPack: async (file) => call('pack:open', webUtils.getPathForFile(file)),
  readPackSound: (index) => call('pack:read', index),
  addPackSound: (index, boardId, sound) => call('pack:add', index, boardId, sound),
  closePack: () => call('pack:close'),
  inspectLink: (link) => call('link:inspect', link),
  downloadLink: (id, from) => call('link:download', id, from),
  cancelLink: () => call('link:cancel'),
  onLinkProgress: (listener) => {
    ipcRenderer.on('link:progress', (_event, progress) => listener(progress));
  },
  setShortcut:(target, shortcut) => call('shortcut:set', target, shortcut),
  captureShortcut: (active) => call('shortcut:capture', active),
  checkUpdates: () => call('update:check'),
  startUpdate: () => call('update:start'),
  installUpdate: () => call('update:install'),
  openReleaseNotes: () => call('update:notes'),
  onUpdate: (listener) => {
    ipcRenderer.on('update:status', (_event, status) => listener(status));
  },
  getStartup: () => call('startup:get'),
  startWithSystem: (on) => call('startup:set', on),
  openCableDownload: () => call('cable:download'),
  onShortcut: (listener) => {
    ipcRenderer.on('shortcut:fired', (_event, target) => listener(target));
  },
});
