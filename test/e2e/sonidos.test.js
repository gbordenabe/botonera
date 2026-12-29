import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FIXTURES, addFiles, fixture, launch, meter, newProfile, pad, savedState, tempDir, useRealMonitor, waitForPads, waitQuiet,
  writeLongWav,
} from './helpers.js';

test('importa los cinco formatos y todo sigue igual después de borrar los originales y reabrir', async (t) => {
  const profile = newProfile(t);
  const originals = tempDir(t);
  const files = FIXTURES.map((name) => {
    fs.copyFileSync(fixture(name), path.join(originals, name));
    return path.join(originals, name);
  });
  const first = await launch(t, profile);
  await addFiles(first.page, files);
  await first.page.click('#new-board');
  await first.page.fill('#name-dialog input', 'Fútbol');
  await first.page.click('#name-dialog button[value=ok]');
  await first.page.waitForFunction(() => document.querySelector('#board-name').textContent === 'Fútbol');
  await first.page.click('#board-list li:first-child button');
  await waitForPads(first.page, 5);

  await pad(first.page, 'gol').getByText('Editar').click();
  await first.page.fill('#sound-dialog [name=name]', 'Gol del Diego');
  await first.page.click('#sound-dialog [data-color=celeste]');
  await first.page.locator('#sound-dialog [name=volume]').fill('0.6');
  await first.page.click('#sound-dialog [data-cancel]');
  await first.page.click('#mic-mute');
  await first.page.locator('#mic-volume').fill('1.35');
  await first.page.waitForTimeout(200);
  assert.deepEqual(first.problems, []);
  await first.close();
  fs.rmSync(originals, { recursive: true });

  const second = await launch(t, profile);
  await waitForPads(second.page, 5);
  assert.deepEqual(await second.page.locator('#board-list button').allTextContents(), ['Mi tablero', 'Fútbol']);
  const names = await second.page.locator('.pad-name').allTextContents();
  assert.deepEqual(names, ['bocina', 'risas', 'grillo', 'Gol del Diego', 'aplausos']);
  assert.equal(await pad(second.page, 'Gol del Diego').getAttribute('data-color'), 'celeste');
  assert.equal(await second.page.textContent('#mic-mute'), 'Activar mi voz');
  assert.equal(await second.page.inputValue('#mic-volume'), '1.35');
  assert.equal(savedState(profile).boards[0].sounds[3].volume, 0.6);
  for (const name of names) {
    await pad(second.page, name).locator('.pad-key').click();
    await second.page.waitForTimeout(150);
    assert.ok(await meter(second.page, '#sounds-meter') > 0.3, `${name} no suena`);
    await second.page.click('#stop-all');
    await second.page.waitForTimeout(120);
  }
  assert.deepEqual(second.problems, []);
});

test('arrastrar archivos los agrega y los que no sirven avisan sin frenar al resto', async (t) => {
  const { page } = await launch(t, newProfile(t));
  const drop = (items) => page.evaluate((list) => {
    const data = new DataTransfer();
    for (const { name, bytes } of list) data.items.add(new File([Uint8Array.from(bytes)], name));
    const target = document.querySelector('#board');
    for (const type of ['dragover', 'drop']) {
      target.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
    }
  }, items);
  await drop([
    { name: 'notas.txt', bytes: [104, 111, 108, 97] },
    { name: 'roto.mp3', bytes: [1, 2, 3, 4, 5, 6, 7, 8] },
    { name: 'risas.mp3', bytes: [...fs.readFileSync(fixture('risas.mp3'))] },
  ]);
  await waitForPads(page, 1);
  const messages = await page.locator('.toast').allTextContents();
  assert.ok(messages.some((text) => text.includes('notas.txt') && text.includes('formato')), messages.join());
  assert.ok(messages.some((text) => text.includes('roto.mp3') && text.includes('leer')), messages.join());
  assert.equal(await page.locator('.board.dropping').count(), 0);
});

