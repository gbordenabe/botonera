// Con internet y páginas de verdad: npm run test:links. No es parte de la publicación, porque depende de
// cada página. Si una frena la descarga por parecerle automática, ese link se saltea y queda dicho.
//
// YouTube no se prueba, salvo que se pida con BOTONERA_YOUTUBE=1: después de unos pocos pedidos bloquea la
// conexión, y deja de andar también para usar la app. Sin internet lo prueba test/e2e/links.test.js.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launch, newProfile, pickAdd, savedState, waitForPads } from '../e2e/helpers.js';

const PATIENCE = 90_000;

// `start` es dónde tiene que empezar el tramo que ofrece el editor. En los largos es aproximado.
const GROUPS = {
  YouTube: [
    { name: 'con el momento en el link', link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=43', start: 43 },
    { name: 'más de 20 minutos', link: 'https://www.youtube.com/watch?v=rfscVS0vtbw&t=1h2m30s', long: true },
    { name: 'un video que no existe', link: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', problem: /no está disponible/ },
  ],
  'otras páginas': [
    { name: 'TikTok', link: 'https://www.tiktok.com/@patroxofficial/video/6742501081818877190', start: 0 },
    { name: 'X', link: 'https://twitter.com/captainamerica/status/719944021058060289', start: 0 },
    { name: 'Instagram, sin sonido', link: 'https://www.instagram.com/p/aye83DjauH/', problem: /no tiene sonido/ },
    { name: 'una que no es de videos', link: 'https://example.com/', problem: /No conozco esa página/ },
  ],
};

/** El punto más fuerte de un WAV de 16 bits. */
function loudest(wav) {
  let peak = 0;
  for (let at = 44; at + 1 < wav.length; at += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(at)));
  return peak / 32768;
}

/** Al terminar queda yt-dlp y nada de lo que bajó. */
async function assertClean(page, profile) {
  const leftovers = () => fs.readdirSync(path.join(profile, 'descargador')).filter((name) => !/^(yt-dlp-|cache$)/.test(name));
  // Se borra después de cerrar la ventana.
  for (let i = 0; i < 40 && leftovers().length; i += 1) await page.waitForTimeout(50);
  assert.deepEqual(leftovers(), []);
}

const SKIP_YOUTUBE = !process.env.BOTONERA_YOUTUBE && 'Bloquea la conexión. Para probarlo igual: BOTONERA_YOUTUBE=1';

/** Los audios enteros que quedaron guardados. */
function originals(profile) {
  const folder = path.join(profile, 'originales');
  return fs.readdirSync(folder).sort().map((name) => {
    const { size, mtimeMs } = fs.statSync(path.join(folder, name));
    return { name, size, mtimeMs };
  });
}

describe('traer sonidos desde links de verdad', { concurrency: true }, () => {
  for (const [group, links] of Object.entries(GROUPS)) {
    test(group, { skip: group === 'YouTube' && SKIP_YOUTUBE }, async (t) => {
      const profile = newProfile(t);
      const { page, problems } = await launch(t, profile);
      let saved = 0;
      for (const { name, link, start, long, problem } of links) {
        await t.test(name, async (t2) => {
          await pickAdd(page, '#add-link');
          await page.fill('#link-dialog [name=link]', link);
          const began = performance.now();
          await page.keyboard.press('Enter');
          await page.waitForFunction(() => document.querySelector('#trim-dialog').open
            || document.querySelector('#link-dialog [data-error]').textContent, null, { timeout: PATIENCE });
          t2.diagnostic(`${((performance.now() - began) / 1000).toFixed(1)} s`);
          const error = await page.textContent('#link-dialog [data-error]');
          if (error) {
            await page.click('#link-dialog [data-cancel]');
            if (/automática/.test(error)) return void t2.skip(error);
            return void assert.match(error, problem ?? /^$/);
          }
          assert.equal(problem, undefined, 'tendría que haber avisado un problema');
          const from = Number((await page.inputValue('#trim-dialog [name=start]')).replace(',', '.'));
          if (long) assert.ok(from < 15, `empieza en ${from}`);
          else assert.equal(from, start);
          await page.click('#trim-dialog button[value=ok]');
          saved += 1;
          await waitForPads(page, saved);
          const sound = savedState(profile).boards[0].sounds.at(-1);
          t2.diagnostic(`«${sound.name}», ${sound.duration.toFixed(1)} s`);
          assert.equal(path.extname(sound.file), '.wav');
          assert.ok(loudest(fs.readFileSync(path.join(profile, 'audio', sound.file))) > 0.02, 'está mudo');
        });
      }
      await assertClean(page, profile);
      assert.deepEqual(problems, []);
    });
  }

  test('un link pegado dos veces se baja una sola', async (t) => {
    const profile = newProfile(t);
    const { page, problems } = await launch(t, profile);
    const [{ link }] = GROUPS['otras páginas'];
    const times = [];
    for (const count of [1, 2]) {
      await pickAdd(page, '#add-link');
      await page.fill('#link-dialog [name=link]', link);
      const began = performance.now();
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelector('#trim-dialog').open
        || document.querySelector('#link-dialog [data-error]').textContent, null, { timeout: PATIENCE });
      times.push(performance.now() - began);
      const error = await page.textContent('#link-dialog [data-error]');
      if (/automática/.test(error)) return void t.skip(error);
      assert.equal(error, '');
      if (count === 2) assert.match(await page.textContent('#toasts'), /no lo bajé de nuevo/);
      await page.click('#trim-dialog button[value=ok]');
      await waitForPads(page, count);
      assert.equal(originals(profile).length, 1);
    }
    t.diagnostic(`la primera vez ${(times[0] / 1000).toFixed(1)} s, la segunda ${(times[1] / 1000).toFixed(1)} s`);
    const [first, second] = savedState(profile).boards[0].sounds;
    assert.deepEqual(first.cut, second.cut);
    await assertClean(page, profile);
    assert.deepEqual(problems, []);
  });

  test('dos minutos distintos de un video largo, con una sola descarga', { skip: SKIP_YOUTUBE }, async (t) => {
    const profile = newProfile(t);
    const { page, problems } = await launch(t, profile);
    const [{ link }] = GROUPS.YouTube.filter(({ long }) => long);
    const opened = () => page.waitForFunction(() => document.querySelector('#trim-dialog').open
      || document.querySelector('#link-dialog [data-error]').textContent, null, { timeout: PATIENCE });
    await pickAdd(page, '#add-link');
    await page.fill('#link-dialog [name=link]', link);
    await page.keyboard.press('Enter');
    await opened();
    const error = await page.textContent('#link-dialog [data-error]');
    if (/automática/.test(error)) return void t.skip(error);
    assert.equal(error, '');
    const before = originals(profile);
    assert.equal(before.length, 1);
    await page.click('#trim-dialog [data-again]');
    await page.waitForSelector('#link-dialog [data-long]');
    await waitForPads(page, 1);
    await page.fill('#link-dialog [name=moment]', '5:00');
    const began = performance.now();
    await page.keyboard.press('Enter');
    await opened();
    t.diagnostic(`el segundo pedazo tardó ${((performance.now() - began) / 1000).toFixed(1)} s`);
    assert.equal(await page.textContent('#link-dialog [data-error]'), '');
    assert.deepEqual(originals(profile), before, 'no lo volvió a bajar');
    await page.click('#trim-dialog button[value=ok]');
    await waitForPads(page, 2);
    const [first, second] = savedState(profile).boards[0].sounds.map(({ file }) => fs.readFileSync(path.join(profile, 'audio', file)));
    assert.ok(loudest(first) > 0.02 && loudest(second) > 0.02, 'está mudo');
    assert.notDeepEqual(first, second);
    await assertClean(page, profile);
    assert.deepEqual(problems, []);
  });
});
