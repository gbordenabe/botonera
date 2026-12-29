import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { encodeWav } from '../../src/renderer/wav.js';
import { COLORS, SHADES } from '../../src/shared/limits.js';
import { shadeOf } from '../../src/shared/split.js';
import { addFiles, fixture, launch, newProfile, sampleAt, savedState, tempDir, waitForPads, writeLongWav } from './helpers.js';

async function openEditor(t, seconds) {
  const profile = newProfile(t);
  const file = path.join(tempDir(t), 'partido.wav');
  writeLongWav(file, seconds);
  const session = await launch(t, profile);
  await session.page.setInputFiles('#file-input', [file]);
  await session.page.waitForSelector('#trim-dialog[open]', { timeout: 15000 });
  const field = (name) => session.page.locator(`#trim-dialog [name=${name}]`);
  const range = async () => [await field('start').inputValue(), await field('end').inputValue()];
  const saveAll = async (count) => {
    await session.page.click('#trim-dialog button[value=ok]');
    await waitForPads(session.page, count);
    return savedState(profile).boards[0].sounds
      .map((sound) => ({ sound, wav: fs.readFileSync(path.join(profile, 'audio', sound.file)) }));
  };
  const save = async () => (await saveAll(1))[0];
  /** Arrastra sobre la onda, que muestra 30 s, de un segundo a otro. */
  const drag = async (from, to, offset = 0) => {
    const box = await session.page.locator('[data-wave]').boundingBox();
    const at = (second) => box.x + (second / 30) * box.width;
    await session.page.mouse.move(at(from) + offset, box.y + 60);
    await session.page.mouse.down();
    await session.page.mouse.move((at(from) + at(to)) / 2, box.y + 60);
    await session.page.mouse.move(at(to), box.y + 60);
    await session.page.mouse.up();
  };
  return { ...session, profile, field, range, save, saveAll, drag };
}

const toNumber = (text) => Number(text.replace(',', '.'));
const assertNear = (values, expected) => {
  const close = values.length === expected.length && values.every((value, i) => Math.abs(value - expected[i]) < 0.3);
  assert.ok(close, `${values} en vez de ${expected}`);
};

/** Lo mismo, ya en «Varias partes». */
async function openParts(t, seconds) {
  const session = await openEditor(t, seconds);
  const { page } = session;
  await page.getByLabel('Varias partes').check();
  const row = (number) => page.locator('.part').nth(number - 1);
  const lengths = () => page.locator('.part input[type=text]').evaluateAll((inputs) => inputs.map((input) => input.value));
  const setLength = async (number, text) => {
    await row(number).locator('input[type=text]').fill(text);
    await row(number).locator('input[type=text]').press('Enter');
  };
  const saveButton = page.locator('#trim-dialog button[value=ok]');
  return { ...session, row, lengths, setLength, saveButton };
}

/** Compara el WAV guardado con la señal original desde `start`. */
function assertCameFrom(wav, start, seconds) {
  assert.equal(wav.readUInt32LE(24), 48000);
  assert.equal(wav.readUInt32LE(40), seconds * 48000 * 4, 'duración guardada');
  for (let frame = 0; frame < seconds * 48000; frame += 997) {
    const saved = wav.readInt16LE(44 + frame * 4) / 32768;
    assert.ok(Math.abs(saved - sampleAt(start * 48000 + frame)) < 0.001, `muestra ${frame}`);
  }
}

test('los campos numéricos eligen el tramo exacto que se guarda', async (t) => {
  const { page, field, range, save, problems } = await openEditor(t, 30);
  assert.deepEqual(await range(), ['0,00', '30,00']);
  await field('start').fill('12.5');
  await field('start').press('Enter');
  assert.deepEqual(await range(), ['12,50', '30,00']);
  await field('end').fill('15,5');
  await field('end').press('Tab');
  assert.deepEqual(await range(), ['12,50', '15,50']);
  assert.equal(await page.textContent('[data-length]'), 'Dura 3,00 s');
  await field('start').fill('cualquiera');
  await field('start').press('Tab');
  assert.deepEqual(await range(), ['12,50', '15,50']);
  await field('name').fill('Relato');
  const { sound, wav } = await save();
  assert.equal(sound.name, 'Relato');
  assert.equal(sound.duration, 3);
  assertCameFrom(wav, 12.5, 3);
  assert.deepEqual(problems, []);
});