test('reproducir de nuevo reinicia, distintos se superponen y detener los frena', async (t) => {
  const { page } = await launch(t, newProfile(t));
  await useRealMonitor(page);
  await addFiles(page, [fixture('bocina.wav'), fixture('grillo.ogg')]);
  const key = pad(page, 'bocina').locator('.pad-key');
  const progress = () => pad(page, 'bocina').evaluate((node) => Number(node.style.getPropertyValue('--progress')));
  await key.click();
  await page.waitForTimeout(900);
  const before = await progress();
  await key.click();
  await page.waitForTimeout(60);
  const after = await progress();
  assert.ok(before > 0.4 && after < 0.25, `${before} → ${after}`);

  await pad(page, 'grillo').locator('.pad-key').click();
  assert.equal(await page.locator('.pad.playing').count(), 2);
  await page.click('#stop-all');
  assert.equal(await page.locator('.pad.playing').count(), 0);
  await waitQuiet(page);

  await key.click();
  await page.waitForTimeout(2300);
  assert.equal(await page.locator('.pad.playing').count(), 0, 'tiene que terminar solo');
});

const playingNames = (page) => page.locator('.pad.playing .pad-name').allTextContents();
const waitPlaying = (page, name) => page.waitForFunction(
  (expected) => [...document.querySelectorAll('.pad.playing .pad-name')].map((node) => node.textContent).join() === expected, name,
);

test('sin cable, un sonido termina cuando se deja de escuchar, aunque la salida muda vaya más lenta', async (t) => {
  const { page } = await launch(t, newProfile(t), {
    // Según cómo esté la computadora, el reloj de la salida muda atrasa. Acá, siempre a la mitad.
    init: () => {
      const { start } = AudioBufferSourceNode.prototype;
      AudioBufferSourceNode.prototype.start = function slow(...args) {
        if (typeof this.context.sinkId === 'object') this.playbackRate.value = 0.5;
        return start.apply(this, args);
      };
    },
  });
  await useRealMonitor(page);
  await addFiles(page, [fixture('bocina.wav'), fixture('risas.mp3')]);
  await page.click('#queue');
  await pad(page, 'bocina').locator('.pad-key').click();
  await pad(page, 'risas').locator('.pad-key').click();
  await page.waitForTimeout(2400);
  assert.deepEqual(await playingNames(page), ['risas']);
  await page.waitForTimeout(2200);
  assert.deepEqual(await playingNames(page), []);
});

const turns = (page) => page.locator('.pad').evaluateAll((pads) => Object.fromEntries(pads
  .filter((node) => !node.querySelector('.pad-turn').hidden)
  .map((node) => [node.querySelector('.pad-name').textContent, node.querySelector('.pad-turn').textContent])));

test('en cola, cada sonido espera a que termine el anterior', async (t) => {
  const profile = newProfile(t);
  const { app, page, problems, close } = await launch(t, profile);
  await addFiles(page, [fixture('bocina.wav'), fixture('risas.mp3'), fixture('grillo.ogg')]);
  const key = (name) => pad(page, name).locator('.pad-key');
  await page.getByRole('button', { name: 'En cola', description: 'Suenan de a uno, en orden' }).click();
  assert.equal(await page.getAttribute('#queue', 'aria-pressed'), 'true');
  // Todo lo que suena junto en algún momento: nunca tiene que haber dos.
  await page.evaluate(() => {
    window.most = 0;
    setInterval(() => { window.most = Math.max(window.most, document.querySelectorAll('.pad.playing').length); }, 10);
  });
  await key('bocina').click();
  await key('risas').click();
  // Un atajo también espera.
  const grillo = savedState(profile).boards[0].sounds[2].id;
  await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.getAllWindows()[0].webContents.send('shortcut:fired', id), grillo);
  await key('risas').click();
  await page.waitForFunction(() => document.querySelector('#queue').textContent.includes('3'));
  assert.deepEqual(await playingNames(page), ['bocina']);
  assert.deepEqual(await turns(page), { risas: '1, 3', grillo: '2' });

  await waitPlaying(page, 'risas');
  assert.deepEqual(await turns(page), { risas: '2', grillo: '1' });
  await waitPlaying(page, 'grillo');
  await waitPlaying(page, 'risas');
  assert.deepEqual(await turns(page), {});
  assert.equal(await page.evaluate(() => window.most), 1);
  await page.waitForFunction(() => !document.querySelector('.pad.playing'));
  assert.deepEqual(problems, []);
  await close();

  const again = await launch(t, profile);
  assert.equal(await again.page.getAttribute('#queue', 'aria-pressed'), 'true', 'el modo queda guardado');
});

