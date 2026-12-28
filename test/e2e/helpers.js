import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright-core';

export const ROOT = path.join(import.meta.dirname, '..', '..');

export function tempProfile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'botonera-e2e-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  return dir;
}

/** Abre la app real con un perfil propio, sin tocar los datos del usuario. */
export async function launch(profile, { args = [], executablePath } = {}) {
  const app = await electron.launch({
    executablePath,
    args: [...(executablePath ? [] : [ROOT]), `--user-data-dir=${profile}`, ...args],
    cwd: ROOT,
  });
  const page = await app.firstWindow();
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text());
  });
  await page.waitForLoadState('load');
  return { app, page, problems };
}
