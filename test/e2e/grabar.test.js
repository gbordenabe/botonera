// Grabar lo que suena en la computadora. Casi todas usan un sonido de mentira; la última, uno de verdad.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  addFiles, closeSettings, fixture, hertzAt, launch, newProfile, openSettings, pad, pickAdd, savedState, tempDir, waitForPads,
} from './helpers.js';
import { toneLevel } from './signal.js';
import { encodeWav } from '../../src/renderer/wav.js';

/** Corre antes que la app: lo que «suena en la computadora» lo decide la prueba. */
function pretendComputer() {
  const context = new AudioContext({ sampleRate: 48000, sinkId: { type: 'none' } });
  const output = new MediaStreamAudioDestinationNode(context);
  const tone = new OscillatorNode(context, { frequency: 400 });
  const level = new GainNode(context, { gain: 0 });
  tone.connect(level).connect(output);
  tone.start();
  window.computer = {
    asked: [],
    problem: null,
    play: (hertz, volume = 0.5) => {
      tone.frequency.value = hertz;
      level.gain.value = volume;
    },
    hush: () => { level.gain.value = 0; },
    /** Deja pasar esos segundos de audio. Sin una salida real no son los de la pared: en un Mac virtual, el triple. */
    pass: async (length) => {
      const end = context.currentTime + length;
      while (context.currentTime < end) await new Promise((resolve) => { setTimeout(resolve, 10); });
    },
    /** Como si se desenchufara la salida. */
    cut: () => {
      for (const track of window.computer.stream.getTracks()) {
        track.stop();
        track.dispatchEvent(new Event('ended'));
      }
    },
  };
  navigator.mediaDevices.getDisplayMedia = async (options) => {
    window.computer.asked.push(options);
    if (window.computer.problem) throw new DOMException('No', window.computer.problem);
    window.computer.stream = output.stream.clone();
    return window.computer.stream;
  };
}

const soundsOf = (profile) => savedState(profile).boards.flatMap((board) => board.sounds);
const originals = (profile) => fs.readdirSync(path.join(profile, 'originales'));
const computer = (page, name, ...args) => page.evaluate(([key, values]) => window.computer[key](...values), [name, args]);
const field = (page, name) => page.locator(`#trim-dialog [name=${name}]`);
const seconds = async (page, name) => Number((await field(page, name).inputValue()).replace(',', '.'));

async function open(t, init = pretendComputer) {
  const profile = newProfile(t);
  return { profile, ...await launch(t, profile, { init }) };
}

async function startRecording(page) {
  await pickAdd(page, '#record');
  await page.waitForSelector('#record-line:not([hidden])');
}

/** Graba `sounding` segundos de un tono, y detiene. */
async function record(page, sounding) {
  await startRecording(page);
  await computer(page, 'play', 400);
  await computer(page, 'pass', sounding);
  await computer(page, 'hush');
  await computer(page, 'pass', 0.3);
  await page.click('#record-line [data-stop]');
  await page.waitForSelector('#trim-dialog[open]', { timeout: 15000 });
}