test('los bordes y el tramo se arrastran, y nunca pasa de un minuto', async (t) => {
  const { page, field, range, save, drag } = await openEditor(t, 90);
  const near = async (...expected) => assertNear((await range()).map(toNumber), expected);
  await near(0, 10);
  await drag(0, 4, -5);
  await near(4, 10);
  await drag(10, 20, 5);
  await near(4, 20);
  await drag(15, 12);
  await near(1, 17);
  await field('end').fill('80');
  await field('end').press('Enter');
  assert.deepEqual(await range(), ['20,00', '1:20,00']);
  assert.equal(await page.textContent('[data-length]'), 'Dura 60,00 s');
  // Un tramo tan largo no entra en los 30 segundos que se ven: la onda se aleja para mostrarlo entero.
  const edges = () => page.locator('[data-wave]').evaluate(({ style }) => ['--start', '--end']
    .map((name) => parseFloat(style.getPropertyValue(name))));
  const [start, end] = await edges();
  assert.ok(start >= 0 && end <= 100 && end - start > 70, `${start} % a ${end} %`);
  const { sound } = await save();
  assert.equal(sound.duration, 60);
});

test('un audio de menos de un minuto se guarda entero y sin convertir, o dividido como se pida', async (t) => {
  const profile = newProfile(t);
  const file = path.join(tempDir(t), 'jingle.wav');
  const samples = Float32Array.from({ length: 40 * 44100 }, (_, frame) => sampleAt(frame));
  // A 44,1 kHz: si se convirtiera, quedaría a 48.
  fs.writeFileSync(file, new Uint8Array(encodeWav([samples], 44100)));
  const { page, problems } = await launch(t, profile);
  const open = async () => {
    await page.setInputFiles('#file-input', [file]);
    await page.waitForSelector('#trim-dialog[open]', { timeout: 15000 });
  };
  await open();
  await page.click('#trim-dialog button[value=ok]');
  await waitForPads(page, 1);
  const [whole] = savedState(profile).boards[0].sounds;
  assert.deepEqual([whole.name, whole.duration], ['jingle', 40]);
  assert.ok(fs.readFileSync(path.join(profile, 'audio', whole.file)).equals(fs.readFileSync(file)));

  await open();
  await page.getByLabel('Varias partes').check();
  await page.fill('#trim-dialog [name=size]', '23');
  await page.getByRole('button', { name: 'Dividir', exact: true }).click();
  const lengths = await page.locator('.part input[type=text]').evaluateAll((inputs) => inputs.map((input) => input.value));
  assert.deepEqual(lengths, ['23,00', '17,00']);
  await page.click('#trim-dialog button[value=ok]');
  await waitForPads(page, 3);
  assert.deepEqual(savedState(profile).boards[0].sounds.map((sound) => sound.duration), [40, 23, 17]);
  assert.deepEqual(problems, []);
});

test('«Otra duración» también vale si se guarda sin tocar «Dividir», y avisa si no se entiende', async (t) => {
  const { page, field, lengths, saveAll } = await openParts(t, 40);
  const divide = page.getByRole('button', { name: 'Dividir', exact: true });
  const summary = page.locator('[data-summary]');
  for (const bad of ['abc', '']) {
    await field('size').fill(bad);
    await divide.click();
    assert.match(await summary.textContent(), /segundos.*por ejemplo, 23/, bad);
    assert.equal((await lengths()).length, 4);
  }
  await field('size').fill('23 s');
  const saved = await saveAll(2);
  assert.deepEqual(saved.map(({ sound }) => sound.duration), [23, 17]);
});

