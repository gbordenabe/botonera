import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createUpdates, isNewer, macSource, windowsSource } from '../../src/main/updates.js';

/** Un origen de mentira: `latest` es la versión nueva, o null si no hay. */
function fakeSource({ latest = '1.8.0', automatic = true, fails = {} } = {}) {
  const done = [];
  const step = (name, value) => async (onPercent) => {
    done.push(name);
    if (fails[name]) throw new Error(fails[name]);
    onPercent?.(45);
    return value;
  };
  return { automatic, done, latest: step('latest', latest), download: step('download'), install: step('install') };
}

function setup(options) {
  const source = fakeSource(options);
  const seen = [];
  const updates = createUpdates({ current: '1.7.0', source, onChange: (status) => seen.push([status.step, status.percent]) });
  return { source, updates, seen };
}

test('sin versión nueva no avisa nada', async () => {
  const { updates, seen } = setup({ latest: null });
  assert.deepEqual(await updates.check(), { current: '1.7.0', next: null, step: 'idle', percent: null, automatic: true });
  assert.deepEqual(seen, []);
});

test('si hay una versión nueva lo dice, y no baja nada hasta que se lo piden', async () => {
  const { updates, source, seen } = setup();
  assert.equal((await updates.check()).next, '1.8.0');
  assert.deepEqual(seen, [['available', null]]);
  assert.deepEqual(source.done, ['latest']);
});

test('en Windows, actualizar baja, instala y muestra el avance', async () => {
  const { updates, source, seen } = setup();
  await updates.check();
  await updates.start();
  assert.deepEqual(source.done, ['latest', 'download', 'install']);
  assert.deepEqual(seen, [['available', null], ['downloading', null], ['downloading', 45], ['ready', null]]);
});

test('en Mac espera a que toquen Instalar, porque hay que terminarlo a mano', async () => {
  const { updates, source } = setup({ automatic: false });
  await updates.check();
  await updates.start();
  assert.equal(updates.status().step, 'ready');
  assert.deepEqual(source.done, ['latest', 'download']);
  await updates.install();
  assert.deepEqual(source.done, ['latest', 'download', 'install']);
});

test('si falla la descarga lo dice, y se puede volver a intentar', async () => {
  const { updates, source } = setup({ fails: { download: 'net::ERR_INTERNET_DISCONNECTED' } });
  await updates.check();
  await assert.rejects(updates.start(), /No pude bajar la 1\.8\.0/);
  assert.equal(updates.status().step, 'available');
  await assert.rejects(updates.start(), /No pude bajar/);
  assert.equal(source.done.filter((name) => name === 'download').length, 2);
});

test('si no se puede consultar, lo explica', async () => {
  const { updates } = setup({ fails: { latest: 'ERR' } });
  await assert.rejects(updates.check(), /No pude fijarme.*internet/);
  assert.equal(updates.status().step, 'idle');
});

test('mientras baja, no vuelve a consultar ni a empezar', async () => {
  const { updates, source } = setup();
  await updates.check();
  const first = updates.start();
  await updates.check();
  await updates.start();
  await first;
  assert.deepEqual(source.done, ['latest', 'download', 'install']);
});

test('sin una versión nueva no hay nada que bajar ni instalar', async () => {
  const { updates, source } = setup();
  await updates.start();
  await updates.install();
  assert.deepEqual(source.done, []);
});

test('sin instalar, como al desarrollarla, dice que no se puede', async () => {
  const updates = createUpdates({ current: '1.7.0', source: null, onChange() {} });
  await assert.rejects(updates.check(), /instalada/);
});

test('compara versiones por número', () => {
  for (const [a, b] of [['1.10.0', '1.9.9'], ['2.0.0', '1.99.0'], ['1.7.1', '1.7.0']]) {
    assert.equal(isNewer(a, b), true, `${a} > ${b}`);
    assert.equal(isNewer(b, a), false, `${b} > ${a}`);
  }
  assert.equal(isNewer('1.7.0', '1.7.0'), false);
});

test('Windows: usa el actualizador sin que nada pase solo', async () => {
  const calls = [];
  const updater = Object.assign(new EventEmitter(), {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    checkForUpdates: async () => ({ isUpdateAvailable: true, updateInfo: { version: '1.8.0' } }),
    async downloadUpdate() {
      updater.emit('download-progress', { percent: 45.4 });
    },
    quitAndInstall: (...args) => calls.push(args),
  });
  const source = windowsSource(updater);
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(await source.latest(), '1.8.0');
  const percents = [];
  await source.download((percent) => percents.push(percent));
  updater.emit('download-progress', { percent: 99 });
  assert.deepEqual(percents, [45]);
  // En silencio, y que se vuelva a abrir.
  source.install();
  assert.deepEqual(calls, [[true, true]]);
  assert.doesNotThrow(() => updater.emit('error', new Error('sin nadie que lo atienda cerraría la app')));

  updater.checkForUpdates = async () => ({ isUpdateAvailable: false, updateInfo: { version: '1.7.0' } });
  assert.equal(await source.latest(), null);
});

test('Mac: baja el .dmg, comprueba que sea el publicado, lo abre y cierra la app', async (t) => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'botonera-actualizar-')), 'actualizacion');
  t.after(() => fs.rmSync(path.dirname(dir), { recursive: true, force: true }));
  const content = 'la versión nueva';
  const release = {
    tag_name: 'v1.8.0',
    assets: [
      { name: 'Botonera-Instalador.exe', digest: 'sha256:x', browser_download_url: 'https://x/exe' },
      { name: 'Botonera-Mac.dmg', digest: `sha256:${createHash('sha256').update(content).digest('hex')}`, browser_download_url: 'https://x/dmg' },
    ],
  };
  const fetch = async (url) => (url.endsWith('/releases/latest') ? Response.json(release) : new Response(content));
  const opened = [];
  const make = (current) => macSource({
    fetch,
    current,
    dir,
    openPath: async (file) => {
      opened.push([path.basename(file), fs.readFileSync(file, 'utf8')]);
      return '';
    },
    quit: () => opened.push('cierra'),
  });
  assert.equal(await make('1.8.0').latest(), null);
  const source = make('1.7.0');
  assert.equal(await source.latest(), '1.8.0');
  await source.download(() => {});
  await source.install();
  assert.deepEqual(opened, [['Botonera-1.8.0.dmg', content], 'cierra']);

  release.assets[1].digest = `sha256:${'0'.repeat(64)}`;
  await source.latest();
  await assert.rejects(source.download(() => {}), /no coincide/);
  assert.deepEqual(fs.readdirSync(dir), []);

  release.assets[1].digest = null;
  await source.latest();
  await assert.rejects(source.download(() => {}), /no coincide/, 'sin una suma para comparar, no se confía');
});
