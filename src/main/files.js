import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES']);

/** Un antivirus o un backup pueden tomar el archivo un instante: se reintenta antes de fallar. */
export function withRetry(action) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return action();
    } catch (error) {
      if (attempt === 5 || !LOCKED.has(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40);
    }
  }
}

/** Para lo recién descargado, que el antivirus suele tomar un rato más largo. No frena al resto. */
export async function moveFile(from, to) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fs.promises.rename(from, to);
    } catch (error) {
      if (attempt === 20 || !LOCKED.has(error.code)) throw error;
      await wait(100);
    }
  }
}