/** Color de fondo de cada sonido en pantalla: su luminancia, de 0 a 1. */
const luminances = (page) => page.locator('.pad-key').evaluateAll((keys) => keys.map((key) => {
  const canvas = new OffscreenCanvas(1, 1).getContext('2d');
  canvas.fillStyle = getComputedStyle(key).backgroundColor;
  canvas.fillRect(0, 0, 1, 1);
  const [red, green, blue] = [...canvas.getImageData(0, 0, 1, 1).data].map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}));

test('las partes de un audio comparten color, cada una más oscura, y el audio siguiente toma otro', async (t) => {
  const { page, saveAll } = await openParts(t, 40);
  const saved = await saveAll(4);
  assert.deepEqual(saved.map(({ sound }) => sound.color), Array(4).fill('amarillo'));
  await addFiles(page, [fixture('bocina.wav')]);
  const colors = await page.locator('.pad').evaluateAll((pads) => pads.map((node) => node.dataset.color));
  assert.deepEqual(colors, ['amarillo', 'amarillo', 'amarillo', 'amarillo', 'naranja']);
  const parts = (await luminances(page)).slice(0, 4);
  for (const [i, value] of parts.slice(1).entries()) {
    assert.ok(parts[i] - value > 0.02, `la parte ${i + 2} no se distingue de la anterior: ${parts}`);
  }

  // Al cambiarle el color a la última, sigue siendo la más oscura, y las muestras ya lo adelantan.
  await page.locator('.pad').nth(3).getByText('Editar').click();
  await page.click('#sound-dialog [data-color=azul]');
  await page.click('#sound-dialog [data-cancel]');
  await page.waitForFunction(() => document.querySelectorAll('.pad')[3].dataset.color === 'azul');
  const shade = await page.locator('.pad').nth(3).evaluate((node) => Number(node.style.getPropertyValue('--shade')));
  assert.ok(Math.abs(shade - SHADES.darkest) < 0.001, String(shade));

  // El nombre se tiene que leer en el tono más oscuro de cualquier color.
  const text = 0.0104; // #151b1e
  for (const color of COLORS) {
    await page.locator('.pad').nth(3).evaluate((node, value) => { node.dataset.color = value; }, color);
    const contrast = ((await luminances(page))[3] + 0.05) / (text + 0.05);
    assert.ok(contrast >= 4.5, `${color}: ${contrast.toFixed(2)}`);

    // Y con seis partes, cada una se distingue de la que sigue, también en los colores casi blancos.
    const tones = [];
    for (let i = 0; i < 6; i += 1) {
      await page.locator('.pad').nth(3).evaluate((node, value) => node.style.setProperty('--shade', value), shadeOf(i, 6));
      tones.push((await luminances(page))[3]);
    }
    assert.ok(tones.every((tone, i) => i === 0 || tones[i - 1] - tone > 0.01), `${color}: ${tones.map((tone) => tone.toFixed(3))}`);
  }
});

test('sugiere partes de 5 segundos a un minuto, y la onda se aleja si no entran', async (t) => {
  const { page, lengths, setLength } = await openParts(t, 100);
  const sizes = page.locator('[data-sizes] button');
  assert.deepEqual(await sizes.allTextContents(), ['5 s', '10 s', '15 s', '20 s', '30 s', '1 min']);
  const chosen = () => page.locator('[data-sizes] [aria-pressed=true]').allTextContents();
  assert.deepEqual(await chosen(), ['10 s']);
  const visible = () => page.locator('.wave-part:visible').allTextContents();
  assert.deepEqual(await visible(), ['1', '2', '3']);

  await page.getByRole('button', { name: '1 min', exact: true }).click();
  assert.deepEqual(await lengths(), ['60,00', '40,00']);
  assert.deepEqual(await chosen(), ['1 min']);
  assert.equal(await page.locator('.wave-edge').first().isVisible(), true, 'el final de la parte tiene que quedar a mano');
  await page.getByRole('button', { name: '5 s', exact: true }).click();
  assert.deepEqual(await visible(), ['1', '2', '3', '4', '5', '6']);

  await setLength(1, '75');
  assert.deepEqual((await lengths()).slice(0, 2), ['60,00', '5,00'], 'un minuto como mucho');
  assert.deepEqual(await chosen(), [], 'ya no son todas iguales');
});

