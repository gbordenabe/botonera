// De un link a un original guardado, sin internet: el yt-dlp es de mentira.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDownloader } from '../../src/main/downloader.js';
import { createLinks } from '../../src/main/links.js';
import { openStore } from '../../src/main/store.js';

const FIXTURES = path.join(import.meta.dirname, '..', 'e2e', 'fixtures');
const TUBE = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const VIDEO = { id: 'dQw4w9WgXcQ', extractor_key: 'Youtube', title: 'Gol del Diego', duration: 40, start_time: null, formats: [{ acodec: 'mp4a' }] };
const LONG = { info: { ...VIDEO, duration: 8000 }, audio: 'fragmentado.m4a' };
const wav = { name: 'Gol', ext: 'wav', duration: 2, bytes: new Uint8Array([82, 73, 70, 70]) };

function setup(t, { info = VIDEO, audio = 'gol.m4a', as = 'audio.m4a' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'botonera-links-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const calls = [];
  const ytdlp = {
    async run(args, { cwd }) {
      calls.push(args.includes('-J') ? 'consulta' : 'descarga');
      if (args.includes('-J')) return JSON.stringify(info);
      fs.copyFileSync(path.join(FIXTURES, audio), path.join(cwd, as));
      return '';
    },
    update: async () => false,
  };
  const temp = path.join(dir, 'temporal');
  const store = openStore(dir);
  const links = createLinks({ store, downloader: createDownloader({ ytdlp, temp }) });
  const list = (folder) => (fs.existsSync(folder) ? fs.readdirSync(folder) : []);
  return {
    store,
    links,
    calls,
    originals: () => list(path.join(dir, 'originales')),
    temporary: () => list(temp),
    /** Trae el link y guarda un sonido de lo que trajo. */
    async save(link, from = 0) {
      const found = await links.inspect(link);
      const audioOf = await links.download(found.id, from);
      store.addSound(store.state.boards[0].id, { ...wav, cut: { original: audioOf.original, start: 0, end: 2 } });
      return audioOf.original;
    },
  };
}

test('lo que se baja queda como original, y pegar el mismo link no vuelve a bajarlo ni consulta nada', async (t) => {
  const { links, calls, save, originals, temporary, store } = setup(t);
  const id = await save(TUBE);
  assert.deepEqual(originals(), [`${id}.m4a`]);
  assert.deepEqual(temporary(), []);
  assert.deepEqual(calls, ['consulta', 'descarga']);

  const again = await links.inspect('https://youtu.be/dQw4w9WgXcQ?t=12');
  assert.deepEqual(again, { id: null, original: id, title: 'Gol del Diego', duration: 40, start: 12 });
  assert.deepEqual(Buffer.from((await store.readOriginal(id)).bytes), fs.readFileSync(path.join(FIXTURES, 'gol.m4a')));
  assert.equal(calls.length, 2);
});

test('si el link es otro pero el video es el mismo, consulta y no baja', async (t) => {
  const { links, calls, save, temporary } = setup(t, { info: { ...VIDEO, id: '1', extractor_key: 'TikTok', start_time: 3 } });
  const id = await save('https://www.tiktok.com/@a/video/1');
  assert.deepEqual(await links.inspect('https://vm.tiktok.com/abc'), {
    id: null, original: id, title: 'Gol del Diego', duration: 40, start: 3,
  });
  assert.deepEqual(calls, ['consulta', 'descarga', 'consulta']);
  assert.deepEqual(temporary(), []);
});

test('el link de un canal o una lista no se recuerda, porque mañana puede traer otro video', async (t) => {
  const { store, calls, links, save } = setup(t, {
    info: { title: 'Canal', entries: [{ ...VIDEO, webpage_url: TUBE }] },
  });
  await save('https://www.youtube.com/@canal');
  assert.equal(store.state.originals[0].link, TUBE);
  calls.length = 0;
  await links.inspect('https://www.youtube.com/@canal');
  assert.deepEqual(calls, ['consulta']);
  calls.length = 0;
  assert.ok((await links.inspect(TUBE)).original);
  assert.deepEqual(calls, []);
});

test('de un video largo se sacan varios pedazos con una sola descarga', async (t) => {
  const { store, links, calls, originals } = setup(t, LONG);
  const { id } = await links.inspect(TUBE);
  const first = await links.download(id, 3);
  const second = await store.readOriginal(first.original, 13);
  assert.deepEqual(calls, ['consulta', 'descarga']);
  assert.notDeepEqual(Buffer.from(first.bytes), Buffer.from(second.bytes));
  assert.ok(first.offset <= 3 && second.offset > 10 && second.offset <= 13);
  store.releaseOriginal(first.original);
  assert.deepEqual(originals(), [], 'sin ningún sonido, no queda nada');
});

test('si de un video largo no se puede traer un pedazo, lo dice y no guarda nada', async (t) => {
  const { links, originals, temporary } = setup(t, { info: { ...VIDEO, duration: 8000 } });
  const { id } = await links.inspect(TUBE);
  await assert.rejects(links.download(id, 0), /más de 20 minutos/);
  assert.deepEqual([originals(), temporary()], [[], []]);
});
