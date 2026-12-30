// Sin internet: en lugar de yt-dlp contesta la prueba. Con internet, test/red/links.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cutFragments } from '../../src/main/fragments.js';
import { fixture, launch, newBoard, newProfile, savedState, tempDir, waitForPads, writeLongWav } from './helpers.js';

const LINK = 'https://www.youtube.com/watch?v=abc';
const ORIGINAL = '11111111-1111-4111-8111-111111111111';
const dialogOpen = (page, id) => page.waitForSelector(`${id}[open]`, { timeout: 15000 });
const dialogClosed = (page, id) => page.waitForFunction((selector) => !document.querySelector(selector).open, id);

/**
 * Abre la app y contesta por el descargador. `info` es lo que dice del video y `audio` lo que entrega:
 * { file, ext, convert, offset }. `errors` son las primeras respuestas. Con `hang`, nunca termina de buscar.
 */
async function openApp(t, { info, audio, errors = [], hang = false } = {}) {
  const profile = newProfile(t);
  const session = await launch(t, profile);
  const fake = { errors, hang, audio, info: { id: 7, original: null, title: 'Gol del Diego', duration: 8, start: null, ...info } };
  await session.app.evaluate(({ ipcMain, BrowserWindow }, { errors: failures, hang: stuck, audio: sound, info: video }) => {
    const { readFileSync } = process.getBuiltinModule('node:fs');
    globalThis.asked = [];
    const tell = (step, percent) => BrowserWindow.getAllWindows()[0].webContents.send('link:progress', { step, percent });
    let downloads = 0;
    const originalOf = (number) => `11111111-1111-4111-8111-11111111111${number}`;
    const piece = () => {
      const { file, ext, convert = false, offset = 0 } = sound;
      return { bytes: new Uint8Array(readFileSync(file)), ext, convert, offset };
    };
    const answers = {
      async 'link:inspect'() {
        tell('program', 45);
        if (stuck) await new Promise(() => {});
        return failures.length ? { ok: false, error: failures.shift() } : { ok: true, value: video };
      },
      'link:download': async () => ({ ok: true, value: { original: originalOf(downloads += 1), ...piece() } }),
      'original:read': async () => ({ ok: true, value: piece() }),
      'original:release': async () => ({ ok: true, value: undefined }),
      'link:cancel': async () => ({ ok: true, value: undefined }),
    };
    for (const [channel, answer] of Object.entries(answers)) {
      ipcMain.removeHandler(channel);
      ipcMain.handle(channel, (_event, ...args) => {
        globalThis.asked.push([channel, ...args]);
        return answer();
      });
    }
  }, fake);
  const { page } = session;
  return {
    ...session,
    profile,
    asked: () => session.app.evaluate(() => globalThis.asked),
    sounds: () => savedState(profile).boards.flatMap((board) => board.sounds),
    audioOf: (sound) => fs.readFileSync(path.join(profile, 'audio', sound.file)),
    range: async () => [await page.inputValue('#trim-dialog [name=start]'), await page.inputValue('#trim-dialog [name=end]')],
    async bring(link = LINK) {
      await page.click('#add-link');
      await page.fill('#link-dialog [name=link]', link);
      await page.keyboard.press('Enter');
    },
  };
}

test('un link abre el editor con su título y se guarda en el tablero', async (t) => {
  const { page, bring, asked, sounds, audioOf, problems } = await openApp(t, { audio: { file: fixture('gol.m4a'), ext: 'm4a' } });
  await bring();
  await dialogOpen(page, '#trim-dialog');
  assert.equal(await page.inputValue('#trim-dialog [name=name]'), 'Gol del Diego');
  await page.click('#trim-dialog button[value=ok]');
  await waitForPads(page, 1);
  const [sound] = sounds();
  assert.equal(sound.name, 'Gol del Diego');
  assert.deepEqual(audioOf(sound), fs.readFileSync(fixture('gol.m4a')), 'entero, queda tal cual');
  assert.deepEqual(await asked(), [['link:inspect', LINK], ['link:download', 7, 0], ['original:release', ORIGINAL]]);
  assert.deepEqual(problems, []);
});

test('si el link trae el momento, el tramo empieza ahí', async (t) => {
  const file = path.join(tempDir(t), 'partido.wav');
  writeLongWav(file, 30);
  const { page, bring, range } = await openApp(t, { info: { duration: 30, start: 12 }, audio: { file, ext: 'wav' } });
  await bring();
  await dialogOpen(page, '#trim-dialog');
  assert.deepEqual(await range(), ['12,00', '22,00']);
});