test('se graba lo que suena, se recorta y queda un botón, con la grabación entera guardada', async (t) => {
  const { page, profile, problems } = await open(t);
  assert.equal(await page.locator('#record-line').isVisible(), false);
  assert.equal(await page.evaluate(() => document.querySelector('#recordings').hidden), true);
  await startRecording(page);
  assert.equal(await page.locator('#record').isDisabled(), true);
  assert.match(await page.textContent('#record-line [data-time]'), /^0:0\d$/);
  const level = () => page.locator('#record-line .meter').evaluate((node) => Number(node.style.getPropertyValue('--level')));
  assert.equal(await level(), 0);
  await computer(page, 'pass', 1);
  await computer(page, 'play', 400);
  await computer(page, 'pass', 0.7);
  assert.ok(await level() > 0.5, 'el medidor muestra que está entrando algo');
  await computer(page, 'pass', 0.8);
  await computer(page, 'hush');
  await computer(page, 'pass', 0.7);
  await page.click('#record-line [data-stop]');
  await page.waitForSelector('#trim-dialog[open]', { timeout: 15000 });
  assert.equal(await page.locator('#record-line').isVisible(), false);
  // Nunca la pantalla, y sin lo que suena en la propia app.
  const [asked] = await page.evaluate(() => window.computer.asked);
  assert.equal(asked.audio.restrictOwnAudio, true);

  // Se ofrece lo que suena, no el silencio de las puntas, y no falta nada.
  const [start, end] = [await seconds(page, 'start'), await seconds(page, 'end')];
  assert.ok(Math.abs(start - 1) < 0.4 && Math.abs(end - start - 1.5) < 0.4, `de ${start} a ${end}`);
  assert.match(await field(page, 'name').inputValue(), /^Grabación \d\d-\d\d-\d{4} \d\d:\d\d$/);
  await field(page, 'name').fill('gol');
  await page.click('#trim-dialog button[value=ok]');
  await waitForPads(page, 1);

  const [sound] = soundsOf(profile);
  const [original] = savedState(profile).originals;
  assert.equal(sound.name, 'gol');
  assert.equal(sound.cut.original, original.id);
  assert.equal(original.recorded, true);
  assert.deepEqual(originals(profile), [`${original.id}.webm`]);
  const wav = fs.readFileSync(path.join(profile, 'audio', sound.file));
  assert.ok(Math.abs(hertzAt(wav, 0.1) - 400) < 12, `${hertzAt(wav, 0.1)} Hz`);
  await page.waitForFunction(() => !document.querySelector('#record').disabled);
  assert.deepEqual(problems, []);
});

test('se puede empezar a grabar mientras todavía se está cargando un archivo', async (t) => {
  const { page } = await open(t);
  await page.evaluate(() => {
    const { decodeAudioData } = BaseAudioContext.prototype;
    BaseAudioContext.prototype.decodeAudioData = async function slow(bytes) {
      await new Promise((resolve) => { window.finish = resolve; });
      return decodeAudioData.call(this, bytes);
    };
  });
  await page.setInputFiles('#file-input', [fixture('bocina.wav')]);
  await page.waitForFunction(() => document.querySelector('#add-sounds').textContent === 'Cargando…');
  await startRecording(page);
  await page.waitForFunction(() => window.finish);
  await page.evaluate(() => window.finish());
  await page.waitForSelector('#trim-dialog[open]');
});

test('si se cancela el editor la grabación queda, y después se le sacan sonidos o se borra', async (t) => {
  const { page, profile, problems } = await open(t);
  await record(page, 2.5);
  await page.click('#trim-dialog [data-cancel]');
  await pickAdd(page, '#recordings');
  const item = page.locator('#recordings-dialog li');
  assert.match(await item.textContent(), /Grabación .*0:0\d.*MB.*Todavía sin sonidos/);
  await item.getByText('Sacar un sonido').click();
  await page.waitForSelector('#trim-dialog[open]', { timeout: 15000 });
  const start = await seconds(page, 'start');
  await field(page, 'end').fill(String(start + 1));
  await field(page, 'end').press('Enter');
  await field(page, 'name').fill('corto');
  await page.click('#trim-dialog button[value=ok]');
  await waitForPads(page, 1);
  assert.ok(Math.abs(soundsOf(profile)[0].duration - 1) < 0.02);

  // Hecho de una grabación, también se puede alargar.
  await pad(page, 'corto').getByText('Editar').click();
  assert.equal(await page.textContent('#sound-dialog [data-cut-hint]'), '');
  await page.click('#sound-dialog [data-cut]');
  await page.waitForSelector('#trim-dialog[open]', { timeout: 15000 });
  await field(page, 'end').fill(String(start + 1.8));
  await field(page, 'end').press('Enter');
  const before = soundsOf(profile)[0].id;
  await page.click('#trim-dialog button[value=ok]');
  for (let i = 0; i < 200 && soundsOf(profile)[0].id === before; i += 1) await page.waitForTimeout(25);
  assert.ok(Math.abs(soundsOf(profile)[0].duration - 1.8) < 0.02, `dura ${soundsOf(profile)[0].duration}`);

  await pickAdd(page, '#recordings');
  assert.match(await item.textContent(), /Mi tablero: corto/);
  await item.getByText('Borrar').click();
  assert.match(await page.textContent('#confirm-dialog p'), /sigue sonando igual.*La grabación no se puede recuperar/);
  await page.click('#confirm-dialog button[value=ok]');
  await page.waitForSelector('#recordings-dialog:not([open])', { state: 'attached' });
  await page.waitForFunction(() => document.querySelector('#recordings').hidden);
  assert.deepEqual(originals(profile), []);
  assert.equal(soundsOf(profile)[0].cut, null);
  assert.deepEqual(problems, []);
});

