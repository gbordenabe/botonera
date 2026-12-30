// Lo que comparten las pruebas del editor de audios.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launch, newProfile, sampleAt, savedState, tempDir, waitForPads, writeLongWav } from './helpers.js';

/** Abre el editor con «partido.wav», una señal distinta en cada instante que dura `seconds`. */
export async function openEditor(t, seconds) {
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
  const saveButton = session.page.locator('#trim-dialog button[value=ok]');
  return { ...session, profile, field, range, save, saveAll, drag, saveButton };
}

export const toNumber = (text) => Number(text.replace(',', '.'));
export const assertNear = (values, expected) => {
  const close = values.length === expected.length && values.every((value, i) => Math.abs(value - expected[i]) < 0.3);
  assert.ok(close, `${values} en vez de ${expected}`);
};

/** Compara el WAV guardado con la señal original desde `start`. */
export function assertCameFrom(wav, start, seconds) {
  assert.equal(wav.readUInt32LE(24), 48000);
  assert.equal(wav.readUInt32LE(40), seconds * 48000 * 4, 'duración guardada');
  for (let frame = 0; frame < seconds * 48000; frame += 997) {
    const saved = wav.readInt16LE(44 + frame * 4) / 32768;
    assert.ok(Math.abs(saved - sampleAt(start * 48000 + frame)) < 0.001, `muestra ${frame}`);
  }
}