test('de un video largo se elige desde qué minuto', async (t) => {
  const { page, bring, asked } = await openApp(t, { info: { title: 'Final 2022', duration: 8070 }, audio: { file: fixture('gol.m4a'), ext: 'm4a' } });
  await bring();
  await page.waitForSelector('#link-dialog [data-long]');
  assert.match(await page.textContent('#link-dialog [data-video]'), /«Final 2022» dura 2:14:30\./);
  const moment = page.locator('#link-dialog [name=moment]');
  for (const [text, problem] of [['9:00:00', /dura 2:14:30/], ['cualquiera', /1:02:30/]]) {
    await moment.fill(text);
    await moment.press('Enter');
    await page.waitForFunction((pattern) => new RegExp(pattern).test(document.querySelector('#link-dialog [data-error]').textContent), problem.source);
  }
  assert.equal((await asked()).length, 1, 'todavía no baja nada');
  await moment.fill('1:02:30');
  await moment.press('Enter');
  await dialogOpen(page, '#trim-dialog');
  assert.deepEqual((await asked()).at(-1), ['link:download', 7, 3750]);
});

test('de un video largo se guarda un tramo y se busca en otro minuto, sin volver a pedirlo', async (t) => {
  const { page, bring, asked, sounds, problems } = await openApp(t, {
    info: { title: 'Final 2022', duration: 8070 }, audio: { file: fixture('gol.m4a'), ext: 'm4a' },
  });
  await bring();
  await page.waitForSelector('#link-dialog [data-long]');
  await page.fill('#link-dialog [name=moment]', '5:00');
  await page.keyboard.press('Enter');
  await dialogOpen(page, '#trim-dialog');
  await page.fill('#trim-dialog [name=name]', 'relato');
  await page.getByRole('button', { name: 'Guardar y buscar en otro minuto' }).click();
  await dialogOpen(page, '#link-dialog');
  await waitForPads(page, 1);
  assert.match(await page.textContent('#link-dialog [data-video]'), /«Final 2022» dura 2:14:30\./);
  assert.equal(await page.inputValue('#link-dialog [name=link]'), LINK);
  await page.fill('#link-dialog [name=moment]', '35:00');
  await page.keyboard.press('Enter');
  await dialogOpen(page, '#trim-dialog');
  await page.fill('#trim-dialog [name=name]', 'grito');
  await page.click('#trim-dialog button[value=ok]');
  await waitForPads(page, 2);
  assert.deepEqual(sounds().map((sound) => sound.name), ['relato', 'grito']);
  await page.waitForFunction(() => document.querySelector('#add-sounds').textContent === 'Agregar sonidos');
  assert.deepEqual(await asked(), [
    ['link:inspect', LINK], ['link:download', 7, 300], ['original:read', ORIGINAL, 2100], ['original:release', ORIGINAL],
  ], 'una sola descarga, y al terminar avisa que ya no lo necesita');
  assert.deepEqual(problems, []);
});

test('arrepentirse de buscar en otro minuto no pierde lo guardado, y se puede poner otro link', async (t) => {
  const { page, bring, asked, sounds } = await openApp(t, { info: { duration: 8070, start: 60 }, audio: { file: fixture('gol.m4a'), ext: 'm4a' } });
  const again = page.getByRole('button', { name: 'Guardar y buscar en otro minuto' });
  await bring();
  await dialogOpen(page, '#trim-dialog');
  await again.click();
  await dialogOpen(page, '#link-dialog');
  const other = 'https://www.youtube.com/watch?v=otro';
  await page.fill('#link-dialog [name=link]', other);
  assert.equal(await page.locator('#link-dialog [data-long]').isVisible(), false);
  await page.keyboard.press('Enter');
  await dialogOpen(page, '#trim-dialog');
  assert.deepEqual((await asked()).slice(-3), [['link:inspect', other], ['link:download', 7, 60], ['original:release', ORIGINAL]]);
  await again.click();
  await dialogOpen(page, '#link-dialog');
  await page.click('#link-dialog [data-cancel]');
  await page.waitForFunction(() => document.querySelector('#add-sounds').textContent === 'Agregar sonidos');
  assert.equal(sounds().length, 2);
  assert.deepEqual((await asked()).slice(-2), [['link:cancel'], ['original:release', ORIGINAL.replace(/1$/, '2')]]);
});

