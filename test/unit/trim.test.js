import test from 'node:test';
import assert from 'node:assert/strict';
import { initialSelection, moveStart, moveEnd, moveWhole, parseSeconds, formatSeconds } from '../../src/shared/trim.js';

test('la selección inicial toma los primeros 10 segundos o todo el archivo', () => {
  assert.deepEqual(initialSelection(30), { start: 0, end: 10 });
  assert.deepEqual(initialSelection(4), { start: 0, end: 4 });
});

test('mover el inicio respeta el largo máximo, el mínimo y el borde del archivo', () => {
  assert.deepEqual(moveStart({ start: 5, end: 12 }, 6, 30), { start: 6, end: 12 });
  assert.deepEqual(moveStart({ start: 5, end: 12 }, 1, 30), { start: 1, end: 11 });
  assert.deepEqual(moveStart({ start: 5, end: 12 }, 20, 30), { start: 11.95, end: 12 });
  assert.deepEqual(moveStart({ start: 5, end: 12 }, -3, 30), { start: 0, end: 10 });
});

test('mover el fin respeta el largo máximo, el mínimo y el borde del archivo', () => {
  assert.deepEqual(moveEnd({ start: 5, end: 12 }, 9, 30), { start: 5, end: 9 });
  assert.deepEqual(moveEnd({ start: 5, end: 12 }, 20, 30), { start: 10, end: 20 });
  assert.deepEqual(moveEnd({ start: 5, end: 12 }, 2, 30), { start: 5, end: 5.05 });
  assert.deepEqual(moveEnd({ start: 25, end: 30 }, 99, 30), { start: 25, end: 30 });
});

test('mover el tramo entero conserva su largo y no se sale', () => {
  assert.deepEqual(moveWhole({ start: 5, end: 12 }, 3, 30), { start: 8, end: 15 });
  assert.deepEqual(moveWhole({ start: 5, end: 12 }, -9, 30), { start: 0, end: 7 });
  assert.deepEqual(moveWhole({ start: 5, end: 12 }, 99, 30), { start: 23, end: 30 });
});

test('los campos aceptan coma o punto y también minutos', () => {
  assert.equal(parseSeconds('1,5'), 1.5);
  assert.equal(parseSeconds(' 12.25 '), 12.25);
  assert.equal(parseSeconds('1:05,5'), 65.5);
  for (const bad of ['', 'abc', '-1', '1:75', '1,2,3', 'Infinity']) assert.equal(parseSeconds(bad), null, bad);
});

test('formatSeconds usa coma y muestra minutos solo si hacen falta', () => {
  assert.equal(formatSeconds(1.5), '1,50');
  assert.equal(formatSeconds(65.5), '1:05,50');
  assert.equal(formatSeconds(59.999), '1:00,00');
});
