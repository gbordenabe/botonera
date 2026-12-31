import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { addFiles, fixture, launch, newProfile, savedState } from './helpers.js';

test('la interfaz está aislada y solo tiene permiso de audio', async (t) => {
  const { app, page } = await launch(t, newProfile(t));
  const seen = await page.evaluate(async () => ({
    node: [typeof process, typeof require, typeof module],
    cameraPermission: (await navigator.permissions.query({ name: 'camera' })).state,
    // Sin una cámara conectada, el pedido falla antes de llegar al permiso.
    camera: await navigator.mediaDevices.getUserMedia({ video: true })
      .then(() => 'permitida', (error) => error.name.replace('NotFoundError', 'NotAllowedError')),
    notifications: await Notification.requestPermission(),
    popup: window.open('https://example.com') === null,
    inline: await new Promise((resolve) => {
      const script = document.createElement('script');
      script.textContent = 'window.inyectado = true';
      document.body.append(script);
      setTimeout(() => resolve(Boolean(window.inyectado)), 50);
    }),
    network: await fetch('https://example.com').then(() => 'permitida', () => 'bloqueada'),
    eval: await new Promise((resolve) => {
      // El filtro de ruido necesita WebAssembly; eso no tiene que habilitar código armado como texto.
      document.addEventListener('securitypolicyviolation', () => resolve('bloqueado'), { once: true });
      try {
        new Function('return 1')();
        resolve('permitido');
      } catch {
        resolve('bloqueado');
      }
    }),
  }));
  assert.deepEqual(seen, {
    node: ['undefined', 'undefined', 'undefined'],
    cameraPermission: 'denied',
    camera: 'NotAllowedError',
    notifications: 'denied',
    popup: true,
    inline: false,
    network: 'bloqueada',
    eval: 'bloqueado',
  });
  await page.evaluate(() => {
    window.location.href = 'https://example.com';
  });
  await page.waitForTimeout(300);
  assert.equal(new URL(page.url()).protocol, 'app:');
  const preferences = await app.evaluate(({ BrowserWindow }) => {
    const { sandbox, contextIsolation, nodeIntegration } = BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
    return { sandbox, contextIsolation, nodeIntegration };
  });
  assert.deepEqual(preferences, { sandbox: true, contextIsolation: true, nodeIntegration: false });
});

test('el protocolo de la app no entrega archivos de afuera de la interfaz', async (t) => {
  const { app } = await launch(t, newProfile(t));
  const statuses = await app.evaluate(async ({ net }) => {
    const paths = [
      'renderer/app.js', 'main/main.js', 'renderer/..%5cmain/main.js', 'renderer/%2e%2e/%2e%2e/package.json',
      'preload.cjs', 'renderer/no-existe.js', '..%5c..%5cpackage.json',
    ];
    const get = (path) => net.fetch(`app://botonera/${path}`).then((response) => response.status, () => 'error');
    return Object.fromEntries(await Promise.all(paths.map(async (path) => [path, await get(path)])));
  });
  assert.equal(statuses['renderer/app.js'], 200);
  delete statuses['renderer/app.js'];
  for (const [path, status] of Object.entries(statuses)) assert.notEqual(status, 200, path);
});

test('si la ventana se cae, vuelve a abrirse sola con todo', async (t) => {
  const { app, page } = await launch(t, newProfile(t));
  await addFiles(page, [fixture('bocina.wav')]);
  const pads = await app.evaluate(async ({ BrowserWindow }) => {
    const { webContents } = BrowserWindow.getAllWindows()[0];
    webContents.forcefullyCrashRenderer();
    const ready = 'document.documentElement.dataset.ready ? document.querySelectorAll(".pad").length : 0';
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      if (webContents.isCrashed()) continue;
      const found = await webContents.executeJavaScript(ready).catch(() => 0);
      if (found) return found;
    }
    return 0;
  });
  assert.equal(pads, 1);
});

test('el proceso principal rechaza datos inválidos y no cambia nada', async (t) => {
  const profile = newProfile(t);
  const { page } = await launch(t, profile);
  await addFiles(page, [fixture('bocina.wav')]);
  const before = savedState(profile);
  const errors = await page.evaluate(async ({ board, sound }) => {
    const api = window.botonera;
    const attempts = [
      () => api.updateSettings({ micVolume: 99 }),
      () => api.updateSettings({ stopShortcut: 'F6' }),
      () => api.updateSettings({ recordShortcut: 'F6' }),
      () => api.updateSettings({ startHidden: 'si' }),
      () => api.updateSettings('x'),
      () => api.updateSounds([sound], { file: '../../x.wav' }),
      () => api.updateSounds(['../x'], { name: 'x' }),
      () => api.updateSounds([], { name: 'x' }),
      () => api.moveSounds([sound], '../x', null),
      () => api.moveSounds([sound], board, 'x'),
      () => api.moveSounds([], board, null),
      () => api.deleteSounds([sound, '../x']),
      () => api.showView('otra'),
      () => api.readSound('../botonera.json'),
      () => api.setShortcut(sound, 'A'),
      () => api.setShortcut('otro', 'F6'),
      () => api.setShortcut('record', 'A'),
      () => api.setShortcut('constructor', 'F6'),
      () => api.startWithSystem('si'),
      () => api.createBoard(''),
      () => api.deleteBoard(board),
      () => api.addSound(board, { name: 'x', ext: 'exe', duration: 1, bytes: new Uint8Array(9) }),
      () => api.addSound(board, { name: 'x', ext: 'wav', duration: 1, bytes: new Uint8Array(9) }),
      () => api.captureShortcut('si'),
      () => api.inspectLink('file:///C:/Windows/win.ini'),
      () => api.inspectLink('--exec=calc'),
      () => api.inspectLink(null),
      () => api.downloadLink(1, '0'),
      () => api.downloadLink('1', 0),
      () => api.downloadLink(1, 0),
      () => api.openSound('../botonera.json'),
      () => api.recutSound('../x', { ext: 'wav', duration: 1, bytes: new Uint8Array(9), start: 0, end: 1 }),
      () => api.recutSound(sound, { ext: 'wav', duration: 1, bytes: new Uint8Array(9), start: 0, end: 1 }),
      () => api.keepOriginal({ title: 'x', ext: '../exe', bytes: new Uint8Array(9) }),
      () => api.keepOriginal({ title: 'x', ext: 'wav', bytes: 'x' }),
      () => api.readOriginal('../botonera.json', 0),
      () => api.readOriginal(sound, 0),
      () => api.releaseOriginal('../botonera.json'),
      () => api.deleteOriginals(['../botonera.json']),
      () => api.deleteOriginals([]),
      () => api.saveRecording(null),
      () => api.saveRecording({ duration: 1, bytes: 'x' }),
      () => api.saveRecording({ duration: 1, bytes: new Uint8Array(9) }),
      () => api.saveRecording({ duration: -1, bytes: new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]) }),
    ];
    const results = [];
    for (const attempt of attempts) results.push(await attempt().then(() => 'aceptado', (error) => error.message));
    return results;
  }, { board: before.activeBoardId, sound: before.boards[0].sounds[0].id });
  assert.ok(errors.every((message) => message !== 'aceptado'), errors.join(' | '));
  assert.deepEqual(savedState(profile), before);
  assert.deepEqual(fs.readdirSync(path.join(profile, 'originales')), []);
});