test('un link pegado mientras se guarda un tramo espera su turno', async (t) => {
  const { page, bring, asked, sounds, problems } = await openApp(t, {
    info: { title: 'Final 2022', duration: 8070, start: 60 }, audio: { file: fixture('gol.m4a'), ext: 'm4a' },
  });
  await bring();
  await dialogOpen(page, '#trim-dialog');
  const other = 'https://www.youtube.com/watch?v=otro';
  // En el mismo instante en que se cierra el editor, antes de que termine de guardar.
  await page.evaluate((link) => {
    document.querySelector('#trim-dialog').addEventListener('close', () => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', link);
      window.dispatchEvent(new ClipboardEvent('paste', { clipboardData }));
    }, { once: true });
  }, other);
  await page.click('#trim-dialog [data-again]');
  await dialogOpen(page, '#link-dialog');
  await waitForPads(page, 1);
  assert.equal(await page.inputValue('#link-dialog [name=link]'), other);
  assert.equal(await page.locator('#link-dialog [data-long]').isVisible(), false, 'no se mezcla con el video anterior');
  await page.click('#link-dialog [data-cancel]');
  await page.waitForSelector('#link-dialog [data-long]');
  assert.equal(await page.inputValue('#link-dialog [name=link]'), LINK);
  await page.click('#link-dialog [data-cancel]');
  await page.waitForFunction(() => document.querySelector('#add-sounds').textContent === 'Agregar sonidos');
  assert.equal(sounds().length, 1);
  assert.equal((await asked()).filter(([channel]) => channel === 'link:inspect').length, 1);
  assert.deepEqual(problems, []);
});

test('otro minuto se ofrece solo si el video no entró entero y hay algo para guardar', async (t) => {
  const { page, bring, asked } = await openApp(t, { info: { duration: 8070, start: 60 }, audio: { file: fixture('gol.m4a'), ext: 'm4a' } });
  const again = page.locator('#trim-dialog [data-again]');
  await bring();
  await dialogOpen(page, '#trim-dialog');
  await page.getByLabel('Dividir todo').check();
  assert.equal(await again.isEnabled(), true);
  await page.click('#trim-dialog [data-all]');
  assert.equal(await again.isEnabled(), false);
  await page.click('#trim-dialog [data-cancel]');
  await page.waitForFunction(() => document.querySelector('#add-sounds').textContent === 'Agregar sonidos');
  assert.deepEqual((await asked()).at(-1), ['original:release', ORIGINAL], 'cancelar el editor también borra lo bajado');

  const file = path.join(tempDir(t), 'partido.wav');
  writeLongWav(file, 15);
  await page.setInputFiles('#file-input', [file]);
  await dialogOpen(page, '#trim-dialog');
  assert.equal(await again.isVisible(), false);
});

test('un video largo con el momento en el link no pregunta nada', async (t) => {
  const { page, bring, asked, range } = await openApp(t, { info: { duration: 8070, start: 754 }, audio: { file: fixture('gol.m4a'), ext: 'm4a', offset: 753 } });
  await bring();
  await dialogOpen(page, '#trim-dialog');
  assert.deepEqual((await asked()).at(-1), ['link:download', 7, 754]);
  assert.equal((await range())[0], '1,00');
});

test('muestra el avance, y cancelar lo frena sin guardar nada', async (t) => {
  const { page, bring, asked, sounds } = await openApp(t, { hang: true });
  await bring();
  await page.waitForFunction(() => /descargador… 45 %/.test(document.querySelector('#link-dialog [data-progress]').textContent));
  assert.equal(await page.isDisabled('#link-dialog button[value=ok]'), true);
  await page.click('#link-dialog [data-cancel]');
  await dialogClosed(page, '#link-dialog');
  for (let i = 0; i < 40 && (await asked()).length < 2; i += 1) await page.waitForTimeout(50);
  assert.deepEqual((await asked()).at(-1), ['link:cancel']);
  assert.deepEqual(sounds(), []);
  await page.click('#add-link');
  assert.equal(await page.inputValue('#link-dialog [name=link]'), '', 'la próxima vez empieza de cero');
  assert.equal(await page.isDisabled('#link-dialog button[value=ok]'), false);
});

test('si falla, dice por qué y se puede reintentar sin volver a pegar el link', async (t) => {
  const { page, bring } = await openApp(t, { errors: ['El video no es público.'], audio: { file: fixture('gol.m4a'), ext: 'm4a' } });
  await bring();
  await page.waitForFunction(() => document.querySelector('#link-dialog [data-error]').textContent === 'El video no es público.');
  assert.equal(await page.inputValue('#link-dialog [name=link]'), LINK);
  await page.click('#link-dialog button[value=ok]');
  await dialogOpen(page, '#trim-dialog');
});

