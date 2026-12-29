import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { YtdlpError, createYtdlp } from '../../src/main/ytdlp.js';

const RELEASES = 'https://github.com/yt-dlp/yt-dlp/releases';
const DAY = 24 * 60 * 60 * 1000;
// Hace de yt-dlp: contesta su versión y lo que recibió.
const program = (version) => `
  const args = process.argv.slice(2);
  if (args.includes('falla')) { console.error('ERROR: algo salió mal'); process.exit(1); }
  console.log(JSON.stringify({ version: '${version}', args, asNode: process.env.ELECTRON_RUN_AS_NODE }));
`;

/** GitHub de mentira. `online: false` es sin internet. */
function github(latest, { content = program(latest), sum } = {}) {
  const site = { latest, online: true, asked: [] };
  site.fetch = async (url, { method = 'GET', signal } = {}) => {
    signal?.throwIfAborted();
    site.asked.push(`${method} ${url.replace(RELEASES, '')}`);
    if (!site.online) throw new TypeError('fetch failed');
    if (url === `${RELEASES}/latest`) {
      const response = new Response(null);
      Object.defineProperty(response, 'url', { value: `${RELEASES}/tag/${site.latest}` });
      return response;
    }
    if (url.endsWith('/SHA2-256SUMS')) {
      const hash = sum ?? createHash('sha256').update(content).digest('hex');
      return new Response(`${'0'.repeat(64)}  yt-dlp\n${hash}  yt-dlp.exe\n${hash}  yt-dlp_macos\n`);
    }
    if (/\/(yt-dlp\.exe|yt-dlp_macos)$/.test(url)) {
      return new Response(content, { headers: { 'Content-Length': String(Buffer.byteLength(content)) } });
    }
    return new Response('No está', { status: 404 });
  };
  return site;
}

function setup(t, site) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'botonera-ytdlp-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const dir = path.join(root, 'descargador');
  const ytdlp = createYtdlp({
    dir, fetch: site.fetch, runtime: 'motor', launch: (file) => ({ command: process.execPath, args: [file] }),
  });
  const programs = () => fs.readdirSync(dir).filter((name) => name.startsWith('yt-dlp'));
  /** Como si la última revisión hubiera sido hace `ms`. */
  const age = (ms) => {
    const then = new Date(Date.now() - ms);
    for (const name of programs()) fs.utimesSync(path.join(dir, name), then, then);
  };
  return { dir, ytdlp, programs, age, ask: async (...args) => JSON.parse(await ytdlp.run(args)) };
}

test('la primera vez baja el programa, avisa cuánto falta y lo usa', async (t) => {
  const site = github('2026.12.12');
  const { ytdlp, programs } = setup(t, site);
  const percents = [];
  const answer = JSON.parse(await ytdlp.run(['hola'], { onInstall: (percent) => percents.push(percent) }));
  assert.equal(answer.version, '2026.12.12');
  assert.equal(answer.args.at(-1), 'hola');
  assert.equal(percents.at(-1), 100);
  assert.equal(programs().length, 1);
});

test('usa la propia app como motor de JavaScript y no mira la configuración de la computadora', async (t) => {
  const { ask } = setup(t, github('2026.12.12'));
  const { args, asNode } = await ask('hola');
  assert.equal(asNode, '1');
  assert.equal(args[args.indexOf('--js-runtimes') + 1], 'node:motor');
  for (const option of ['--ignore-config', '--no-plugin-dirs', '--no-js-runtimes']) assert.ok(args.includes(option), option);
});

