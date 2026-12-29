import fs from 'node:fs';
import path from 'node:path';
import { saveVerified } from './download.js';

const LATEST = 'https://api.github.com/repos/gbordenabe/botonera/releases/latest';
const MAC_FILE = 'Botonera-Mac.dmg';

/** Si la versión `a` es posterior a la `b`. */
export function isNewer(a, b) {
  const [left, right] = [a, b].map((version) => version.split('.').map(Number));
  const index = left.findIndex((number, position) => number !== right[position]);
  return index !== -1 && left[index] > right[index];
}

/**
 * Busca y trae versiones nuevas de Botonera. Nada se baja ni se instala sin que lo pidan, porque
 * reiniciar la app corta la voz.
 *
 * `source` es de dónde salen (windowsSource o macSource), o null si la app no está instalada.
 * `onChange` recibe el estado cada vez que cambia. `step` es 'idle', 'available', 'downloading' o 'ready'.
 */
export function createUpdates({ current, source, onChange }) {
  let status = { current, next: null, step: 'idle', percent: null, automatic: source?.automatic ?? true };

  function change(patch) {
    const next = { ...status, ...patch };
    if (Object.keys(patch).every((key) => status[key] === next[key])) return;
    status = next;
    onChange(status);
  }
  const isBusy = () => status.step === 'downloading' || status.step === 'ready';

  async function install() {
    if (status.step === 'ready') await source.install();
  }

  return {
    status: () => status,
    install,

    async check() {
      if (!source) throw new Error('Las actualizaciones solo andan con Botonera instalada.');
      if (isBusy()) return status;
      let next;
      try {
        next = await source.latest();
      } catch (cause) {
        throw new Error('No pude fijarme si hay una versión nueva. Fijate si hay internet y probá de nuevo.', { cause });
      }
      // Mientras contestaba se pudo empezar a bajar.
      if (!isBusy()) change({ next, step: next ? 'available' : 'idle' });
      return status;
    },

    /** Baja la versión nueva. En Windows además la instala; en Mac falta un paso a mano y espera a install(). */
    async start() {
      if (status.step !== 'available') return;
      change({ step: 'downloading' });
      try {
        await source.download((percent) => change({ percent }));
      } catch (cause) {
        change({ step: 'available', percent: null });
        const detail = cause.message.split('\n')[0].slice(0, 120);
        throw new Error(`No pude bajar la ${status.next}. Fijate si hay internet y probá de nuevo. Detalle: ${detail}`, { cause });
      }
      change({ step: 'ready', percent: null });
      if (source.automatic) await install();
    },
  };
}

/** Windows: `updater` es el de electron-updater, que comprueba lo que baja y sabe instalarlo solo. */
export function windowsSource(updater) {
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.logger = null;
  // Cada error ya vuelve en la llamada que falló. Sin nadie que lo atienda, este aviso cerraría la app.
  updater.on('error', () => {});
  return {
    automatic: true,
    async latest() {
      const result = await updater.checkForUpdates();
      return result?.isUpdateAvailable ? result.updateInfo.version : null;
    },
    async download(onPercent) {
      const tell = ({ percent }) => onPercent(Math.round(percent));
      updater.on('download-progress', tell);
      try {
        await updater.downloadUpdate();
      } finally {
        updater.off('download-progress', tell);
      }
    },
    // Sin mostrar el instalador, y que después se vuelva a abrir.
    install: () => updater.quitAndInstall(true, true),
  };
}

/**
 * Mac: macOS solo deja que se actualicen solas las apps firmadas con una cuenta paga de Apple. Se baja
 * el .dmg a `dir`, se abre y se cierra la app: falta arrastrarla a Aplicaciones.
 */
export function macSource({ fetch = globalThis.fetch, current, dir, openPath, quit }) {
  let found = null;
  const file = () => path.join(dir, `Botonera-${found.version}.dmg`);
  const clean = () => fs.rmSync(dir, { recursive: true, force: true });
  try {
    // El de la vez anterior ya se usó.
    clean();
  } catch {
    // Se borra la próxima.
  }

  async function request(url, ms) {
    const response = await fetch(url, { signal: AbortSignal.timeout(ms) });
    if (!response.ok) throw new Error(`GitHub contestó ${response.status}`);
    return response;
  }

  return {
    automatic: false,
    async latest() {
      const { tag_name: tag, assets } = await (await request(LATEST, 15_000)).json();
      const version = /^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1];
      const asset = assets.find(({ name }) => name === MAC_FILE);
      if (!version || !asset) throw new Error('GitHub no dijo cuál es la última versión');
      if (!isNewer(version, current)) return null;
      found = { version, url: asset.browser_download_url, sha256: asset.digest?.replace(/^sha256:/, '') };
      return version;
    },
    async download(onPercent) {
      clean();
      fs.mkdirSync(dir, { recursive: true });
      try {
        await saveVerified(await request(found.url, 30 * 60_000), file(), { sha256: found.sha256, onPercent });
      } catch (error) {
        fs.rmSync(file(), { force: true });
        throw error;
      }
    },
    async install() {
      const problem = await openPath(file());
      if (problem) throw new Error(`No pude abrir la versión nueva. Detalle: ${problem}`);
      quit();
    },
  };
}
