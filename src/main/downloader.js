import { rmSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { EXTENSIONS, MAX_DOWNLOAD_BYTES, MAX_IMPORT_BYTES, MAX_IMPORT_SECONDS } from '../shared/limits.js';
import { toLink } from '../shared/link.js';
import { YtdlpError } from './ytdlp.js';

const INFO = 'info.json';
/**
 * El audio solo, si está en un formato que se lee sin convertir. Si no, el video entero, del que
 * después queda el sonido. Lo que TikTok ofrece como «audio» es la canción de fondo, no lo que se oye.
 */
const FORMAT = [
  'ba[ext=m4a][format_id!=audio][protocol^=http]', 'ba[ext=webm][protocol^=http]',
  'b[protocol^=http]', 'b', 'ba[protocol^=http]', 'ba', 'b*',
].join('/');

// En orden: la primera que coincide es la que vale.
const REASONS = [
  [/not a bot|error 429|too many requests/i, 'La página frenó la descarga porque le pareció automática. No es por el video: probá más tarde o con otra conexión.'],
  [/your age|age[- ]restricted|inappropriate/i, 'El video tiene restricción de edad, y no se puede traer. Reproducilo en tu navegador y usá Grabar.'],
  [/private|members[- ]only|join this channel|log ?in|sign in|--cookies|not authorized|followers/i, 'El video no es público: la página pide iniciar sesión para verlo.'],
  [/in your country|geo[- ]?restrict|your location/i, 'El video no está disponible en tu país.'],
  [/will begin|premieres/i, 'Todavía no empezó. Probá cuando esté publicado.'],
  [/drm/i, 'El video está protegido contra copias.'],
  [/unsupported url|no suitable extractor|not a valid url/i, 'No conozco esa página, o el link no es de un video.'],
  [/requested format is not available|no video formats/i, 'Ese video no tiene sonido que pueda traer.'],
  [/unavailable|not available|removed|deleted|terminated|error 404|does not exist|no video/i, 'El video no está disponible, o el link no tiene ninguno.'],
  [/getaddrinfo|failed to resolve|timed out|unable to connect|unreachable|connection/i, 'No pude conectarme con la página. Fijate si hay internet.'],
];

const errorsIn = (output) => output.split(/\r?\n/).filter((line) => line.startsWith('ERROR:'));

/** El motivo de una falla de yt-dlp, para mostrar, o null si no es una conocida. */
export function explain(output) {
  const errors = errorsIn(output).join('\n');
  return REASONS.find(([pattern]) => pattern.test(errors))?.[1] ?? null;
}

function unknownReason(output) {
  const detail = errorsIn(output).at(-1)?.replace(/^ERROR:\s*(\[[^\]]*\]\s*[^\s:]+:\s*)?/, '').split(/; please report| \(caused by/)[0].slice(0, 160);
  return `No pude traer el audio. Puede que la página haya cambiado: probá más tarde.${detail ? ` Detalle: ${detail}.` : ''}`;
}

/**
 * Trae el audio de un link público, en dos pasos: `inspect` averigua qué es y `download` lo baja. Hay
 * un link a la vez: empezar otro cancela el anterior. `temp` es una carpeta solo para esto.
 *
 * `onProgress` recibe { step, percent }: 'program' es yt-dlp bajándose, 'data' la consulta y 'audio' el
 * audio. `percent` es null cuando no se sabe.
 */
export function createDownloader({ ytdlp, temp }) {
  let job = null;
  let lastId = 0;

  function cleanNow() {
    try {
      rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // Lo está usando otro programa: se borra con el próximo link o al volver a abrir la app.
    }
  }
  cleanNow();

  const clean =() => fs.rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });

  async function stop(old) {
    old?.stop.abort(new Error('Cancelado'));
    await old?.running;
  }

  /** Hace `action` como parte del trabajo `mine`, para que cancelarlo pueda esperar a que termine. */
  function work(mine, action) {
    const result = action();
    mine.running = result.catch(() => {});
    return result;
  }

  /** Si falla por algo desconocido, puede ser que la página haya cambiado: prueba con la última versión. */
  async function ask(args, mine, onProgress, onLine = () => {}) {
    const options = {
      signal: mine.stop.signal, cwd: temp, onLine, onInstall: (percent) => onProgress({ step: 'program', percent }),
    };
    for (let updated = false; ; updated = true) {
      try {
        return await ytdlp.run(args, options);
      } catch (error) {
        if (!(error instanceof YtdlpError)) throw error;
        const reason = explain(error.output);
        if (reason) throw new Error(reason);
        if (updated || !(await ytdlp.update(options))) throw new Error(unknownReason(error.output));
      }
    }
  }

  /** Lo que bajó yt-dlp. De lo que dura más de 20 minutos se lee un pedazo, así que puede pesar más. */
  async function findAudio({ duration }) {
    const name = (await fs.readdir(temp)).find((file) => /^audio\.\w+$/.test(file));
    const file = name && path.join(temp, name);
    if (!file || (!(duration > MAX_IMPORT_SECONDS) && (await fs.stat(file)).size > MAX_IMPORT_BYTES)) {
      throw new Error('Pesa demasiado para traerlo.');
    }
    const ext = path.extname(name).slice(1).toLowerCase();
    return { file, ext, convert: !EXTENSIONS.includes(ext) };
  }

  return {
    /**
     * Qué hay en el link: { id, title, duration, start, video }, con los tiempos en segundos. `video` lo
     * reconoce aunque se llegue por otro link. Lo que no se sabe es null.
     */
    async inspect(link, onProgress = () => {}) {
      const mine = { stop: new AbortController(), running: null, info: null, link: null };
      const previous = job;
      job = mine;
      return work(mine, async () => {
        await stop(previous);
        mine.stop.signal.throwIfAborted();
        await clean();
        await fs.mkdir(temp, { recursive: true });
        onProgress({ step: 'data', percent: null });
        let video = JSON.parse(await ask(['--no-playlist', '--playlist-items', '1', '-J', '--', link], mine, (progress) => {
          onProgress(progress);
          if (progress.percent === 100) onProgress({ step: 'data', percent: null });
        }));
        // Una lista trae sus videos adentro, y un canal, listas adentro de listas. Su link no es el del
        // video: mañana puede traer otro.
        const isList = Boolean(video?.entries);
        while (video?.entries) [video] = video.entries;
        if (!video) throw new Error('No encontré ningún video en ese link.');
        if (video.is_live) throw new Error('Está en vivo. Reproducilo y usá Grabar, o probá cuando termine y quede publicado.');
        if (video.formats?.every(({ acodec }) => acodec === 'none')) throw new Error('Ese video no tiene sonido.');
        await fs.writeFile(path.join(temp, INFO), JSON.stringify(video));
        const known = (value) => (Number.isFinite(value) ? value : null);
        lastId += 1;
        mine.link = isList ? toLink(video.webpage_url ?? '') : link;
        mine.info = {
          id: lastId, title: video.title || 'Sin nombre', duration: known(video.duration), start: known(video.start_time),
          video: video.extractor_key && video.id ? `${video.extractor_key.toLowerCase()}:${video.id}` : null,
        };
        return mine.info;
      });
    },

    /**
     * Baja lo que encontró `inspect` y se lo entrega a `keep`, que tiene que mudar el archivo a otro lado:
     * { file, ext, convert, title, duration, link, video }. `convert` es que adentro puede haber un video.
     * Devuelve lo que devuelva `keep`.
     */
    async download(id, keep, onProgress = () => {}) {
      const mine = job;
      if (!mine?.info || mine.info.id !== id) throw new Error('Ese video ya no lo tengo. Pegá el link de nuevo.');
      return work(mine, async () => {
        onProgress({ step: 'audio', percent: null });
        await ask([
          '--load-info-json', INFO, '-f', FORMAT, '-S', 'res:720', '-o', 'audio.%(ext)s',
          // Sin esto, donde haya un ffmpeg instalado, yt-dlp rearma el archivo y ya no se puede cortar.
          '--fixup', 'never',
          '--max-filesize', String(MAX_DOWNLOAD_BYTES),
          '--newline', '--progress-delta', '0.2',
          '--progress-template', 'download:AVANCE %(progress.downloaded_bytes)s %(progress.total_bytes,progress.total_bytes_estimate)s',
        ], mine, onProgress, (line) => {
          const [, done, total] = /^AVANCE ([\d.]+) ([\d.]+)$/.exec(line) ?? [];
          if (total > 0) onProgress({ step: 'audio', percent: Math.min(Math.round((done / total) * 100), 100) });
        });
        const { title, duration, video } = mine.info;
        const kept = await keep({ ...await findAudio(mine.info), title, duration, link: mine.link, video });
        await clean();
        if (job === mine) job = null;
        return kept;
      });
    },

    /** Frena y borra lo que haya. */
    async cancel() {
      const current = job;
      job = null;
      await stop(current);
      if (!job) await clean();
    },

    /** Para cuando se cierra la app, que no espera: frena y borra en el momento. */
    dispose() {
      job?.stop.abort(new Error('Cancelado'));
      job = null;
      cleanNow();
    },
  };
}
