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
  const save = async () => {
    await session.page.click('#trim-dialog button[value=ok]');
    await waitForPads(session.page, 1);
    const [sound] = savedState(profile).boards[0].sounds;
    return { sound, wav: fs.readFileSync(path.join(profile, 'audio', sound.file)) };
  };
  return { ...session, profile, field, range, save };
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
