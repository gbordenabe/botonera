import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const RELEASES = 'https://github.com/yt-dlp/yt-dlp/releases';
const VERSION = String.raw`\d{4}\.\d{2}\.\d{2}(?:\.\d+)?`;
const CHECK_EVERY = 24 * 60 * 60 * 1000;
const LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES']);

/** El programa contestó con un error. `output` es lo que dijo. */
export class YtdlpError extends Error {
  constructor(output) {
    super('yt-dlp falló');
    this.output = output;
  }
}

/** Frena el programa y los procesos que haya abierto: yt-dlp se abre a sí mismo al arrancar. */
function killTree(child) {
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 5000 });
    } else process.kill(-child.pid, 'SIGKILL');
  } catch {
    // Ya había terminado.
    child.kill('SIGKILL');
  }
}

/** El antivirus suele tomar un instante lo recién descargado. */
async function rename(from, to) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fs.rename(from, to);
    } catch (error) {
      if (attempt === 20 || !LOCKED.has(error.code)) throw error;
      await wait(100);
    }
  }
}

/**
 * yt-dlp, el programa que saca el audio de un link. No viene en el instalador, porque las páginas
 * cambian seguido y una versión vieja deja de andar: se baja la primera vez de su página oficial, a
 * `dir`, y se mantiene al día solo.
 *
 * `runtime` es con qué corre el JavaScript de YouTube: la propia app, que sabe hacer de Node.
 */
export function createYtdlp({
  dir, platform = process.platform, fetch = globalThis.fetch, runtime = process.execPath,
  launch = (file) => ({ command: file, args: [] }),
}) {
  const asset = platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp.exe';
  const suffix = platform === 'darwin' ? '' : '.exe';
  const pattern = new RegExp(`^yt-dlp-(${VERSION})${suffix.replace('.', '\\.')}$`);
  const fileOf = (version) => path.join(dir, `yt-dlp-${version}${suffix}`);

  /** La fecha del archivo es la última vez que se supo que era la versión más nueva. */
  async function installed() {
    const names = await fs.readdir(dir).catch(() => []);
    const version = names.map((name) => pattern.exec(name)?.[1]).filter(Boolean).sort().at(-1);
    if (!version) return null;
    return { version, file: fileOf(version), checked: (await fs.stat(fileOf(version))).mtimeMs };
  }

  async function request(url, { signal, ms, method = 'GET' }) {
    const response = await fetch(url, { method, signal: AbortSignal.any([signal, AbortSignal.timeout(ms)]) });
    if (!response.ok) throw new Error(`GitHub contestó ${response.status}`);
    return response;
  }

  async function latestVersion(signal) {
    const { url } = await request(`${RELEASES}/latest`, { signal, ms: 10_000, method: 'HEAD' });
    const version = new RegExp(`/tag/(${VERSION})$`).exec(url)?.[1];
    if (!version) throw new Error('GitHub no dijo cuál es la última versión');
    return version;
  }

  /** Lo baja, comprueba que sea el que publicaron sus autores y recién ahí lo deja en su lugar. */
  async function install(version, signal, onInstall) {
    const from = `${RELEASES}/download/${version}`;
    const temporary = path.join(dir, 'descarga.tmp');
    await fs.mkdir(dir, { recursive: true });
    try {
      const sums = await (await request(`${from}/SHA2-256SUMS`, { signal, ms: 20_000 })).text();
      const expected = sums.split('\n').map((line) => line.trim().split(/\s+\*?/)).find(([, name]) => name === asset)?.[0];
      const response = await request(`${from}/${asset}`, { signal, ms: 10 * 60_000 });
      const total = Number(response.headers.get('Content-Length'));
      const hash = createHash('sha256');
      const file = await fs.open(temporary, 'w', 0o755);
      try {
        let done = 0;
        for await (const chunk of response.body) {
          hash.update(chunk);
          await file.writeFile(chunk);
          done += chunk.byteLength;
          if (total) onInstall(Math.round((done / total) * 100));
          signal.throwIfAborted();
        }
      } finally {
        await file.close();
      }
      if (hash.digest('hex') !== expected) throw new Error('lo que bajó no coincide con el original');
      await rename(temporary, fileOf(version));
    } finally {
      await fs.rm(temporary, { force: true, maxRetries: 5, retryDelay: 100 });
    }
    const old = (await fs.readdir(dir)).filter((name) => pattern.test(name) && path.join(dir, name) !== fileOf(version));
    // Si justo está en uso, se borra con la próxima versión.
    await Promise.all(old.map((name) => fs.rm(path.join(dir, name), { force: true }).catch(() => {})));
  }

  /** Instala la última versión si no está. Devuelve si hubo que hacerlo. */
  async function update({ signal = new AbortController().signal, onInstall = () => {} } = {}) {
    const current = await installed();
    try {
      const version = await latestVersion(signal);
      if (version === current?.version) {
        await fs.utimes(current.file, new Date(), new Date());
        return false;
      }
      await install(version, signal, onInstall);
      return true;
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      if (current) return false;
      const detail = error.name === 'TypeError' || error.name === 'TimeoutError' ? 'Fijate si hay internet.' : `Detalle: ${error.message}.`;
      throw new Error(`No pude bajar el descargador. ${detail}`, { cause: error });
    }
  }

  function start(file, args, { signal, onLine, cwd }) {
    return new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const { command, args: first } = launch(file);
      const options = ['--ignore-config', '--no-plugin-dirs', '--no-js-runtimes', '--js-runtimes', `node:${runtime}`,
        '--cache-dir', path.join(dir, 'cache')];
      const child = spawn(command, [...first, ...options, ...args], {
        cwd,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        // En Mac, un grupo propio permite frenar también a los procesos que abra.
        detached: process.platform !== 'win32',
      });
      let stdout = '';
      let stderr = '';
      let pending = '';
      child.stdout.setEncoding('utf8').on('data', (chunk) => {
        stdout += chunk;
        const lines = (pending + chunk).split(/\r?\n/);
        pending = lines.pop();
        lines.forEach(onLine);
      });
      child.stderr.setEncoding('utf8').on('data', (chunk) => {
        stderr += chunk;
      });
      const stop = () => killTree(child);
      signal.addEventListener('abort', stop, { once: true });
      const finish = (action) => (value) => {
        signal.removeEventListener('abort', stop);
        action(value);
      };
      child.on('error', finish((cause) => {
        reject(new Error('La computadora no dejó abrir el descargador. Puede ser el antivirus.', { cause }));
      }));
      child.on('close', finish((code) => {
        if (signal.aborted) reject(signal.reason);
        else if (code === 0) resolve(stdout);
        else reject(new YtdlpError(stderr));
      }));
    });
  }

  return {
    update,

    /**
     * Corre el programa y devuelve lo que contestó. Si hace falta lo baja o lo actualiza antes, y
     * avisa el avance con `onInstall(porcentaje)`. `onLine` recibe cada línea mientras trabaja, y `cwd`
     * es la carpeta donde deja los archivos.
     */
    async run(args, { signal = new AbortController().signal, onInstall = () => {}, onLine = () => {}, cwd } = {}) {
      const current = await installed();
      if (!current || Date.now() - current.checked > CHECK_EVERY) await update({ signal, onInstall });
      return start((await installed()).file, args, { signal, onLine, cwd });
    },
  };
}