test('si el archivo no es el original, no lo guarda ni lo usa', async (t) => {
  const { ytdlp, dir } = setup(t, github('2026.12.12', { sum: 'a'.repeat(64) }));
  await assert.rejects(ytdlp.run(['hola']), /no coincide/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('el mismo día no vuelve a consultar', async (t) => {
  const site = github('2026.12.12');
  const { ask } = setup(t, site);
  await ask('uno');
  site.asked.length = 0;
  await ask('dos');
  assert.deepEqual(site.asked, []);
});

test('al otro día se fija si hay una versión nueva, y si no hay sigue con la misma', async (t) => {
  const site = github('2026.12.12');
  const { ask, age } = setup(t, site);
  await ask('uno');
  age(DAY + 1000);
  site.asked.length = 0;
  await ask('dos');
  await ask('tres');
  assert.deepEqual(site.asked, ['HEAD /latest']);
});

test('cuando hay una versión nueva, reemplaza a la anterior', async (t) => {
  const site = github('2026.12.12');
  const { dir, ask, age, programs } = setup(t, site);
  await ask('uno');
  age(DAY + 1000);
  const next = github('2027.01.05');
  const renewed = createYtdlp({ dir, fetch: next.fetch, runtime: 'motor', launch: (file) => ({ command: process.execPath, args: [file] }) });
  assert.equal(JSON.parse(await renewed.run(['dos'])).version, '2027.01.05');
  assert.equal(programs().length, 1);
});

test('update busca una versión nueva aunque ya se haya fijado, y dice si la instaló', async (t) => {
  const site = github('2026.12.12');
  const { ytdlp, ask } = setup(t, site);
  await ask('uno');
  assert.equal(await ytdlp.update(), false);
  site.latest = '2026.12.20';
  assert.equal(await ytdlp.update(), true);
});

test('sin conexión a GitHub sigue con la que tiene, y si no tiene ninguna lo dice', async (t) => {
  const site = github('2026.12.12');
  const { ask, age } = setup(t, site);
  await ask('uno');
  age(DAY + 1000);
  site.online = false;
  assert.equal((await ask('dos')).version, '2026.12.12');

  const offline = github('2026.12.12');
  offline.online = false;
  await assert.rejects(setup(t, offline).ytdlp.run(['hola']), /No pude bajar el descargador/);
});

test('si el programa falla, el error trae lo que contestó', async (t) => {
  const { ytdlp } = setup(t, github('2026.12.12'));
  await assert.rejects(ytdlp.run(['falla']), (error) => {
    assert.ok(error instanceof YtdlpError);
    assert.match(error.output, /ERROR: algo salió mal/);
    return true;
  });
});

test('entrega la salida línea por línea mientras trabaja', async (t) => {
  const content = "process.stdout.write('PRG 1 '); setTimeout(() => process.stdout.write('4\\r\\nPRG 4 4\\n'), 30);";
  const { ytdlp } = setup(t, github('2026.12.12', { content }));
  const lines = [];
  await ytdlp.run([], { onLine: (line) => lines.push(line) });
  assert.deepEqual(lines, ['PRG 1 4', 'PRG 4 4']);
});

test('cancelar frena también los procesos que abrió el programa', async (t) => {
  // yt-dlp se descomprime y se abre a sí mismo: matar solo al primero dejaría la descarga andando.
  const content = `
    const { spawn } = require('node:child_process');
    const beat = "setInterval(() => require('node:fs').appendFileSync(process.argv[1], '.'), 20)";
    spawn(process.execPath, ['-e', beat, process.argv.at(-1)], { stdio: 'ignore' });
    setInterval(() => {}, 1000);
  `;
  const { ytdlp, dir } = setup(t, github('2026.12.12', { content }));
  const heart = path.join(path.dirname(dir), 'latido');
  const beats = () => (fs.existsSync(heart) ? fs.statSync(heart).size : 0);
  const stop = new AbortController();
  const running = ytdlp.run([heart], { signal: stop.signal });
  running.catch(() => {});
  for (let i = 0; i < 100 && !beats(); i += 1) await wait(50);
  assert.ok(beats() > 0, 'el proceso hijo arrancó');
  stop.abort();
  await assert.rejects(running, { name: 'AbortError' });
  await wait(200);
  const after = beats();
  await wait(200);
  assert.equal(beats(), after);
});

test('cancelar mientras se baja el programa no deja nada a medias', async (t) => {
  const site = github('2026.12.12');
  const { ytdlp, dir } = setup(t, site);
  const stop = new AbortController();
  await assert.rejects(ytdlp.run(['hola'], { signal: stop.signal, onInstall: () => stop.abort() }), { name: 'AbortError' });
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('trabaja en la carpeta que se le pide', async (t) => {
  const { ytdlp, dir } = setup(t, github('2026.12.12', { content: 'console.log(process.cwd())' }));
  const root = fs.realpathSync(path.dirname(dir));
  assert.equal((await ytdlp.run([], { cwd: root })).trim(), root);
});

test('si la computadora no deja abrir el programa, lo explica', async (t) => {
  const { dir } = setup(t, github('2026.12.12'));
  const ytdlp = createYtdlp({ dir, fetch: github('2026.12.12').fetch, launch: () => ({ command: path.join(dir, 'no-existe'), args: [] }) });
  await assert.rejects(ytdlp.run([]), /no dejó abrir el descargador/);
});