test('detener vacía la cola, apagarla deja salir a los que esperaban y «Solo yo» no espera', async (t) => {
  const { page } = await launch(t, newProfile(t));
  await addFiles(page, [fixture('bocina.wav'), fixture('risas.mp3'), fixture('grillo.ogg')]);
  const key = (name) => pad(page, name).locator('.pad-key');
  await page.click('#queue');
  await key('bocina').click();
  await key('risas').click();
  await pad(page, 'grillo').getByText('Solo yo').click();
  await waitPlaying(page, 'bocina,grillo');
  await page.getByRole('button', { name: 'Detener audio actual' }).click();
  await page.waitForTimeout(400);
  assert.deepEqual(await playingNames(page), []);
  assert.deepEqual(await turns(page), {});

  await key('bocina').click();
  await key('risas').click();
  await page.click('#queue');
  await key('grillo').click();
  await waitPlaying(page, 'bocina,grillo');
  assert.deepEqual(await turns(page), { risas: '1' });
  await waitPlaying(page, 'risas');

  // Borrar uno que espera lo saca de la cola.
  await page.click('#stop-all');
  await page.click('#queue');
  await key('bocina').click();
  await key('risas').click();
  await key('grillo').click();
  await pad(page, 'risas').getByText('Editar').click();
  await page.click('#sound-dialog [data-archive]');
  await waitForPads(page, 2);
  assert.deepEqual(await turns(page), { grillo: '1' });
  await waitPlaying(page, 'grillo');
});

test('«Solo yo» suena en el monitor y no en el aire', async (t) => {
  const { page } = await launch(t, newProfile(t));
  await addFiles(page, [fixture('bocina.wav')]);
  await pad(page, 'bocina').getByText('Solo yo').click();
  let air = 0;
  let monitor = 0;
  for (let i = 0; i < 10; i += 1) {
    await page.waitForTimeout(50);
    air = Math.max(air, await meter(page, '#sounds-meter'));
    monitor = Math.max(monitor, await meter(page, '#monitor-meter'));
  }
  assert.equal(air, 0);
  assert.ok(monitor > 0.1, `monitor ${monitor}`);
});

test('el volumen de los sonidos cambia lo que se manda y también lo que se escucha', async (t) => {
  const monitorVolume = 0.03;
  const { page } = await launch(t, newProfile(t, { monitorVolume }));
  const tone = path.join(tempDir(t), 'tono.wav');
  writeLongWav(tone, 9);
  await addFiles(page, [tone]);
  const levels = async (volume) => {
    await page.locator('#sounds-volume').fill(volume);
    await page.waitForTimeout(400);
    return { sent: await meter(page, '#sounds-meter'), heard: await meter(page, '#monitor-meter') };
  };
  // El medidor va de 0 a 1 en 60 dB.
  const decibels = (gain) => (20 * Math.log10(gain)) / 60;
  const near = (value, expected) => assert.ok(Math.abs(value - expected) < 0.02, `${value} en vez de ${expected}`);

  await pad(page, 'tono').locator('.pad-key').click();
  const loud = await levels('1');
  const soft = await levels('0.25');
  near(soft.sent - loud.sent, decibels(0.25));
  near(soft.heard - loud.heard, decibels(0.25));
  // Al 100 % del monitor la diferencia sería cero: se escucha igual que lo que sale.
  near(loud.heard - loud.sent, decibels(monitorVolume));

  await page.click('#stop-all');
  await pad(page, 'tono').getByText('Solo yo').click();
  near((await levels('0.5')).heard - loud.heard, decibels(0.5));
  assert.equal((await levels('0')).heard, 0);
});