test('si no sonó nada avisa y no guarda nada, y descartar tampoco deja nada', async (t) => {
  const { page, profile, problems } = await open(t);
  await startRecording(page);
  await computer(page, 'pass', 0.6);
  await page.click('#record-line [data-stop]');
  await page.getByText('No se grabó nada').waitFor();
  assert.equal(await page.locator('#trim-dialog[open]').count(), 0);

  await startRecording(page);
  await computer(page, 'play', 400);
  await computer(page, 'pass', 0.5);
  await page.click('#record-line [data-discard]');
  await page.waitForSelector('#record-line', { state: 'hidden' });
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#trim-dialog[open]').count(), 0);
  assert.deepEqual(originals(profile), []);
  assert.equal(await page.locator('#record').isDisabled(), false);
  assert.deepEqual(problems, []);
});

test('si la grabación se corta sola, queda lo que se llegó a grabar', async (t) => {
  const { page, profile } = await open(t);
  await startRecording(page);
  await computer(page, 'play', 400);
  await computer(page, 'pass', 1.2);
  await computer(page, 'cut');
  await page.waitForSelector('#trim-dialog[open]', { timeout: 15000 });
  assert.match(await page.textContent('#toasts'), /La grabación se cortó/);
  assert.equal(originals(profile).length, 1);
});

test('al llegar al tope se detiene sola, sin perder nada', async (t) => {
  const { page, profile } = await open(t, `(${pretendComputer})();
    const wait = window.setTimeout;
    window.setTimeout = (action, ms, ...rest) => wait(action, ms === 20 * 60 * 1000 ? 1200 : ms, ...rest);`);
  await startRecording(page);
  await computer(page, 'play', 400);
  await page.waitForSelector('#trim-dialog[open]', { timeout: 15000 });
  assert.match(await page.textContent('#toasts'), /20 minutos/);
  assert.equal(originals(profile).length, 1);
});

test('si el sistema no deja grabar, lo dice y se puede reintentar', async (t) => {
  const { page } = await open(t);
  await page.evaluate(() => { window.computer.problem = 'NotReadableError'; });
  await pickAdd(page, '#record');
  await page.getByText('No pude grabar').waitFor();
  assert.equal(await page.locator('#record-line').isVisible(), false);
  await page.evaluate(() => { window.computer.problem = null; });
  await startRecording(page);
});

test('graba con la ventana escondida, y los sonidos siguen andando', async (t) => {
  const { app, page, profile } = await open(t);
  await addFiles(page, [writeTone(t, 300, 1)]);
  await startRecording(page);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await computer(page, 'play', 400);
  await computer(page, 'pass', 1.5);
  await page.evaluate(() => document.querySelector('.pad-key').click());
  await page.waitForFunction(() => document.querySelector('.pad.playing'));
  await page.evaluate(() => document.querySelector('#record-line [data-stop]').click());
  await page.waitForSelector('#trim-dialog[open]', { timeout: 15000 });
  assert.ok(savedState(profile).originals[0].duration > 1);
});

