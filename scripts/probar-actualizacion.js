/**
 * Prueba en Windows la actualización entera: arma dos versiones de una «Botonera Prueba», instala la
 * vieja, toca Actualizar y comprueba que quede la nueva, abierta y con los mismos datos. También que
 * arranque escondida con Windows y que al desinstalarla no quede nada.
 *
 * Usa otro nombre, otra carpeta y otros datos: no toca la Botonera instalada ni sus sonidos.
 */
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { promisify } from 'node:util';
import { _electron as electron } from 'playwright-core';
import { AT_LOGIN } from '../src/main/tray.js';
import { defaultSettings } from '../src/main/validate.js';
import { closeSettings, openSettings } from '../test/e2e/helpers.js';

const NAME = 'Botonera Prueba';
const RUN_KEY = String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`;
const INSTALLER = 'Botonera-Instalador.exe';
const { version: OLD, build } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const NEW = '99.0.0';

const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'botonera-actualizar-')));
const installed = path.join(work, 'instalada', NAME);
const exe = path.join(installed, `${NAME}.exe`);
const profile = path.join(process.env.APPDATA, NAME);
const updaterCache = path.join(process.env.LOCALAPPDATA, 'botonera-prueba-updater');

const powershell = (script) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
  encoding: 'utf8', stdio: 'pipe', env: { ...process.env, BOTONERA_CARPETA: installed, BOTONERA_PROGRAMA: exe },
}).trim();
const OURS = 'Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($env:BOTONERA_CARPETA) }';
/** Cuántos procesos de la app de prueba hay, y si alguno muestra una ventana. */
const running = () => JSON.parse(powershell(
  `$p = @(${OURS}); @{ count = $p.Count; visible = @($p | Where-Object { $_.MainWindowHandle -ne 0 }).Count -gt 0 } | ConvertTo-Json`,
));
// Insiste, porque mientras se cierran la app puede reponer uno auxiliar, que quedaría suelto unos 15 segundos.
const killOurs = () => powershell(`for ($i = 0; $i -lt 50; $i++) {
  $p = @(${OURS}); if (!$p) { break }
  $p | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 200
}; exit 0`);
// Windows la escribe con cuatro números: 1.7.0.0.
const versionOf = () => powershell('(Get-Item -LiteralPath $env:BOTONERA_PROGRAMA).VersionInfo.ProductVersion').split('.').slice(0, 3).join('.');

function autostartCommand() {
  try {
    const found = execFileSync('reg', ['query', RUN_KEY, '/v', `electron.app.${NAME}`], { encoding: 'utf8', stdio: 'pipe' });
    return /REG_SZ\s+(.+)/.exec(found)[1].trim();
  } catch {
    return null;
  }
}

async function until(problem, seconds, check) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(500)) {
    try {
      const value = await check();
      if (value) return value;
    } catch {
      // Todavía no se puede saber: la están reemplazando.
    }
  }
  throw new Error(problem);
}

/** Con el puerto ya elegido, porque la app lleva adentro la dirección de donde se actualiza. */
async function pack(version, port) {
  const cache = path.resolve('.cache');
  const output = path.join(work, `v${version}`);
  const config = path.join(work, `${version}.json`);
  fs.writeFileSync(config, JSON.stringify({
    ...build,
    appId: 'ar.botonera.prueba',
    productName: NAME,
    extraMetadata: { name: 'botonera-prueba', productName: NAME, version },
    directories: { output },
    // Así tarda menos, y no cambia lo que se prueba.
    compression: 'store',
    publish: { provider: 'generic', url: `http://127.0.0.1:${port}/v${NEW}/`, useMultipleRangeRequest: false },
  }));
  await promisify(execFile)(process.execPath, ['node_modules/electron-builder/cli.js', '--win', '--publish', 'never', '--config', config], {
    maxBuffer: 64 * 1024 * 1024,
    env: {
      ...process.env,
      electron_config_cache: path.join(cache, 'electron'),
      ELECTRON_BUILDER_CACHE: path.join(cache, 'electron-builder'),
      npm_config_cache: path.join(cache, 'npm'),
    },
  });
}

/** Sirve los dos armados como GitHub: cada versión en su carpeta, y por pedazos si se los piden. */
const served = { bytes: 0 };
const server = http.createServer((request, response) => {
  const file = path.join(work, path.normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname)));
  if (!file.startsWith(work) || !fs.existsSync(file)) return void response.writeHead(404).end();
  const { size } = fs.statSync(file);
  const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '') ?? [];
  const start = Number(from ?? 0);
  const end = to ? Number(to) : size - 1;
  const headers = { 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' };
  if (from) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  if (file.endsWith('.exe')) served.bytes += end - start + 1;
  response.writeHead(from ? 206 : 200, headers);
  fs.createReadStream(file, { start, end }).pipe(response);
});

