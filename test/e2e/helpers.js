import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright-core';
import { AT_LOGIN } from '../../src/main/tray.js';
import { defaultSettings } from '../../src/main/validate.js';
import { encodeWav } from '../../src/renderer/wav.js';

export const ROOT = path.join(import.meta.dirname, '..', '..');
export const fixture = (name) => path.join(import.meta.dirname, 'fixtures', name);
export const FIXTURES = ['bocina.wav', 'risas.mp3', 'grillo.ogg', 'gol.m4a', 'aplausos.flac'];

const cleanups = new WeakMap();

/** Limpieza en orden inverso: Windows no deja borrar un perfil con la app todavía abierta. */
function onEnd(t, action) {
  if (!cleanups.has(t)) {
    cleanups.set(t, []);
    t.after(async () => {
      for (const cleanup of cleanups.get(t).reverse()) await cleanup();
    });
  }
  cleanups.get(t).push(action);
}

export function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'botonera-e2e-'));
  onEnd(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
}

/**
 * Perfil nuevo, con el monitor bajito y la salida al cable apagada: si no, las pruebas mandarían
 * sonidos y voz a quien esté en una llamada. `cable: null` la deja en automático. Los sonidos van más
 * fuertes que de fábrica, para poder medirlos.
 */
export function newProfile(t, settings = {}) {
  const dir = tempDir(t);
  const id = randomUUID();
  const state = {
    version: 1,
    activeBoardId: id,
    boards: [{ id, name: 'Mi tablero', sounds: [] }],
    settings: { ...defaultSettings(), soundsVolume: 0.8, monitorVolume: 0.03, cable: { id: 'none', label: '' }, ...settings },
  };
  fs.writeFileSync(path.join(dir, 'botonera.json'), JSON.stringify(state));
  return dir;
}

export const savedState = (profile) => JSON.parse(fs.readFileSync(path.join(profile, 'botonera.json'), 'utf8'));

/**
 * Muestra la ventana, que arrancó escondida, transparente y sin foco. Si se viera, cada prueba taparía lo
 * que se esté haciendo, y lo que se escriba en otro programa terminaría en la prueba. Sacarla de la
 * pantalla no sirve: Windows le quita el marco, y por dentro mide más que la de verdad.
 */
const setAside = (app) => app.evaluate(({ BrowserWindow, Tray }) => {
  const [window] = BrowserWindow.getAllWindows();
  window.setOpacity(0);
  window.setIgnoreMouseEvents(true);
  // Si no, al cerrar o minimizar otra ventana, Windows puede pasarle el foco a esta.
  window.setFocusable(false);
  window.show = () => window.showInactive();
  window.focus = () => {};
  Tray.prototype.displayBalloon = () => {};
  window.show();
});

/**
 * Abre la app real. `init` corre en la página antes que la app, para simular dispositivos.
 * `patience` son los ms que espera la ventana: en Mac no aparece hasta que se contesta el permiso.
 * `inView` la muestra como a cualquiera. En Mac va siempre así.
 */
export async function launch(t, profile, {
  args = [], executablePath = process.env.BOTONERA_EXE, init, patience = 30000, inView = process.platform !== 'win32',
} = {}) {
  // La que pide arrancar escondida se queda así.
  const aside = !inView && !args.includes(AT_LOGIN);
  const app = await electron.launch({
    executablePath,
    args: [
      ...(executablePath ? [] : [ROOT]), `--user-data-dir=${profile}`, '--sin-buscar-actualizaciones', ...args, ...(aside ? [AT_LOGIN] : []),
    ],
    cwd: ROOT,
  });
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    await app.close();
  };
  onEnd(t, close);
  const page = await app.firstWindow({ timeout: patience });
  if (aside) await setAside(app);
  // El mouse de verdad, si pasa por encima, suelta el botón que la prueba tiene apretado.
  await app.evaluate(({ BrowserWindow }) => {
    const [window] = BrowserWindow.getAllWindows();
    window.setIgnoreMouseEvents(true);
    globalThis.crash = new Promise((resolve) => {
      window.webContents.once('render-process-gone', (_, details) => resolve(details));
    });
  });
  page.on('crash', async () => {
    const details = await app.evaluate(() => globalThis.crash).catch((error) => error.message);
    t.diagnostic(`Se cayó la interfaz: ${JSON.stringify(details)}`);
  });
  page.setDefaultTimeout(6000);
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text());
  });
  if (init) {
    await page.addInitScript(init);
    await page.reload();
  }
  await page.waitForSelector('html[data-ready]', { timeout: 15000 });
  return { app, page, problems, close };
}

/** Abre Ajustes en esa sección, que devuelve. Si ya está abierto, pasa a esa. */
export async function openSettings(page, section) {
  if (!(await page.locator('#settings-dialog[open]').count())) await page.click('#settings');
  await page.locator('#settings-dialog nav').getByRole('button', { name: section, exact: true }).click();
  return page.locator('#settings-dialog section:visible');
}

export const closeSettings = (page) => page.click('#settings-dialog [data-cancel]');

/** Hace `action` con esa sección de Ajustes abierta, y lo cierra. */
export async function inSettings(page, section, action) {
  const result = await action(await openSettings(page, section));
  await closeSettings(page);
  return result;
}

/** Elige algo de un menú: el de «Agregar sonidos», o el del tablero. */
export async function pickAdd(page, item) {
  await page.click('#add-sounds');
  await page.click(item);
}
export async function pickBoard(page, item) {
  await page.click('#board-more');
  await page.click(item);
}

/** Elige un dispositivo en Ajustes. */
export const chooseDevice = (page, selector, option) => inSettings(page, 'Audio', () => page.selectOption(selector, option));

