import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeWav } from '../../src/renderer/wav.js';

test('genera un WAV PCM de 16 bits con el encabezado correcto', () => {
  const view = new DataView(encodeWav([new Float32Array(480), new Float32Array(480)], 48000));
  const text = (at) => String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i)));
  assert.equal(text(0), 'RIFF');
  assert.equal(text(8), 'WAVE');
  assert.equal(text(36), 'data');
  assert.equal(view.getUint16(20, true), 1);
  assert.equal(view.getUint16(22, true), 2);
  assert.equal(view.getUint32(24, true), 48000);
  assert.equal(view.getUint32(28, true), 192000);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getUint32(40, true), 480 * 4);
  assert.equal(view.byteLength, 44 + 480 * 4);
});

test('intercala canales y recorta lo que se pasa de rango', () => {
  const view = new DataView(encodeWav([Float32Array.of(0, 2), Float32Array.of(0.5, -2)], 48000));
  assert.deepEqual([44, 46, 48, 50].map((at) => view.getInt16(at, true)), [0, 16384, 32767, -32768]);
});