test('en archivos largos la vista general lleva al tramo', async (t) => {
  const { page, range, save } = await openEditor(t, 120);
  const box = await page.locator('[data-overview]').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + 20);
  const [start] = await range();
  assert.ok(/^5[45],/.test(start), start);
  await page.focus('#trim-dialog [data-drag=start]');
  await page.keyboard.press('Shift+ArrowRight');
  const [moved] = await range();
  assert.ok(/^5[56],/.test(moved), moved);
  const { sound } = await save();
  assert.ok(sound.duration > 8.5 && sound.duration < 9.5);
});

test('divide en varias partes que encajan y guarda solo las tildadas', async (t) => {
  const { page, row, lengths, setLength, saveButton, saveAll, problems } = await openParts(t, 40);
  assert.deepEqual(await lengths(), ['10,00', '10,00', '10,00', '10,00']);
  await page.getByRole('button', { name: '5 s', exact: true }).click();
  assert.equal((await lengths()).length, 8);
  await page.getByRole('button', { name: '10 s', exact: true }).click();
  await setLength(1, '5');
  await setLength(2, '7');
  assert.deepEqual(await lengths(), ['5,00', '7,00', '10,00', '10,00', '8,00']);
  assert.match(await row(3).textContent(), /12,00 a 22,00/);
  await row(3).getByRole('checkbox').uncheck();
  assert.equal(await saveButton.textContent(), 'Guardar 4 sonidos');
  const saved = await saveAll(4);
  assert.deepEqual(saved.map(({ sound }) => sound.name), ['partido 1', 'partido 2', 'partido 4', 'partido 5']);
  [[0, 5], [5, 7], [22, 10], [32, 8]].forEach(([start, seconds], i) => {
    assert.equal(saved[i].sound.duration, seconds);
    assertCameFrom(saved[i].wav, start, seconds);
  });
  assert.deepEqual(problems, []);
});

test('el borde de una parte se arrastra y corre las siguientes; cancelar no guarda nada', async (t) => {
  const { page, profile, row, lengths, drag } = await openParts(t, 30);
  const near = async (...expected) => assertNear((await lengths()).map(toNumber), expected);
  await drag(10, 6);
  await near(6, 10, 10, 4);
  await drag(16, 29);
  await near(6, 23, 1);
  await drag(29, 16);
  await near(6, 10, 10, 4);
  await drag(26, 20);
  await near(6, 10, 4, 10);
  // El borde del final del audio también sirve: lo que se le saca queda como otra parte.
  await drag(30, 27, -2);
  await near(6, 10, 4, 7, 3);

  await row(2).getByRole('button').click();
  await page.waitForFunction(() => document.querySelectorAll('.part button')[1].textContent === 'Detener');
  assert.equal(await page.locator('.wave-playhead').isVisible(), true);
  await page.waitForFunction(() => Number(document.querySelector('#monitor-meter').style.getPropertyValue('--level')) > 0);
  assert.equal(await page.locator('#sounds-meter').evaluate((n) => Number(n.style.getPropertyValue('--level'))), 0);
  await row(1).getByRole('button').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.part button')].map((n) => n.textContent === 'Detener').join() === 'true,false,false,false,false');
  await page.click('#trim-dialog [data-cancel]');
  await page.waitForFunction(() => document.querySelector('#add-sounds').textContent === 'Agregar sonidos');
  assert.equal(savedState(profile).boards[0].sounds.length, 0);
  // Las filas guardan una referencia al audio, que puede pesar cientos de MB.
  assert.equal(await page.locator('.part').count(), 0);
});