test('pegar un link sobre el tablero abre la ventana con el link puesto', async (t) => {
  const { page } = await openApp(t);
  const paste = (text) => page.evaluate((value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', value);
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, text);
  await paste('hola, ¿cómo va?');
  assert.equal(await page.locator('#link-dialog[open]').count(), 0);
  await paste(` ${LINK}\n`);
  await dialogOpen(page, '#link-dialog');
  assert.equal(await page.inputValue('#link-dialog [name=link]'), LINK);
});

test('Ctrl + V le avisa a la ventana aunque no haya ningún campo elegido', { skip: process.platform === 'darwin' && 'En Mac lo hace el menú' }, async (t) => {
  const { page } = await openApp(t);
  // Se frena antes de que lo vea la app: lo que haya copiado quien corre la prueba no tiene que importar.
  await page.evaluate(() => {
    window.addEventListener('paste', (event) => {
      event.stopImmediatePropagation();
      window.pasted = true;
    }, { capture: true });
  });
  await page.keyboard.press('Control+V');
  await page.waitForFunction(() => window.pasted);
});

test('pegado desde Favoritos, va al último tablero', async (t) => {
  const { page, profile } = await openApp(t, { audio: { file: fixture('gol.m4a'), ext: 'm4a' } });
  await newBoard(page, 'Relatos');
  await page.click('#favorites-tab');
  await page.waitForFunction(() => document.querySelector('#board-name').textContent === 'Favoritos');
  assert.equal(await page.isVisible('#add-link'), false);
  await page.evaluate((value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', value);
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
  }, LINK);
  await page.keyboard.press('Enter');
  await dialogOpen(page, '#trim-dialog');
  await page.click('#trim-dialog button[value=ok]');
  await waitForPads(page, 1);
  assert.equal(await page.textContent('#board-name'), 'Relatos');
  assert.deepEqual(savedState(profile).boards.map((board) => board.sounds.length), [0, 1]);
});

test('un audio de tres segundos también se edita, entero o en partes', async (t) => {
  const file = path.join(tempDir(t), 'corto.wav');
  writeLongWav(file, 3);
  const { page, bring, range, sounds, problems } = await openApp(t, { info: { duration: 3 }, audio: { file, ext: 'wav' } });
  await bring();
  await dialogOpen(page, '#trim-dialog');
  assert.deepEqual(await range(), ['0,00', '3,00']);
  await page.getByLabel('Dividir todo').check();
  await page.fill('#trim-dialog [name=size]', '1,5');
  await page.click('#trim-dialog [data-divide]');
  await page.click('#trim-dialog button[value=ok]');
  await waitForPads(page, 2);
  assert.deepEqual(sounds().map(({ name, duration }) => [name, duration]), [['Gol del Diego 1', 1.5], ['Gol del Diego 2', 1.5]]);
  assert.deepEqual(problems, []);
});

test('de un video queda solo el sonido', async (t) => {
  const { page, bring, sounds, audioOf } = await openApp(t, { audio: { file: fixture('gol.m4a'), ext: 'mp4', convert: true } });
  await bring();
  await dialogOpen(page, '#trim-dialog');
  await page.click('#trim-dialog button[value=ok]');
  await waitForPads(page, 1);
  assert.equal(audioOf(sounds()[0]).toString('latin1', 0, 4), 'RIFF');
});

test('si el video no se puede leer, lo dice', async (t) => {
  const file = path.join(tempDir(t), 'roto.mp4');
  fs.writeFileSync(file, Buffer.alloc(2000));
  const { page, bring, sounds } = await openApp(t, { audio: { file, ext: 'mp4', convert: true } });
  await bring();
  await page.waitForFunction(() => /«Gol del Diego».*no tenga sonido/.test(document.querySelector('#toasts').textContent));
  assert.deepEqual(sounds(), []);
});

test('el pedazo de un video largo suena justo desde el momento elegido', async (t) => {
  const file = path.join(tempDir(t), 'pedazo.m4a');
  // En cada segundo del original suena un tono distinto: 300 Hz más 100 por segundo.
  const { bytes, start, offset } = await cutFragments(fixture('fragmentado.m4a'), 13, 9);
  fs.writeFileSync(file, bytes);
  const { page, bring, range, sounds, audioOf, problems } = await openApp(t, {
    info: { duration: 8070, start: 13 }, audio: { file, ext: 'm4a', offset: start },
  });
  await bring();
  await dialogOpen(page, '#trim-dialog');
  assert.equal((await range())[0], offset.toFixed(2).replace('.', ','));
  await page.fill('#trim-dialog [name=end]', String((offset + 3).toFixed(2)));
  await page.press('#trim-dialog [name=end]', 'Enter');
  await page.click('#trim-dialog button[value=ok]');
  await waitForPads(page, 1);
  const wav = audioOf(sounds()[0]);
  const [channels, rate] = [wav.readUInt16LE(22), wav.readUInt32LE(24)];
  const hertz = (from) => {
    const at = (i) => wav.readInt16LE(44 + (Math.round(from * rate) + i) * channels * 2);
    let crossings = 0;
    for (let i = 1; i < rate / 2; i += 1) if (at(i - 1) < 0 && at(i) >= 0) crossings += 1;
    return crossings * 2;
  };
  for (const second of [0, 1, 2]) {
    const expected = 300 + 100 * (13 + second);
    assert.ok(Math.abs(hertz(second + 0.25) - expected) < 40, `segundo ${second}: ${hertz(second + 0.25)} Hz en vez de ${expected}`);
  }
  assert.deepEqual(problems, []);
});

/**
 * Un perfil con un sonido de un video que ya se había bajado. Contesta la app de verdad: si intentara
 * bajarlo, primero tendría que ir a buscar el descargador, y quedaría su carpeta.
 */
async function openWithSaved(t, { file, ext, link, video, duration, cut }) {
  const profile = newProfile(t);
  const state = savedState(profile);
  const sound = randomUUID();
  for (const [folder, name, from] of [['audio', `${sound}.wav`, fixture('bocina.wav')], ['originales', `${ORIGINAL}.${ext}`, file]]) {
    fs.mkdirSync(path.join(profile, folder), { recursive: true });
    fs.copyFileSync(from, path.join(profile, folder, name));
  }
  state.boards[0].sounds = [{ id: sound, name: 'gol', file: `${sound}.wav`, duration: 1.5, cut: { original: ORIGINAL, ...cut } }];
  state.originals = [{ id: ORIGINAL, ext, title: 'Final 2022', link, video, duration }];
  fs.writeFileSync(path.join(profile, 'botonera.json'), JSON.stringify(state));
  const session = await launch(t, profile);
  await waitForPads(session.page, 1);
  return {
    ...session,
    profile,
    downloads: () => fs.existsSync(path.join(profile, 'descargador')),
    async bring(pasted) {
      await session.page.click('#add-link');
      await session.page.fill('#link-dialog [name=link]', pasted);
      await session.page.keyboard.press('Enter');
    },
  };
}

test('un link que ya se bajó se abre sin bajarlo de nuevo, aunque esté escrito distinto', async (t) => {
  const file = path.join(tempDir(t), 'partido.wav');
  writeLongWav(file, 30);
  const { page, profile, bring, downloads, problems } = await openWithSaved(t, {
    file, ext: 'wav', link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', video: 'youtube:dQw4w9WgXcQ', duration: 30, cut: { start: 1, end: 2 },
  });
  await bring('https://youtu.be/dQw4w9WgXcQ?si=abc&t=12');
  await dialogOpen(page, '#trim-dialog');
  assert.equal(await page.inputValue('#trim-dialog [name=name]'), 'Final 2022');
  assert.equal(await page.inputValue('#trim-dialog [name=start]'), '12,00');
  assert.match(await page.textContent('#toasts'), /no lo bajé de nuevo/);
  await page.click('#trim-dialog button[value=ok]');
  await waitForPads(page, 2);
  const { originals, boards } = savedState(profile);
  assert.equal(originals.length, 1);
  assert.deepEqual(boards[0].sounds[1].cut, { original: ORIGINAL, start: 12, end: 22 });
  assert.equal(downloads(), false);
  assert.deepEqual(problems, []);
});

test('de un video largo que ya se bajó se elige el minuto en el momento, y el tramo queda ubicado en el video entero', async (t) => {
  // Dura 24 segundos, en fragmentos, pero dice que son más de dos horas.
  const { page, profile, bring, downloads, problems } = await openWithSaved(t, {
    file: fixture('fragmentado.m4a'), ext: 'm4a', link: 'https://www.tiktok.com/@a/video/1', video: 'tiktok:1', duration: 8070, cut: { start: 1, end: 2 },
  });
  await bring('https://www.tiktok.com/@a/video/1');
  await page.waitForSelector('#link-dialog [data-long]');
  await page.fill('#link-dialog [name=moment]', '0:13');
  await page.keyboard.press('Enter');
  await dialogOpen(page, '#trim-dialog');
  await page.click('#trim-dialog button[value=ok]');
  await waitForPads(page, 2);
  const { cut } = savedState(profile).boards[0].sounds[1];
  assert.ok(Math.abs(cut.start - 13) < 0.001, String(cut.start));
  assert.equal(downloads(), false);
  assert.equal(fs.readdirSync(path.join(profile, 'originales')).length, 1);
  assert.deepEqual(problems, []);
});
