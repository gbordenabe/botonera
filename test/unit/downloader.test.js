import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDownloader, explain } from '../../src/main/downloader.js';
import { YtdlpError } from '../../src/main/ytdlp.js';

const FIXTURES = path.join(import.meta.dirname, '..', 'e2e', 'fixtures');
const LINK = 'https://youtu.be/abc';
const VIDEO = { title: 'Gol del Diego', duration: 40, start_time: null, is_live: false, formats: [{ acodec: 'none' }, { acodec: 'mp4a' }] };

/** Hace de yt-dlp: contesta `info` y «baja» el archivo `audio` de las pruebas como `as`. */
function setup(t, { info = VIDEO, audio = 'gol.m4a', as = 'audio.m4a', fails = [], updates = [], hang = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'botonera-links-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const temp = path.join(root, 'temporal');
  const calls = [];
  const ytdlp = {
    async run(args, { signal, onLine, cwd }) {
      calls.push(args);
      signal.throwIfAborted();
      if (hang) await new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); });
      if (fails.length) throw new YtdlpError(fails.shift());
      if (args.includes('-J')) return JSON.stringify(info);
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(cwd, 'info.json'), 'utf8')).title, 'Gol del Diego');
      onLine('AVANCE 50 200');
      onLine('otra cosa');
      onLine('AVANCE 200 200');
      if (as) fs.copyFileSync(path.join(FIXTURES, audio), path.join(cwd, as));
      return '';
    },
    update: async () => updates.shift() ?? false,
  };
  const downloader = createDownloader({ ytdlp, temp });
  /** Los dos pasos seguidos. */
  async function bring(from = 0, onProgress = undefined) {
    const { id } = await downloader.inspect(LINK, onProgress);
    return downloader.download(id, from, onProgress);
  }
  return { downloader, bring, temp, calls, files: () => (fs.existsSync(temp) ? fs.readdirSync(temp) : []) };
}

/** Lo que dice del video, sin el número que le pone para reconocerlo después. */
const describe = async (inspecting) => {
  const { id, ...rest } = await inspecting;
  assert.ok(Number.isInteger(id), String(id));
  return rest;
};

test('dice el título, cuánto dura y el momento que traía el link', async (t) => {
  const { downloader } = setup(t, { info: { ...VIDEO, start_time: 12 } });
  assert.deepEqual(await describe(downloader.inspect(LINK)), { title: 'Gol del Diego', duration: 40, start: 12 });
});

test('el link va separado de las opciones', async (t) => {
  const { downloader, calls } = setup(t);
  await downloader.inspect(LINK);
  assert.deepEqual(calls[0].slice(-2), ['--', LINK]);
});

test('entrega el audio tal cual, avisa el avance y no deja nada en el disco', async (t) => {
  const { bring, files } = setup(t, { info: { ...VIDEO, start_time: 12 } });
  const progress = [];
  const { bytes, ...rest } = await bring(0, (step) => progress.push(step));
  assert.deepEqual(rest, { ext: 'm4a', convert: false, at: 12 });
  assert.deepEqual(Buffer.from(bytes), fs.readFileSync(path.join(FIXTURES, 'gol.m4a')));
  assert.deepEqual(progress, [
    { step: 'data', percent: null }, { step: 'audio', percent: null }, { step: 'audio', percent: 25 }, { step: 'audio', percent: 100 },
  ]);
  assert.deepEqual(files(), []);
});

test('si vino un video, avisa que hay que quedarse solo con el sonido', async (t) => {
  const { bring } = setup(t, { as: 'audio.mp4' });
  const { ext, convert } = await bring();
  assert.deepEqual({ ext, convert }, { ext: 'mp4', convert: true });
});

const LONG = { info: { ...VIDEO, duration: 8000 }, audio: 'fragmentado.m4a' };

test('de un video de más de 20 minutos trae el pedazo desde el momento elegido', async (t) => {
  const { bring } = setup(t, LONG);
  const { bytes, at } = await bring(9);
  assert.ok(at >= 0 && at < 3, String(at));
  assert.ok(bytes.length < fs.statSync(path.join(FIXTURES, 'fragmentado.m4a')).size);
});

test('de un video largo se sacan varios pedazos con una sola descarga, y al terminar no queda nada', async (t) => {
  const { downloader, calls, files } = setup(t, LONG);
  const { id } = await downloader.inspect(LINK);
  const first = await downloader.download(id, 3);
  const second = await downloader.download(id, 13);
  assert.equal(calls.length, 2, 'una consulta y una descarga');
  assert.notDeepEqual(Buffer.from(first.bytes), Buffer.from(second.bytes));
  assert.deepEqual(Buffer.from((await downloader.download(id, 3)).bytes), Buffer.from(first.bytes));
  await downloader.cancel(id);
  assert.deepEqual(files(), []);
  await assert.rejects(downloader.download(id, 3), /ya no lo tengo/);
});

test('un link pedido en el medio no se mezcla con el anterior', async (t) => {
  const { downloader } = setup(t, LONG);
  const old = await downloader.inspect(LINK);
  await downloader.download(old.id, 3);
  const { id } = await downloader.inspect(LINK);
  await assert.rejects(downloader.download(old.id, 13), /ya no lo tengo/);
  await downloader.cancel(old.id);
  assert.ok((await downloader.download(id, 3)).bytes.length > 0, 'terminar con el viejo no cancela el nuevo');
});