test('la tecla de grabar se elige en Atajos; empieza, termina y trae la ventana', async (t) => {
  const { app, page, profile, problems } = await open(t);
  await addFiles(page, [writeTone(t, 300, 1)]);
  await openSettings(page, 'Atajos');
  const row = page.locator('#shortcuts-panel li').filter({ hasText: 'Empezar o terminar de grabar' });
  assert.match(await row.textContent(), /Sin atajo/);
  await row.locator('.shortcut-field button').first().click();
  await page.waitForSelector('#shortcuts-panel .capturing');
  await page.keyboard.press('Control+Alt+Shift+F11');
  await page.waitForFunction(() => /F11/.test(document.querySelector('#shortcuts-panel').textContent));
  await closeSettings(page);
  assert.equal(savedState(profile).settings.recordShortcut, 'Ctrl+Alt+Shift+F11');
  assert.equal(await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Ctrl+Alt+Shift+F11')), true);
  const { id } = soundsOf(profile)[0];
  assert.match(await page.evaluate((sound) => window.botonera.setShortcut(sound, 'Ctrl+Alt+Shift+F11').catch((error) => error.message), id), /Empezar o terminar de grabar/);

  // Como si llegara la tecla, con la ventana escondida.
  const press = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('shortcut:fired', 'record'));
  const isVisible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible());
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await press();
  await page.waitForSelector('#record-line:not([hidden])', { state: 'attached' });
  assert.equal(await isVisible(), false, 'empezar no molesta');
  await computer(page, 'play', 400);
  await computer(page, 'pass', 1.2);
  await press();
  await page.waitForSelector('#trim-dialog[open]', { timeout: 15000 });
  assert.equal(await isVisible(), true, 'terminar la trae');
  assert.deepEqual(problems, []);
});

/** Un WAV con un tono solo. */
function writeTone(t, hertz, length, volume = 0.5) {
  const file = path.join(tempDir(t), `tono ${hertz}.wav`);
  const samples = Float32Array.from({ length: length * 48000 }, (_, i) => volume * Math.sin((2 * Math.PI * hertz * i) / 48000));
  fs.writeFileSync(file, new Uint8Array(encodeWav([samples], 48000)));
  return file;
}

// Lo que esté sonando en la computadora también entra, pero solo se mira si están estos dos tonos.
test('graba de verdad lo de otro programa y no lo de Botonera', { skip: process.platform !== 'win32' && 'Solo en Windows' }, async (t) => {
  const [OTHER, OWN] = [3700, 2900];
  const profile = newProfile(t, { monitorVolume: 1, soundsVolume: 0.02 });
  const { page, problems } = await launch(t, profile);
  await addFiles(page, [writeTone(t, OWN, 6, 0.1)]);
  // Pedir la imagen es obligatorio, pero nunca se entrega la pantalla: es la de la propia ventana.
  assert.equal(await page.evaluate(async () => {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    stream.getTracks().forEach((track) => track.stop());
    return stream.getVideoTracks()[0].label;
  }), 'Botonera');
  await startRecording(page);
  await page.click('.pad-key');
  // Casi no se oye.
  const player = spawn('powershell', ['-NoProfile', '-Command', `(New-Object Media.SoundPlayer '${writeTone(t, OTHER, 2, 0.002)}').PlaySync()`]);
  await new Promise((resolve) => { player.once('exit', resolve); });
  await page.click('#record-line [data-stop]');
  await page.waitForSelector('#trim-dialog[open]', { timeout: 15000 });
  const [name] = originals(profile);
  const samples = Float32Array.from(await page.evaluate(async (bytes) => {
    const audio = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(Uint8Array.from(bytes).buffer);
    return [...audio.getChannelData(0)];
  }, [...fs.readFileSync(path.join(profile, 'originales', name))]));
  const levels = (hertz) => {
    const list = [];
    // El primer segundo no cuenta: el sonido recién arranca.
    for (let at = 48000; at + 12000 <= samples.length; at += 6000) list.push(toneLevel(samples.subarray(at, at + 12000), hertz, 48000));
    return list;
  };
  // El de Botonera suena todo el tiempo: si entrara, estaría siempre. Una voz de fondo pasa por ahí de a ratos.
  const [other, own] = [Math.max(...levels(OTHER)), Math.min(...levels(OWN))];
  t.diagnostic(`otro programa ${other.toFixed(5)}, Botonera ${own.toFixed(5)}`);
  assert.ok(other > 0.001, `el otro programa no se grabó: ${other}`);
  assert.ok(own < other / 5, `entró lo de Botonera: ${own}`);
  assert.deepEqual(problems, []);
});