test('se guarda lo que se ve: arrastrar después de escribir no vuelve al valor escrito', async (t) => {
  const { page, lengths, setLength, drag, saveAll } = await openParts(t, 30);
  await setLength(1, '8');
  await drag(8, 5);
  assertNear((await lengths()).map(toNumber), [5, 10, 10, 5]);
  await page.locator('.part input[type=text]').nth(1).fill('6');
  await drag(5, 7);
  assertNear((await lengths()).map(toNumber), [7, 6, 10, 7]);
  const saved = await saveAll(4);
  assertNear(saved.map(({ sound }) => sound.duration), [7, 6, 10, 7]);
});

test('en un tramo también se guarda lo que se ve, y al volver de «Varias partes» queda a la vista', async (t) => {
  const { page, field, range, drag } = await openEditor(t, 120);
  await field('start').fill('12');
  await field('start').press('Enter');
  await drag(17, 20);
  await field('name').click();
  assertNear((await range()).map(toNumber), [15, 25]);
  await field('start').fill('12');
  await field('start').press('Enter');
  const box = await page.locator('[data-overview]').boundingBox();
  await page.mouse.click(box.x + box.width * 0.75, box.y + 20);
  await field('name').click();
  assertNear((await page.locator('[data-length]').textContent()).match(/[\d,]+/).map(toNumber), [13]);
  assert.match((await range())[0], /^1:2[34],/);

  await page.getByLabel('Varias partes').check();
  await page.mouse.click(box.x + 2, box.y + 20);
  await page.getByLabel('Un tramo').check();
  const start = await page.locator('[data-wave]').evaluate((node) => parseFloat(node.style.getPropertyValue('--start')));
  assert.ok(start >= 0 && start <= 100, `inicio en ${start} %`);
});

test('las partes que aparecen después de destildar todas quedan destildadas', async (t) => {
  const { page, row, lengths, setLength, saveButton } = await openParts(t, 40);
  await page.getByRole('button', { name: 'Destildar todas' }).click();
  await row(2).getByRole('checkbox').check();
  await setLength(1, '5');
  assert.equal((await lengths()).length, 5);
  assert.equal(await saveButton.textContent(), 'Guardar 1 sonido');
  // Enter en una casilla enviaría el formulario y guardaría sin querer.
  await row(2).getByRole('checkbox').press('Enter');
  assert.equal(await page.locator('#trim-dialog[open]').count(), 1);
});

test('si falla el guardado a la mitad, dice cuántas partes entraron', async (t) => {
  const { app, page, saveButton } = await openParts(t, 40);
  await app.evaluate(({ ipcMain }) => {
    const save = ipcMain._invokeHandlers.get('sound:add');
    let calls = 0;
    ipcMain.removeHandler('sound:add');
    ipcMain.handle('sound:add', (...args) => {
      calls += 1;
      return calls === 3 ? { ok: false, error: 'Disco lleno' } : save(...args);
    });
  });
  await saveButton.click();
  await page.waitForSelector('.toast.error');
  assert.equal(await page.textContent('.toast.error'), '«partido.wav»: guardé 2 de 4 sonidos y no pude seguir. Disco lleno');
  assert.equal(await page.locator('.pad').count(), 2);
});

test('un sobrante muy corto arranca destildado, y sin partes tildadas no se puede guardar', async (t) => {
  const { page, row, field, lengths, setLength, saveButton, save } = await openParts(t, 20.4);
  assert.deepEqual(await lengths(), ['10,00', '10,00', '0,40']);
  assert.equal(await saveButton.textContent(), 'Guardar 2 sonidos');
  await setLength(2, 'cualquiera');
  assert.deepEqual(await lengths(), ['10,00', '10,00', '0,40']);
  await page.getByRole('button', { name: 'Destildar todas' }).click();
  assert.equal(await saveButton.isDisabled(), true);
  await row(3).getByRole('checkbox').check();
  assert.equal(await saveButton.textContent(), 'Guardar 1 sonido');
  await field('name').fill('Final');
  const { sound } = await save();
  assert.deepEqual([sound.name, sound.duration], ['Final 3', 0.4]);
});