test('si de un video largo no se puede traer un pedazo, lo dice', async (t) => {
  const { bring } = setup(t, { info: { ...VIDEO, duration: 8000 } });
  await assert.rejects(bring(), /más de 20 minutos/);
});

test('rechaza lo que está en vivo, lo que no tiene sonido y los links sin video', async (t) => {
  const inspect = (info) => setup(t, { info }).downloader.inspect(LINK);
  await assert.rejects(inspect({ ...VIDEO, is_live: true }), /en vivo/);
  await assert.rejects(inspect({ ...VIDEO, formats: [{ acodec: 'none' }] }), /no tiene sonido/);
  await assert.rejects(inspect(null), /ningún video/);
  await assert.rejects(inspect({ _type: 'playlist', entries: [] }), /ningún video/);
});

test('de una lista toma el primer video, y sin duración conocida sigue igual', async (t) => {
  const { downloader, bring } = setup(t, { info: { _type: 'playlist', entries: [{ ...VIDEO, duration: undefined }] } });
  assert.deepEqual(await describe(downloader.inspect(LINK)), { title: 'Gol del Diego', duration: null, start: null });
  assert.equal((await bring()).ext, 'm4a');
});

test('del link de un canal, que trae listas adentro de listas, también toma un solo video', async (t) => {
  const { downloader, bring } = setup(t, { info: { title: 'Canal', entries: [{ title: 'Videos', entries: [VIDEO, VIDEO] }] } });
  assert.equal((await downloader.inspect(LINK)).title, 'Gol del Diego');
  await bring();
});

test('si pesa demasiado, yt-dlp no lo baja y se avisa', async (t) => {
  const { bring } = setup(t, { as: null });
  await assert.rejects(bring(), /Pesa demasiado/);
});

test('ante un error desconocido actualiza el programa y prueba una vez más', async (t) => {
  const recovered = setup(t, { fails: ['ERROR: [youtube] abc: raro'], updates: [true] });
  assert.equal((await recovered.downloader.inspect(LINK)).title, 'Gol del Diego');

  const upToDate = setup(t, { fails: ['ERROR: [youtube] abc: raro; please report this issue on x'] });
  await assert.rejects(upToDate.downloader.inspect(LINK), /No pude traer el audio.*Detalle: raro\.$/);
  assert.equal(upToDate.calls.length, 1);
});

test('un error conocido se explica sin reintentar', async (t) => {
  const { downloader, calls } = setup(t, { fails: ['ERROR: [youtube] abc: Private video. Sign in'], updates: [true] });
  await assert.rejects(downloader.inspect(LINK), /no es público/);
  assert.equal(calls.length, 1);
});

test('cancelar corta lo que está haciendo y limpia', async (t) => {
  const { downloader, files } = setup(t, { hang: true });
  const inspecting = assert.rejects(downloader.inspect(LINK), /Cancelado/);
  await new Promise((resolve) => { setTimeout(resolve, 30); });
  await downloader.cancel();
  await inspecting;
  assert.deepEqual(files(), []);
  await assert.rejects(downloader.download(1, 0), /ya no lo tengo/);
});

test('un link nuevo reemplaza al anterior', async (t) => {
  const { downloader } = setup(t, { hang: true });
  const first = assert.rejects(downloader.inspect(LINK), /Cancelado/);
  const second = assert.rejects(downloader.inspect(LINK), /Cancelado/);
  await first;
  await downloader.cancel();
  await second;
});

test('al salir no queda nada a medias', async (t) => {
  const { downloader, files } = setup(t);
  await downloader.inspect(LINK);
  assert.deepEqual(files(), ['info.json']);
  downloader.dispose();
  assert.deepEqual(files(), []);
});

test('explica en castellano lo que contesta yt-dlp', () => {
  const cases = [
    ['WARNING: private\nERROR: [youtube] x: Sign in to confirm you’re not a bot. Use --cookies-from-browser', /automática/],
    ['ERROR: unable to download video data: HTTP Error 429: Too Many Requests', /automática/],
    ['ERROR: [youtube] x: Sign in to confirm your age. This video may be inappropriate', /edad/],
    ['ERROR: [youtube] x: Join this channel to get access to members-only content', /no es público/],
    ['ERROR: [Instagram] x: Requested content is not available, rate-limit reached or login required. Use --cookies', /no es público/],
    ['ERROR: [youtube] x: The uploader has not made this video available in your country', /tu país/],
    ['ERROR: [youtube] x: Premieres in 3 hours', /Todavía no empezó/],
    ['ERROR: [youtube] x: Video unavailable. This video has been removed by the uploader', /no está disponible/],
    ['ERROR: [twitter] x: No video could be found in this tweet', /no está disponible/],
    ['ERROR: [Netflix] x: This video is DRM protected', /protegido/],
    ['ERROR: No suitable extractor (Generic) found for URL https://example.com', /No conozco/],
    ['ERROR: [youtube] x: Unable to download API page: [Errno 11001] getaddrinfo failed', /internet/],
    ['ERROR: [x] y: algo raro', null],
    ['', null],
  ];
  for (const [output, expected] of cases) {
    if (expected) assert.match(explain(output) ?? 'null', expected, output);
    else assert.equal(explain(output), null, output);
  }
});

test('un número en el código del video no se confunde con un error', () => {
  for (const id of ['a429b', 'a404b']) assert.equal(explain(`ERROR: [youtube] ${id}: algo raro`), null, id);
  assert.match(explain('ERROR: [x] y: HTTP Error 404: Not Found'), /no está disponible/);
});