/**
 * Para las pruebas que miden cuánto dura algo. Si la salida por defecto de esta computadora es el
 * cable, la app enmudece el monitor, y sin una salida real el reloj del audio es impreciso.
 */
export async function useRealMonitor(page) {
  await page.waitForFunction(() => document.querySelector('#monitor-select').options.length > 0);
  if (!/por defecto del sistema quedó en el cable/.test(await page.textContent('#notices'))) return;
  await chooseDevice(page, '#monitor-select', { index: 1 });
  await page.waitForFunction(() => !/monitor/.test(document.querySelector('#notices').textContent));
}

/** Agrega sonidos enteros. Si es uno solo se abre el editor, y se guarda como viene. */
export async function addFiles(page, files) {
  const before = await page.locator('.pad').count();
  await page.setInputFiles('#file-input', files);
  if (files.length === 1) {
    await page.waitForSelector('#trim-dialog[open]', { timeout: 15000 });
    await page.click('#trim-dialog button[value=ok]');
  }
  await waitForPads(page, before + files.length);
}

export const waitForPads = (page, count) => page.waitForFunction(
  (expected) => document.querySelectorAll('.pad').length === expected, count, { timeout: 15000 },
);

export async function newBoard(page, name) {
  await page.click('#new-board');
  await page.fill('#name-dialog input', name);
  await page.keyboard.press('Enter');
  await page.waitForFunction((expected) => document.querySelector('#board-name').textContent === expected, name);
}

export const pad = (page, name) => page.locator('.pad').filter({ has: page.locator('.pad-name', { hasText: name }) });
/**
 * Espera a que no suene nada. Sin cable, el reloj de la salida muda puede ir a un tercio, y su medidor
 * tarda en bajar aunque el monitor ya esté callado. El límite es menor a lo que dura la bocina.
 */
export const waitQuiet = (page) => page.waitForFunction(() => ['#sounds-meter', '#monitor-meter']
  .every((id) => Number(document.querySelector(id).style.getPropertyValue('--level')) === 0), null, { timeout: 1500 });

export const meter = (page, id) => page.locator(id).evaluate((node) => Number(node.style.getPropertyValue('--level')));

/** Espera a que un medidor se mueva. En una computadora lenta puede tardar más que un tiempo fijo. */
export const waitMeter = (page, id, problem = `${id} no se mueve`) => page.waitForFunction(
  (selector) => Number(document.querySelector(selector).style.getPropertyValue('--level')) > 0.3, id, { timeout: 1500 },
).catch((error) => {
  throw new Error(problem, { cause: error });
});

/**
 * Un audio de `minutes` minutos como los que entrega YouTube, en fragmentos. Son los diez primeros de
 * «fragmentado.m4a» repetidos: en cada segundo suena un tono distinto. Devuelve cada cuánto se repite.
 */
export function writeLongVideo(file, minutes) {
  const source = fs.readFileSync(fixture('fragmentado.m4a'));
  const boxes = [];
  for (let at = 0; at < source.length; at += source.readUInt32BE(at)) {
    boxes.push({ type: source.toString('latin1', at + 4, at + 8), bytes: source.subarray(at, at + source.readUInt32BE(at)) });
  }
  const scale = () => {
    const at = source.indexOf('mdhd') + 4;
    return source.readUInt32BE(at + (source[at] === 1 ? 20 : 12));
  };
  /** Dónde dice el fragmento cuándo empieza. */
  const startAt = (moof) => moof.indexOf('tfdt') + 8;
  const long = (moof) => moof[startAt(moof) - 4] === 1;
  const read = (moof) => (long(moof) ? Number(moof.readBigUInt64BE(startAt(moof))) : moof.readUInt32BE(startAt(moof)));
  const moofs = boxes.filter(({ type }) => type === 'moof').map(({ bytes }) => bytes);
  const datas = boxes.filter(({ type }) => type === 'mdat').map(({ bytes }) => bytes);
  const period = read(moofs[10]);
  const pieces = boxes.filter(({ type }) => type === 'ftyp' || type === 'moov').map(({ bytes }) => bytes);
  for (let start = 0; start < minutes * 60 * scale(); start += period) {
    for (let i = 0; i < 10; i += 1) {
      const moof = Buffer.from(moofs[i]);
      if (long(moof)) moof.writeBigUInt64BE(BigInt(read(moof) + start), startAt(moof));
      else moof.writeUInt32BE(read(moof) + start, startAt(moof));
      pieces.push(moof, datas[i]);
    }
  }
  fs.writeFileSync(file, Buffer.concat(pieces));
  return period / scale();
}

/** El tono de medio segundo de un WAV de 16 bits, en hertz, desde el segundo `from`. */
export function hertzAt(wav, from) {
  const [channels, rate] = [wav.readUInt16LE(22), wav.readUInt32LE(24)];
  const at = (i) => wav.readInt16LE(44 + (Math.round(from * rate) + i) * channels * 2);
  let crossings = 0;
  for (let i = 1; i < rate / 2; i += 1) if (at(i - 1) < 0 && at(i) >= 0) crossings += 1;
  return crossings * 2;
}

/** Señal distinta en cada instante: permite saber de dónde salió un tramo. */
export const sampleAt = (frame) => 0.5 * Math.sin((2 * Math.PI * (200 + Math.floor(frame / 48000) * 25) * frame) / 48000);

export function writeLongWav(file, seconds) {
  const samples = Float32Array.from({ length: Math.round(seconds * 48000) },(_, frame) => sampleAt(frame));
  fs.writeFileSync(file, new Uint8Array(encodeWav([samples, samples], 48000)));
}
