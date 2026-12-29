import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';

/**
 * Guarda en `file` lo que trae `response` y comprueba que sea el original: `sha256` es la suma que
 * publicaron sus autores. Si no coincide, lanza, y borrar el archivo queda para quien llamó.
 */
export async function saveVerified(response, file, { sha256, onPercent, signal, mode }) {
  const total = Number(response.headers.get('Content-Length'));
  const hash = createHash('sha256');
  const output = await fs.open(file, 'w', mode);
  try {
    let done = 0;
    for await (const chunk of response.body) {
      hash.update(chunk);
      await output.writeFile(chunk);
      done += chunk.byteLength;
      if (total) onPercent(Math.round((done / total) * 100));
      signal?.throwIfAborted();
    }
  } finally {
    await output.close();
  }
  if (hash.digest('hex') !== sha256) throw new Error('lo que bajó no coincide con el original');
}
