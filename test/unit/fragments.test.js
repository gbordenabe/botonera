import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cutFragments } from '../../src/main/fragments.js';

const FIXTURES = path.join(import.meta.dirname, '..', 'e2e', 'fixtures');
// Dura 24 segundos, en fragmentos de unos 2.
const LONG = path.join(FIXTURES, 'fragmentado.m4a');
const CONTAINERS = ['moov', 'trak', 'mdia', 'moof', 'traf', 'mvex'];

/** Todas las cajas del archivo, también las de adentro, en orden. */
function boxes(bytes, from = 0, to = bytes.length) {
  const list = [];
  for (let at = from; at < to; at += bytes.readUInt32BE(at)) {
    const type = bytes.toString('latin1', at + 4, at + 8);
    const box = { type, bytes: bytes.subarray(at, at + bytes.readUInt32BE(at)) };
    list.push(box);
    if (CONTAINERS.includes(type)) list.push(...boxes(bytes, at + 8, at + bytes.readUInt32BE(at)));
  }
  return list;
}

const only = (list, type) => list.filter((box) => box.type === type).map((box) => box.bytes);
const number = (bytes, v0, v1) => (bytes[8] === 1 ? Number(bytes.readBigUInt64BE(v1)) : bytes.readUInt32BE(v0));
const scaleOf = (list) => { const [mdhd] = only(list, 'mdhd'); return mdhd.readUInt32BE(mdhd[8] === 1 ? 28 : 20); };
const startsOf = (list) => only(list, 'tfdt').map((tfdt) => number(tfdt, 12, 12) / scaleOf(list));
/** Lo que el encabezado dice que dura. */
function declared(list) {
  const [mvhd] = only(list, 'mvhd');
  return number(mvhd, 24, 32) / mvhd.readUInt32BE(mvhd[8] === 1 ? 28 : 20);
}

const original = boxes(fs.readFileSync(LONG));

async function cut(from, seconds) {
  const { bytes, offset } = await cutFragments(LONG, from, seconds);
  return { list: boxes(Buffer.from(bytes)), offset };
}

test('se queda con el pedazo pedido, sin tocar el audio', async () => {
  const { list } = await cut(9, 8);
  const starts = startsOf(original);
  const first = starts.findLastIndex((start) => start <= 9);
  const kept = only(list, 'mdat');
  assert.ok(kept.length >= 3 && kept.length <= 4, `${kept.length} fragmentos`);
  assert.deepEqual(kept, only(original, 'mdat').slice(first, first + kept.length));
});

test('el pedazo empieza en cero y dice dónde quedó el momento pedido', async () => {
  const { list, offset } = await cut(9, 8);
  const starts = startsOf(original);
  const before = starts.findLast((start) => start <= 9);
  assert.equal(startsOf(list)[0], 0);
  assert.ok(Math.abs(offset - (9 - before)) < 1e-6, String(offset));
  assert.ok(Math.abs(startsOf(list)[1] - (starts[starts.indexOf(before) + 1] - before)) < 1e-6);
});

test('el encabezado dice lo que dura el pedazo, y nunca más de lo pedido', async () => {
  const { list } = await cut(9, 8);
  assert.ok(declared(list) > 5 && declared(list) <= 8, String(declared(list)));
  assert.equal(only(list, 'sidx').length, 0, 'el índice hablaba del archivo entero');
});

test('cerca del final entrega lo que queda', async () => {
  const { list } = await cut(21, 1200);
  assert.ok(declared(list) >= 3 && declared(list) < 6, String(declared(list)));
  assert.deepEqual(only(list, 'mdat').at(-1), only(original, 'mdat').at(-1));
});

test('desde después del final, entrega el último pedazo', async () => {
  const { list } = await cut(500, 1200);
  assert.deepEqual(only(list, 'mdat'), only(original, 'mdat').slice(-1));
});

test('lo que no viene en fragmentos no se puede cortar', async (t) => {
  for (const name of ['gol.m4a', 'risas.mp3', 'bocina.wav']) {
    assert.equal(await cutFragments(path.join(FIXTURES, name), 0, 5), null, name);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'botonera-cortes-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const broken = { vacio: Buffer.alloc(0), ceros: Buffer.alloc(64), cortado: fs.readFileSync(LONG).subarray(0, 900) };
  for (const [name, bytes] of Object.entries(broken)) {
    fs.writeFileSync(path.join(dir, name), bytes);
    assert.equal(await cutFragments(path.join(dir, name), 0, 5), null, name);
  }
});