test('en un audio muy largo la onda sigue a la parte elegida y hay un tope por vez', async (t) => {
  const { page, row, field, lengths, saveButton, saveAll } = await openParts(t, 120);
  const visible = () => page.locator('.wave-part:visible').allTextContents();
  assert.deepEqual(await visible(), ['1', '2', '3']);
  await row(9).locator('input[type=text]').focus();
  assert.ok((await visible()).includes('9'));
  const box = await page.locator('[data-overview]').boundingBox();
  await page.mouse.click(box.x + 2, box.y + 20);
  assert.deepEqual(await visible(), ['1', '2', '3']);

  await field('size').fill('0,5');
  await field('size').press('Enter');
  assert.equal((await lengths()).length, 240);
  assert.equal(await saveButton.isDisabled(), true);
  assert.match(await page.textContent('[data-summary]'), /60/);
  await page.getByRole('button', { name: 'Destildar todas' }).click();
  await row(3).getByRole('checkbox').check();
  await row(240).getByRole('checkbox').check();
  const saved = await saveAll(2);
  assert.deepEqual(saved.map(({ sound }) => sound.name), ['partido 3', 'partido 240']);
  assertCameFrom(saved[1].wav, 119.5, 0.5);
});

test('cambiar de modo no pierde lo elegido', async (t) => {
  const { page, field, range, lengths, setLength, saveButton, save } = await openParts(t, 30);
  await setLength(1, '4');
  await page.getByLabel('Un tramo').check();
  assert.equal(await page.locator('.part').first().isVisible(), false);
  assert.equal(await saveButton.textContent(), 'Guardar sonido');
  await field('start').fill('12');
  await field('start').press('Enter');
  await page.getByLabel('Varias partes').check();
  assert.deepEqual(await lengths(), ['4,00', '10,00', '10,00', '6,00']);
  await page.getByLabel('Un tramo').check();
  assert.deepEqual(await range(), ['12,00', '30,00']);
  const { sound, wav } = await save();
  assert.equal(sound.name, 'partido');
  assertCameFrom(wav, 12, 18);
});

test('al recortar audio 5.1 no se pierde el canal central, donde van los diálogos', async (t) => {
  const { page } = await launch(t, newProfile(t));
  const peak = await page.evaluate(async () => {
    const { sliceToWav } = await import('app://botonera/renderer/importer.js');
    const buffer = new AudioBuffer({ numberOfChannels: 6, length: 96000, sampleRate: 48000 });
    buffer.getChannelData(2).fill(0.5, 48000);
    const { bytes, duration } = await sliceToWav(buffer, 1, 2);
    const samples = new Int16Array(bytes.buffer, 44);
    return { duration, channels: new DataView(bytes.buffer).getUint16(22, true), level: samples[1000] / 32768 };
  });
  assert.deepEqual([peak.duration, peak.channels], [1, 2]);
  assert.ok(peak.level > 0.3, String(peak.level));
});

test('el tramo se puede escuchar antes de guardar, y cancelar no guarda nada', async (t) => {
  const { page, profile } = await openEditor(t, 30);
  await page.click('[data-preview]');
  await page.waitForFunction(() => document.querySelector('[data-preview]').textContent === 'Detener');
  assert.equal(await page.locator('.wave-playhead').isVisible(), true);
  assert.equal(await page.locator('#sounds-meter').evaluate((n) => Number(n.style.getPropertyValue('--level'))), 0);
  await page.click('#trim-dialog [data-cancel]');
  await page.waitForFunction(() => document.querySelector('#add-sounds').textContent === 'Agregar sonidos');
  assert.equal(savedState(profile).boards[0].sounds.length, 0);
  await addFiles(page, [fixture('bocina.wav')]);
});
