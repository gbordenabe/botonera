import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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
  return { ...session, profile, field, range, save, saveAll };
}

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
  assert.deepEqual(await range(), ['0,00', '10,00']);
  await field('start').fill('12.5');
  await field('start').press('Enter');
  assert.deepEqual(await range(), ['12,50', '22,50']);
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

test('los bordes y el tramo se arrastran, y nunca pasa de 10 segundos', async (t) => {
  const { page, range, save } = await openEditor(t, 30);
  const box = await page.locator('[data-wave]').boundingBox();
  const at = (seconds) => box.x + (seconds / 30) * box.width;
  const drag = async (from, to) => {
    await page.mouse.move(from, box.y + 60);
    await page.mouse.down();
    await page.mouse.move((from + to) / 2, box.y + 60);
    await page.mouse.move(to, box.y + 60);
    await page.mouse.up();
  };
  const near = async (start, end) => {
    const values = (await range()).map((text) => Number(text.replace(',', '.')));
    assert.ok(Math.abs(values[0] - start) < 0.3 && Math.abs(values[1] - end) < 0.3, `${values} en vez de ${start}, ${end}`);
  };
  await drag(at(0) - 5, at(4));
  await near(4, 10);
  await drag(at(10) + 5, at(20));
  await near(10, 20);
  await drag(at(15), at(12));
  await near(7, 17);
  const { sound } = await save();
  assert.ok(sound.duration <= 10 && sound.duration > 9.9, String(sound.duration));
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
  const { page, profile, row, lengths } = await openParts(t, 30);
  const box = await page.locator('[data-wave]').boundingBox();
  const at = (seconds) => box.x + (seconds / 30) * box.width;
  const drag = async (from, to) => {
    await page.mouse.move(from, box.y + 60);
    await page.mouse.down();
    await page.mouse.move((from + to) / 2, box.y + 60);
    await page.mouse.move(to, box.y + 60);
    await page.mouse.up();
  };
  const near = async (...expected) => {
    const values = (await lengths()).map((text) => Number(text.replace(',', '.')));
    assert.equal(values.length, expected.length, `${values}`);
    values.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 0.3, `${values} en vez de ${expected}`));
  };
  await drag(at(10), at(6));
  await near(6, 10, 10, 4);
  await drag(at(16), at(29));
  await near(6, 10, 10, 4);
  await drag(at(26), at(20));
  await near(6, 10, 4, 10);
  // El borde del final del audio también sirve: lo que se le saca queda como otra parte.
  await drag(at(30) - 2, at(27));
  await near(6, 10, 4, 7, 3);

  await row(2).getByRole('button').click();
  await page.waitForFunction(() => document.querySelectorAll('.part button')[1].textContent === 'Cortar');
  assert.equal(await page.locator('.wave-playhead').isVisible(), true);
  await page.waitForFunction(() => Number(document.querySelector('#monitor-meter').style.getPropertyValue('--level')) > 0);
  assert.equal(await page.locator('#sounds-meter').evaluate((n) => Number(n.style.getPropertyValue('--level'))), 0);
  await row(1).getByRole('button').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.part button')].map((n) => n.textContent === 'Cortar').join() === 'true,false,false,false,false');
  await page.click('#trim-dialog [data-cancel]');
  await page.waitForFunction(() => document.querySelector('#add-sounds').textContent === 'Agregar sonidos');
  assert.equal(savedState(profile).boards[0].sounds.length, 0);
});

test('un sobrante muy corto arranca destildado, y sin partes tildadas no se puede guardar', async (t) => {
  const { page, row, field, lengths, setLength, saveButton, save } = await openParts(t, 20.4);
  assert.deepEqual(await lengths(), ['10,00', '10,00', '0,40']);
  assert.equal(await saveButton.textContent(), 'Guardar 2 sonidos');
  await setLength(1, '25');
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
  assert.deepEqual(await range(), ['12,00', '22,00']);
  const { sound, wav } = await save();
  assert.equal(sound.name, 'partido');
  assertCameFrom(wav, 12, 10);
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
  await page.waitForFunction(() => document.querySelector('[data-preview]').textContent === 'Cortar');
  assert.equal(await page.locator('.wave-playhead').isVisible(), true);
  assert.equal(await page.locator('#sounds-meter').evaluate((n) => Number(n.style.getPropertyValue('--level'))), 0);
  await page.click('#trim-dialog [data-cancel]');
  await page.waitForFunction(() => document.querySelector('#add-sounds').textContent === 'Agregar sonidos');
  assert.equal(savedState(profile).boards[0].sounds.length, 0);
  await addFiles(page, [fixture('bocina.wav')]);
});
