// Con internet y páginas de verdad: npm run test:links. No es parte de la publicación, porque depende de
// cada página. Si una frena la descarga por parecerle automática, ese link se saltea y queda dicho.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launch, newProfile, savedState, waitForPads } from '../e2e/helpers.js';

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

describe('traer sonidos desde links de verdad', { concurrency: true }, () => {
  for (const [group, links] of Object.entries(GROUPS)) {
    test(group, async (t) => {
      const profile = newProfile(t);
      const { page, problems } = await launch(t, profile);
      let saved = 0;
      for (const { name, link, start, long, problem } of links) {
        await t.test(name, async (t2) => {
          await page.click('#add-link');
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
      const leftovers = () => fs.readdirSync(path.join(profile, 'descargador')).filter((name) => !/^(yt-dlp-|cache$)/.test(name));
      // Cancelar limpia después de cerrar la ventana.
      for (let i = 0; i < 40 && leftovers().length; i += 1) await page.waitForTimeout(50);
      assert.deepEqual(leftovers(), []);
      assert.deepEqual(problems, []);
    });
  }
});
