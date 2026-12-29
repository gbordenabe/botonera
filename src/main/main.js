import fs from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, dialog, globalShortcut, Menu, protocol, session, systemPreferences } from 'electron';
import { createDownloader } from './downloader.js';
import { registerIpc } from './ipc.js';
import { MAC_MENU } from './menu.js';
import { createRepeatFilter } from './repeat-filter.js';
import { createShortcuts } from './shortcuts.js';
import { openStore } from './store.js';
import { createYtdlp } from './ytdlp.js';

const ORIGIN = 'app://botonera';
const SOURCE_ROOT = path.join(import.meta.dirname, '..');
const PUBLIC_FOLDERS = ['renderer', 'shared'];
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip',
};
const CSP = [
  "default-src 'none'",
  // El filtro de ruido es WebAssembly y carga su modelo desde la propia app.
  "script-src 'self' 'wasm-unsafe-eval'",
  "connect-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self'",
  'media-src blob:',
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

let window = null;

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
// Con la ventana minimizada o tapada por un juego, el audio y los atajos tienen que seguir igual.
app.commandLine.appendSwitch('disable-renderer-backgrounding');

/** Sirve solo la interfaz: nada fuera de src/renderer y src/shared. */
async function serve(request) {
  const url = new URL(request.url);
  const file = path.join(SOURCE_ROOT, decodeURIComponent(url.pathname));
  const relative = path.relative(SOURCE_ROOT, file);
  const type = MIME[path.extname(file)];
  if (url.host !== 'botonera' || !type || !PUBLIC_FOLDERS.includes(relative.split(path.sep)[0])) {
    return new Response('No encontrado', { status: 404 });
  }
  try {
    return new Response(await fs.readFile(file), {
      headers: { 'Content-Type': type, 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff' },
    });
  } catch {
    return new Response('No encontrado', { status: 404 });
  }
}

function restrictPermissions() {
  const isOurs = (url) => URL.canParse(url ?? '') && url.startsWith(`${ORIGIN}/`);
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    const onlyAudio = permission === 'media' && details.mediaTypes?.every((type) => type === 'audio');
    callback(isOurs(details.requestingUrl) && (onlyAudio || permission === 'speaker-selection'));
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, origin, details) => {
    const onlyAudio = permission === 'media' && details.mediaType !== 'video';
    return isOurs(`${origin.replace(/\/$/, '')}/`) && (onlyAudio || permission === 'speaker-selection');
  });
}

function createWindow() {
  window = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 820,
    minHeight: 600,
    show: false,
    backgroundColor: '#2e3a40',
    title: 'Botonera',
    webPreferences: {
      preload: path.join(SOURCE_ROOT, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
      spellcheck: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.once('ready-to-show', () => window.show());
  window.on('closed', () => {
    window = null;
  });
  const open = () => window.loadURL(`${ORIGIN}/renderer/index.html`);
  // Si la interfaz se cae, con ella se corta la voz: se abre de nuevo sola. Si se cae seguido, no insiste.
  let crashes = 0;
  window.webContents.on('render-process-gone', () => {
    crashes += 1;
    setTimeout(() => {
      crashes -= 1;
    }, 60_000);
    if (window && crashes <= 3) open();
  });
  open();
}

async function start() {
  await app.whenReady();
  protocol.handle('app', serve);
  restrictPermissions();
  const onMac = process.platform === 'darwin';
  Menu.setApplicationMenu(onMac ? Menu.buildFromTemplate(MAC_MENU) : null);
  if (onMac) await systemPreferences.askForMediaAccess('microphone');

  const store = openStore(app.getPath('userData'));
  const fire = createRepeatFilter((target) => window?.webContents.send('shortcut:fired', target));
  const shortcuts = createShortcuts(globalShortcut, (target) => {
    if (target) fire(target);
  });
  shortcuts.apply(store.state);
  const choosePackFile = () => dialog.showSaveDialog(window, {
    title: 'Exportar sonidos',
    defaultPath: 'Sonidos de Botonera.zip',
    filters: [{ name: 'Archivo .zip', extensions: ['zip'] }],
  });
  const ignoreMenu = (ignore) => window?.webContents.setIgnoreMenuShortcuts(ignore);
  const folder = path.join(app.getPath('userData'), 'descargador');
  const downloader = createDownloader({ ytdlp: createYtdlp({ dir: folder }), temp: path.join(folder, 'temporal') });
  app.on('will-quit', downloader.dispose);
  const sendLinkProgress = (progress) => window?.webContents.send('link:progress', progress);
  registerIpc({ origin: ORIGIN, store, shortcuts, downloader, choosePackFile, ignoreMenu, sendLinkProgress });
  createWindow();
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => globalShortcut.unregisterAll());
  start().catch((error) => {
    dialog.showErrorBox(
      'Botonera no pudo arrancar',
      `No pude abrir tus datos en ${app.getPath('userData')}. No se borró nada: cerrá los programas que puedan estar usando esa carpeta y volvé a abrir Botonera.\n\nDetalle: ${error.message}`,
    );
    app.exit(1);
  });
} else {
  app.quit();
}