test('un ajuste hecho mientras se guarda otra cosa no se pierde', async (t) => {
  const profile = newProfile(t);
  const { page } = await launch(t, profile);
  await page.click('#new-board');
  await page.fill('#name-dialog input', 'Otro');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#board-name').textContent === 'Otro');
  // En el mismo instante: la respuesta del cambio de tablero trae los ajustes de antes de silenciar.
  await page.evaluate(() => {
    document.querySelector('#board-list li:first-child button').click();
    document.querySelector('#mic-mute').click();
  });
  await page.waitForFunction(() => document.querySelector('#board-name').textContent === 'Mi tablero');
  await page.locator('#sounds-volume').fill('0.5');
  await page.waitForTimeout(300);
  assert.equal(await page.textContent('#mic-mute'), 'Activar mi voz');
  assert.equal(await meter(page, '#mic-meter'), 0);
  assert.equal(savedState(profile).settings.micMuted, true);
});

test('detener también frena un sonido que todavía está cargando', async (t) => {
  const profile = newProfile(t);
  const first = await launch(t, profile);
  await addFiles(first.page, [fixture('risas.mp3')]);
  await first.close();
  const { page } = await launch(t, profile, {
    init: () => {
      const { decodeAudioData } = BaseAudioContext.prototype;
      BaseAudioContext.prototype.decodeAudioData = async function slow(bytes) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        return decodeAudioData.call(this, bytes);
      };
    },
  });
  await page.evaluate(() => {
    document.querySelector('.pad-key').click();
    document.querySelector('#stop-all').click();
  });
  await page.waitForTimeout(1000);
  assert.equal(await page.locator('.pad.playing').count(), 0);
  await page.click('.pad-key');
  await page.waitForSelector('.pad.playing');
});

test('un volumen que se está moviendo no vuelve solo a su lugar', async (t) => {
  const profile = newProfile(t);
  const { page } = await launch(t, profile);
  const box = await page.locator('#sounds-volume').boundingBox();
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height / 2);
  await page.mouse.down();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(400);
  await page.mouse.up();
  await page.waitForTimeout(200);
  const { soundsVolume } = savedState(profile).settings;
  assert.ok(soundsVolume > 0.15 && soundsVolume < 0.35, String(soundsVolume));
});

test('renombrar y borrar tableros y sonidos pide confirmación y limpia los audios', async (t) => {
  const profile = newProfile(t);
  const { page } = await launch(t, profile);
  const audios = () => fs.readdirSync(path.join(profile, 'audio')).length;
  assert.equal(await page.isDisabled('#delete-board'), true);
  await addFiles(page, [fixture('bocina.wav'), fixture('risas.mp3')]);
  assert.equal(audios(), 2);

  await pad(page, 'risas').getByText('Editar').click();
  await page.click('#sound-dialog [data-delete]');
  await page.click('#confirm-dialog [data-cancel]');
  assert.equal(audios(), 2);
  await page.click('#sound-dialog [data-delete]');
  await page.click('#confirm-dialog button[value=ok]');
  await waitForPads(page, 1);
  assert.equal(audios(), 1);

  await page.click('#rename-board');
  await page.fill('#name-dialog input', 'Memes');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#board-name').textContent === 'Memes');
  await page.click('#new-board');
  await page.fill('#name-dialog input', 'Otro');
  await page.keyboard.press('Enter');
  await waitForPads(page, 0);
  await page.click('#board-list li:first-child button');
  await waitForPads(page, 1);
  await page.click('#delete-board');
  await page.click('#confirm-dialog button[value=ok]');
  await page.waitForFunction(() => document.querySelector('#board-name').textContent === 'Otro');
  assert.equal(audios(), 0);
  assert.equal(savedState(profile).boards.length, 1);
});

test('si falta el audio de un sonido, el pad lo dice y la app sigue', async (t) => {
  const profile = newProfile(t);
  const first = await launch(t, profile);
  await addFiles(first.page, [fixture('bocina.wav'), fixture('risas.mp3')]);
  await first.close();
  fs.rmSync(path.join(profile, 'audio', savedState(profile).boards[0].sounds[0].file));
  const { page } = await launch(t, profile);
  await page.waitForSelector('.pad-problem');
  assert.equal(await page.locator('.pad-problem').count(), 1);
  await pad(page, 'risas').locator('.pad-key').click();
  assert.equal(await page.locator('.pad.playing').count(), 1);
});
