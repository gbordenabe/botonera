import test from 'node:test';
import assert from 'node:assert/strict';
import { buildParts, clampPart, isKept, partName, shadeOf, suggestedSizes } from '../../src/shared/split.js';
import { SHADES } from '../../src/shared/limits.js';

const lengths = (parts) => parts.map(({ start, end }) => Number((end - start).toFixed(3)));

/** Cada parte tiene que empezar exactamente donde termina la anterior. */
function assertFit(parts, duration) {
  assert.equal(parts[0].start, 0);
  parts.slice(1).forEach((part, i) => assert.equal(part.start, parts[i].end));
  assert.equal(parts.at(-1).end, duration);
}

test('divide en partes iguales y la última es lo que sobra', () => {
  assert.deepEqual(lengths(buildParts(40, 10)), [10, 10, 10, 10]);
  assert.deepEqual(lengths(buildParts(40, 5)).length, 8);
  assert.deepEqual(lengths(buildParts(33.5, 10)), [10, 10, 10, 3.5]);
  assertFit(buildParts(33.5, 10), 33.5);
});

test('cambiar la duración de una parte corre las siguientes, sin huecos', () => {
  const custom = new Map([[0, 5]]);
  assert.deepEqual(lengths(buildParts(30, 10, custom)), [5, 10, 10, 5]);
  custom.set(1, 7);
  assert.deepEqual(lengths(buildParts(30, 10, custom)), [5, 7, 10, 8]);
  assertFit(buildParts(30, 10, custom), 30);
});

test('una duración más larga que lo que queda se corta en el final del audio', () => {
  assert.deepEqual(lengths(buildParts(12, 5, new Map([[2, 9]]))), [5, 5, 2]);
  assert.deepEqual(lengths(buildParts(12, 5, new Map([[7, 1]]))), [5, 5, 2]);
});

test('los decimales no dejan una parte fantasma al final', () => {
  assert.equal(buildParts(30, 0.6).length, 50);
  assert.equal(buildParts(12, 1.2).length, 10);
  assert.equal(buildParts(20.03, 10).length, 2);
});

test('cada parte dura entre medio segundo y un minuto', () => {
  assert.equal(clampPart(0), 0.5);
  assert.equal(clampPart(75), 60);
  assert.equal(clampPart(7.25), 7.25);
  assert.deepEqual(lengths(buildParts(100, 23)), [23, 23, 23, 23, 8]);
});

test('sugiere solo las duraciones que dividen el audio', () => {
  assert.deepEqual(suggestedSizes(12), [5, 10]);
  assert.deepEqual(suggestedSizes(30), [5, 10, 15, 20]);
  assert.deepEqual(suggestedSizes(61), [5, 10, 15, 20, 30, 60]);
});

test('se guardan todas, salvo un sobrante de menos de un segundo o lo que se destilde', () => {
  const parts = buildParts(20.4, 10);
  const kept = (choices) => parts.map((part, i) => isKept(part, choices.get(i)));
  assert.deepEqual(kept(new Map()), [true, true, false]);
  assert.deepEqual(kept(new Map([[0, false], [2, true]])), [false, true, true]);
});

test('una parte corta elegida a propósito se guarda', () => {
  const [first] = buildParts(20, 10, new Map([[0, 0.5]]));
  assert.equal(isKept(first, undefined), true);
});

test('las partes van de la más clara a la más oscura, y un sonido solo queda en su color', () => {
  const shades = (count) => Array.from({ length: count }, (_, i) => Number(shadeOf(i, count).toFixed(3)));
  assert.deepEqual(shades(1), [0]);
  assert.deepEqual(shades(2), [-1, 0.4]);
  assert.deepEqual(shades(3), [-1, -0.3, 0.4]);
  assert.deepEqual(shades(5), [-1, -0.65, -0.3, 0.05, 0.4]);
  for (let count = 1; count <= 60; count += 1) {
    const last = shadeOf(count - 1, count);
    assert.ok(last <= SHADES.darkest, `con ${count} partes, ${last} se pasa del tono más oscuro`);
  }
});

test('el número siempre entra en el nombre', () => {
  assert.equal(partName('partido', 3), 'partido 3');
  const long = partName('a'.repeat(60), 12);
  assert.equal(long.length, 60);
  assert.ok(long.endsWith('a 12'));
});