/** Con la salida al cable apagada: si no, mandaría la voz a quien esté en una llamada. */
function writeProfile() {
  const id = randomUUID();
  fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(path.join(profile, 'botonera.json'), JSON.stringify({
    version: 1,
    activeBoardId: id,
    boards: [{ id, name: 'Tiene que quedar', sounds: [] }],
    settings: { ...defaultSettings(), cable: { id: 'none', label: '' }, monitorVolume: 0, stopShortcut: null, hideExplained: true },
  }));
}

function cleanUp() {
  killOurs();
  const uninstaller = path.join(installed, `Uninstall ${NAME}.exe`);
  if (!fs.existsSync(uninstaller)) return;
  // Se corre una copia, como hace Windows: cierra todo lo que esté abierto en la carpeta instalada.
  const copy = path.join(work, 'desinstalar.exe');
  fs.copyFileSync(uninstaller, copy);
  // Con _?= no vuelve hasta que termina.
  execFileSync(copy, ['/S', `_?=${installed}`], { windowsVerbatimArguments: true });
}

async function test() {
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.address();
  console.log(`Armando la ${OLD} y la ${NEW} de prueba…`);
  await Promise.all([pack(OLD, port), pack(NEW, port)]);

  writeProfile();
  execFileSync(path.join(work, `v${OLD}`, INSTALLER), ['/S', `/D=${installed}`], { windowsVerbatimArguments: true });
  assert.equal(versionOf(), OLD);
  console.log(`✔ se instala la ${OLD}`);

  // Escondida, para no ponerse adelante de lo que se esté haciendo.
  const app = await electron.launch({ executablePath: exe, args: [AT_LOGIN] });
  const page = await app.firstWindow();
  await page.waitForSelector('html[data-ready]');
  await page.locator('.notice', { hasText: `Hay una versión nueva: ${NEW}` }).waitFor();
  console.log('✔ al abrirse avisa sola que hay una versión nueva');

  assert.equal(autostartCommand(), null);
  await openSettings(page, 'Arranque');
  await page.click('#startup-panel [name=system]');
  await until('No quedó anotada para iniciarse con Windows', 10, autostartCommand);
  await closeSettings(page);

  const closed = new Promise((resolve) => { app.process().once('exit', resolve); });
  await page.locator('.notice').getByText('Actualizar', { exact: true }).click();
  await Promise.race([closed, wait(120_000).then(() => { throw new Error('No se cerró para actualizarse'); })]);
  await until('No quedó la versión nueva', 90, () => versionOf() === NEW);
  await until('No se volvió a abrir', 60, () => running().visible);
  console.log(`✔ se actualiza a la ${NEW} y se vuelve a abrir sola`);
  const { size } = fs.statSync(path.join(work, `v${NEW}`, INSTALLER));
  console.log(`  bajó ${(served.bytes / 1e6).toFixed(1)} MB de ${(size / 1e6).toFixed(1)}`);

  const { boards } = JSON.parse(fs.readFileSync(path.join(profile, 'botonera.json'), 'utf8'));
  assert.deepEqual(boards.map((board) => board.name), ['Tiene que quedar']);
  console.log('✔ los datos quedan');

  const command = autostartCommand();
  assert.ok(command?.includes(AT_LOGIN), `arranque con Windows después de actualizar: ${command}`);
  killOurs();
  await until('No se cerró', 15, () => running().count === 0);
  // Tal cual lo corre Windows al iniciar la sesión.
  spawn(command, { shell: true, windowsHide: true, stdio: 'ignore', detached: true }).unref();
  await until('No arrancó con el comando que corre Windows', 30, () => running().count > 2);
  await wait(4000);
  assert.deepEqual([running().count > 2, running().visible], [true, false]);
  console.log('✔ arranca escondida con Windows');

  cleanUp();
  assert.equal(autostartCommand(), null, 'al desinstalarla tiene que dejar de arrancar con Windows');
  assert.equal(fs.existsSync(exe), false);
  console.log('✔ al desinstalarla no queda nada');
}

try {
  assert.equal(process.platform, 'win32', 'Esta prueba es solo para Windows.');
  await test();
} finally {
  server.close();
  server.closeAllConnections();
  try {
    cleanUp();
  } finally {
    for (const folder of [work, profile, updaterCache]) fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
}
