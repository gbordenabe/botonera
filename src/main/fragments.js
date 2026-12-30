import fs from 'node:fs/promises';

// Encabezados que se leen enteros. El de un audio de horas pesa menos de 1 MB.
const MAX_HEADER = 16 * 1024 * 1024;
const HAS_ABSOLUTE_OFFSET = 0x1;

/** Recorre las cajas de un MP4 ya leído: cada una es { type, at, body, end }, en posiciones de `bytes`. */
function* boxesIn(bytes, from = 0, to = bytes.length) {
  for (let at = from; at + 8 <= to;) {
    const size = bytes.readUInt32BE(at);
    if (size < 8 || at + size > to) return;
    yield { type: bytes.toString('latin1', at + 4, at + 8), at, body: at + 8, end: at + size };
    at += size;
  }
}

/** Las cajas que hay al final de ese camino, por ejemplo ['trak', 'mdia', 'mdhd']. */
function find(bytes, [type, ...rest], from, to) {
  const found = [...boxesIn(bytes, from, to)].filter((box) => box.type === type);
  return rest.length ? found.flatMap((box) => find(bytes, rest, box.body, box.end)) : found;
}

/** Un número de una caja que, según su versión, ocupa 4 u 8 bytes. */
const readTime = (bytes, body, short, long) => (
  bytes[body] === 1 ? Number(bytes.readBigUInt64BE(body + long)) : bytes.readUInt32BE(body + short)
);
function writeTime(bytes, body, short, long, value) {
  if (bytes[body] === 1) bytes.writeBigUInt64BE(BigInt(value), body + long);
  else bytes.writeUInt32BE(value, body + short);
}
const readScale = (bytes, body) => bytes.readUInt32BE(body + (bytes[body] === 1 ? 20 : 12));

/** Cajas del archivo, sin leer lo que tienen adentro. */
async function* boxesOf(file, size) {
  const head = Buffer.alloc(16);
  for (let at = 0; at + 8 <= size;) {
    await file.read(head, 0, 16, at);
    let length = head.readUInt32BE(0);
    if (length === 1) length = Number(head.readBigUInt64BE(8));
    if (length === 0) length = size - at;
    if (length < 8 || at + length > size) return;
    yield { type: head.toString('latin1', 4, 8), at, length };
    at += length;
  }
}

async function read(file, { at, length }) {
  const bytes = Buffer.alloc(length);
  await file.read(bytes, 0, length, at);
  return bytes;
}

/** Los fragmentos en orden: { start, moof, box, data }, con `start` en la escala del audio. */
async function readFragments(file, size) {
  const parts = { header: [], fragments: [], moov: null };
  let moof = null;
  for await (const box of boxesOf(file, size)) {
    if (['ftyp', 'moov', 'moof'].includes(box.type) && box.length > MAX_HEADER) return null;
    if (box.type === 'ftyp') parts.header.push(await read(file, box));
    if (box.type === 'moov') parts.moov = await read(file, box);
    if (box.type === 'moof') moof = await read(file, box);
    if (box.type === 'mdat' && moof) {
      const [tfdt] = find(moof, ['traf', 'tfdt'], 8);
      const [tfhd] = find(moof, ['traf', 'tfhd'], 8);
      // Si los datos se ubican por su posición en el archivo entero, no se los puede mover.
      if (!tfdt || !tfhd || moof.readUInt32BE(tfhd.body) & HAS_ABSOLUTE_OFFSET) return null;
      parts.fragments.push({ start: readTime(moof, tfdt.body, 4, 4), moof, tfdt: tfdt.body, data: box });
      moof = null;
    }
  }
  return parts;
}

/**
 * Saca `seconds` segundos de un audio largo sin decodificarlo: entero no entraría en la memoria. Sirve
 * para el m4a en fragmentos que entrega YouTube; con cualquier otro archivo devuelve null.
 *
 * Corta donde empieza un fragmento. `start` es en qué segundo del audio largo cae ese corte, y `offset`, a
 * cuántos segundos del corte quedó `from`.
 */
export async function cutFragments(path, from, seconds) {
  const file = await fs.open(path);
  try {
    const parts = await readFragments(file, (await file.stat()).size);
    if (!parts?.moov || !parts.fragments.length) return null;
    const { moov, fragments, header } = parts;
    const [mdhd, ...others] = find(moov, ['trak', 'mdia', 'mdhd'], 8);
    const [mvhd] = find(moov, ['mvhd'], 8);
    if (!mdhd || !mvhd || others.length) return null;

    const scale = readScale(moov, mdhd.body);
    const first = Math.max(fragments.findLastIndex(({ start }) => start <= from * scale), 0);
    const origin = fragments[first].start;
    // El último no dice cuándo termina: se lo supone igual al anterior.
    const endOf = (i) => fragments[i + 1]?.start ?? 2 * fragments[i].start - (fragments[i - 1]?.start ?? 0);
    let last = first;
    while (last + 1 < fragments.length && endOf(last + 1) - origin <= seconds * scale) last += 1;

    const length = endOf(last) - origin;
    const movieLength = Math.round((length / scale) * readScale(moov, mvhd.body));
    writeTime(moov, mvhd.body, 16, 24, movieLength);
    writeTime(moov, mdhd.body, 16, 24, length);
    for (const { body } of find(moov, ['trak', 'tkhd'], 8)) writeTime(moov, body, 20, 28, movieLength);
    for (const { body } of find(moov, ['mvex', 'mehd'], 8)) writeTime(moov, body, 4, 4, movieLength);

    const pieces = [...header, moov];
    for (const { start, moof, tfdt, data } of fragments.slice(first, last + 1)) {
      writeTime(moof, tfdt, 4, 4, start - origin);
      pieces.push(moof, await read(file, data));
    }
    const start = origin / scale;
    return { bytes: new Uint8Array(Buffer.concat(pieces)), start, offset: Math.max(from - start, 0) };
  } finally {
    await file.close();
  }
}
