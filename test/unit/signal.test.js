import test from 'node:test';
import assert from 'node:assert/strict';
import { similarity, toneLevel } from '../e2e/signal.js';

const noise = (length, seed) => {
  let state = seed;
  return Float32Array.from({ length }, () => {
    state = (state * 16807) % 2147483647;
    return state / 1073741823 - 1;
  });
};

test('toneLevel mide la frecuencia pedida e ignora las demás', () => {
  const tone = Float32Array.from({ length: 8000 }, (_, i) => 0.25 * Math.sin((2 * Math.PI * 440 * i) / 8000));
  assert.ok(Math.abs(toneLevel(tone, 440, 8000) - 0.25) < 0.005);
  assert.ok(toneLevel(tone, 660, 8000) < 0.005);
});

test('similarity reconoce la misma señal con demora y distingue señales ajenas', () => {
  const voice = noise(6000, 7);
  const hiss = noise(6000, 99);
  const delayed = Float32Array.from({ length: 6000 }, (_, i) => 0.4 * (voice[i - 230] ?? 0) + 0.02 * hiss[i]);
  assert.ok(similarity(voice, delayed, 400) > 0.95);
  assert.ok(similarity(voice, hiss, 400) < 0.15);
});
