import fs from 'node:fs/promises';
import path from 'node:path';
import {
  app, BrowserWindow, dialog, globalShortcut, Menu, protocol, session, shell, systemPreferences, Tray,
} from 'electron';
import { createDownloader } from './downloader.js';
import { registerIpc } from './ipc.js';
import { MAC_MENU } from './menu.js';
import { packFileName } from './packs.js';
import { createRepeatFilter } from './repeat-filter.js';
import { createShortcuts } from './shortcuts.js';
import { openStore } from './store.js';
import { createAutostart, startsHidden, trayMenu } from './tray.js';
import { createUpdates, macSource, windowsSource } from './updates.js';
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

// Elegir por dónde suena, y grabar lo que suena (ver serveComputerAudio).
const ALLOWED = ['speaker-selection', 'display-capture'];
const DAY = 24 * 60 * 60 * 1000;
// Para las pruebas: que un aviso de versión nueva no les cambie la pantalla.
const NO_UPDATE_CHECK = '--sin-buscar-actualizaciones';
const onMac = process.platform === 'darwin';

let window = null;
let quitting = false;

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

const isOurs = (url) => URL.canParse(url ?? '') && url.startsWith(`${ORIGIN}/`);

/**
 * Lo que suena en la computadora, para grabarlo. El navegador obliga a pedir también una imagen: se le da
 * la de su propia ventana, nunca la pantalla.
 */
function serveComputerAudio() {
  session.defaultSession.setDisplayMediaRequestHandler(({ frame, securityOrigin, audioRequested }, callback) => {
    const allowed = frame && frame === window?.webContents.mainFrame && isOurs(`${securityOrigin.replace(/\/$/, '')}/`);
    callback(allowed && audioRequested ? { video: frame, audio: 'loopback' } : null);
  });
}

function restrictPermissions() {
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    const onlyAudio = permission === 'media' && details.mediaTypes?.every((type) => type === 'audio');
    callback(isOurs(details.requestingUrl) && (onlyAudio || ALLOWED.includes(permission)));
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, origin, details) => {
    const onlyAudio = permission === 'media' && details.mediaType !== 'video';
    return isOurs(`${origin.replace(/\/$/, '')}/`) && (onlyAudio || ALLOWED.includes(permission));
  });
}

function showWindow() {
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function hideWindow() {
  if (!window.isFullScreen()) return void window.hide();
  // En Mac, esconderla en pantalla completa deja la pantalla en negro.
  window.once('leave-full-screen', () => window.hide());
  window.setFullScreen(false);
}

/**
 * El ícono de al lado del reloj, para volver a la ventana escondida o salir. En Mac no hace falta:
 * eso ya lo da el Dock. Devuelve la función que cuenta, una sola vez, que la app sigue abierta.
 */
function createTray(store, autostart) {
  if (onMac) return () => {};
  const tray = new Tray(path.join(import.meta.dirname, 'bandeja.png'));
  const actions = {
    open: showWindow,
    stop: () => window?.webContents.send('shortcut:fired', 'stop'),
    quit: () => app.quit(),
    startup: autostart && {
      ...autostart,
      isHidden: () => store.state.settings.startHidden,
      setHidden: (startHidden) => store.updateSettings({ startHidden }),
    },
  };
  tray.setToolTip('Botonera');
  tray.on('click', showWindow);
  // Se arma cada vez, porque el arranque con Windows también se cambia desde afuera.
  tray.on('right-click', () => tray.popUpContextMenu(Menu.buildFromTemplate(trayMenu(actions))));
  return () => {
    if (store.state.settings.hideExplained) return;
    tray.displayBalloon({
      title: 'Botonera sigue abierta',
      content: 'Tu voz y los atajos siguen andando. Está al lado del reloj, en la flechita ^. Para cerrarla del todo: clic derecho en su ícono → Salir.',
    });
    try {
      store.updateSettings({ hideExplained: true });
    } catch {
      // No se pudo guardar: lo va a contar otra vez.
    }
  };
}

/** De dónde salen las versiones nuevas. Sin instalar, como al desarrollarla, no hay nada que actualizar. */
async function updateSource() {
  if (!app.isPackaged) return null;
  if (onMac) {
    return macSource({
      current: app.getVersion(),
      dir: path.join(app.getPath('userData'), 'actualizacion'),
      openPath: shell.openPath,
      quit: () => app.quit(),
    });
  }
  const { default: { autoUpdater } } = await import('electron-updater');
  return windowsSource(autoUpdater);
}

/** `onHide` corre cada vez que la ventana se esconde en lugar de cerrarse. `hidden` es que arranca escondida. */
function createWindow({ onHide, hidden }) {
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
  if (!hidden) window.once('ready-to-show', () => window.show());
  // Botonera es la que manda la voz por el cable: si la X la cerrara, en el chat dejarían de escucharte.
  window.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    hideWindow();
    onHide();
  });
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
  serveComputerAudio();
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
    defaultPath: packFileName(new Date()),
    filters: [{ name: 'Archivo .zip', extensions: ['zip'] }],
  });
  const ignoreMenu = (ignore) => window?.webContents.setIgnoreMenuShortcuts(ignore);
  const folder = path.join(app.getPath('userData'), 'descargador');
  const downloader = createDownloader({ ytdlp: createYtdlp({ dir: folder }), temp: path.join(folder, 'temporal') });
  app.on('will-quit', downloader.dispose);
  const sendLinkProgress = (progress) => window?.webContents.send('link:progress', progress);
  const updates = createUpdates({
    current: app.getVersion(),
    source: await updateSource(),
    onChange: (status) => window?.webContents.send('update:status', status),
  });
  // Sin instalar, el programa es el de Electron: no hay qué iniciar con el sistema.
  const autostart = app.isPackaged ? createAutostart(app, process.execPath, onMac) : null;
  registerIpc({
    origin: ORIGIN, store, shortcuts, downloader, updates, autostart, choosePackFile, ignoreMenu, sendLinkProgress, showWindow,
  });
  const hidden = startsHidden({
    argv: process.argv,
    startHidden: store.state.settings.startHidden,
    openedAtLogin: onMac && app.getLoginItemSettings().wasOpenedAtLogin,
  });
  createWindow({ onHide: createTray(store, autostart), hidden });
  if (process.argv.includes(NO_UPDATE_CHECK)) return;
  // Escondida puede quedar abierta por días. Si no hay internet, no molesta: se vuelve a fijar mañana.
  const look = () => updates.check().catch(() => {});
  look();
  setInterval(look, DAY);
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', showWindow);
  // Clic en el ícono del Dock, en Mac.
  app.on('activate', showWindow);
  app.on('before-quit', () => {
    quitting = true;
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
