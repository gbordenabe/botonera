import test from 'node:test';
import assert from 'node:assert/strict';
import * as trim from '../../src/shared/trim.js';

const {
  initialSelection, moveStart, moveEnd, moveWhole, placeStart, placeEnd, parseSeconds, formatLength, formatSeconds,
  parseMoment, formatClock, freeSelection, heardSelection,
} = trim;

test('hasta un minuto arranca elegido entero, y si es más largo, los primeros 10 segundos', () => {
  assert.deepEqual(initialSelection(40), { start: 0, end: 40 });
  assert.deepEqual(initialSelection(60), { start: 0, end: 60 });
  assert.deepEqual(initialSelection(180), { start: 0, end: 10 });
  // Un mp3 de un minuto suele durar unas centésimas más.
  assert.deepEqual(initialSelection(60.05), { start: 0, end: 60 });
});

test('mover el inicio respeta el largo máximo, el mínimo y el borde del archivo', () => {
  assert.deepEqual(moveStart({ start: 5, end: 12 }, 6, 90), { start: 6, end: 12 });
  assert.deepEqual(moveStart({ start: 15, end: 72 }, 2, 90), { start: 2, end: 62 });
  assert.deepEqual(moveStart({ start: 5, end: 12 }, 20, 90), { start: 11.95, end: 12 });
  assert.deepEqual(moveStart({ start: 15, end: 72 }, -3, 90), { start: 0, end: 60 });
});

test('mover el fin respeta el largo máximo, el mínimo y el borde del archivo', () => {
  assert.deepEqual(moveEnd({ start: 5, end: 12 }, 9, 90), { start: 5, end: 9 });
  assert.deepEqual(moveEnd({ start: 5, end: 12 }, 70, 90), { start: 10, end: 70 });
  assert.deepEqual(moveEnd({ start: 5, end: 12 }, 2, 90), { start: 5, end: 5.05 });
  assert.deepEqual(moveEnd({ start: 85, end: 88 }, 99, 90), { start: 85, end: 90 });
});

test('mover el tramo entero conserva su largo y no se sale', () => {
  assert.deepEqual(moveWhole({ start: 5, end: 12 }, 3, 30), { start: 8, end: 15 });
  assert.deepEqual(moveWhole({ start: 5, end: 12 }, -9, 30), { start: 0, end: 7 });
  assert.deepEqual(moveWhole({ start: 5, end: 12 }, 99, 30), { start: 23, end: 30 });
});

test('escribir un inicio posterior al fin, o un fin anterior al inicio, lleva el tramo entero ahí', () => {
  assert.deepEqual(placeStart({ start: 0, end: 10 }, 41.25, 95), { start: 41.25, end: 51.25 });
  assert.deepEqual(placeStart({ start: 0, end: 10 }, 94, 95), { start: 85, end: 95 });
  assert.deepEqual(placeStart({ start: 0, end: 10 }, 4, 95), { start: 4, end: 10 });
  assert.deepEqual(placeEnd({ start: 40, end: 48 }, 20, 95), { start: 12, end: 20 });
  assert.deepEqual(placeEnd({ start: 40, end: 48 }, 45, 95), { start: 40, end: 45 });
});

test('un tramo nuevo aparece en el primer lugar libre después del actual', () => {
  const [a, b, c] = [{ start: 5, end: 8 }, { start: 8, end: 18 }, { start: 40, end: 45 }];
  assert.deepEqual(freeSelection([a], a, 120), { start: 8, end: 18 });
  assert.deepEqual(freeSelection([a, b], a, 120), { start: 18, end: 28 });
  assert.deepEqual(freeSelection([a, b, c], c, 120), { start: 45, end: 55 });
  // Después no hay lugar: el primero que haya.
  assert.deepEqual(freeSelection([a, b, c], c, 50), { start: 18, end: 28 });
  assert.deepEqual(freeSelection([c], c, 50), { start: 0, end: 10 });
  // Con el audio entero elegido, o si es muy corto, se encima.
  assert.deepEqual(freeSelection([{ start: 0, end: 30 }], { start: 0, end: 30 }, 30), { start: 20, end: 30 });
  assert.deepEqual(freeSelection([{ start: 0, end: 3 }], { start: 0, end: 3 }, 3), { start: 0, end: 3 });
});

test('los campos aceptan coma o punto y también minutos', () => {
  assert.equal(parseSeconds('1,5'), 1.5);
  assert.equal(parseSeconds(' 12.25 '), 12.25);
  assert.equal(parseSeconds('1:05,5'), 65.5);
  // La «s» está escrita al lado del campo.
  for (const text of ['23 s', '23s', '23.', '23 S']) assert.equal(parseSeconds(text), 23, text);
  for (const bad of ['', 'abc', '-1', '1:75', '1,2,3', 'Infinity']) assert.equal(parseSeconds(bad), null, bad);
});

test('formatSeconds usa coma y muestra minutos solo si hacen falta', () => {
  assert.equal(formatSeconds(1.5), '1,50');
  assert.equal(formatSeconds(65.5), '1:05,50');
  assert.equal(formatSeconds(59.999), '1:00,00');
});

test('lo que dura un tramo se dice siempre en segundos', () => {
  assert.equal(formatLength(1.5), '1,50');
  assert.equal(formatLength(60), '60,00');
});

test('un link que trae el momento elige desde ahí', () => {
  assert.deepEqual(initialSelection(180, 75), { start: 75, end: 85 });
  assert.deepEqual(initialSelection(40, 35), { start: 35, end: 40 }, 'cerca del final, hasta donde llegue');
  assert.deepEqual(initialSelection(40, 0), { start: 0, end: 40 });
  assert.deepEqual(initialSelection(40, null), { start: 0, end: 40 });
  assert.deepEqual(initialSelection(40, 90), { start: 0, end: 40 }, 'un momento que no existe no cuenta');
});

test('el momento de un video se escribe como lo muestra YouTube, y un número solo son minutos', () => {
  assert.equal(parseMoment('1:02:30'), 3750);
  assert.equal(parseMoment('12:34'), 754);
  assert.equal(parseMoment(' 15 '), 900);
  assert.equal(parseMoment('0:00'), 0);
  assert.equal(parseMoment('90:05'), 5405);
  for (const bad of ['', 'abc', '1:75', '1:60:00', '-3', '1:2:3:4', '1,5', ':30', '5:']) assert.equal(parseMoment(bad), null, bad);
});

test('formatClock muestra horas solo si hacen falta', () => {
  assert.equal(formatClock(8070), '2:14:30');
  assert.equal(formatClock(754.6), '12:34');
  assert.equal(formatClock(5), '0:05');
  for (const text of ['0:05', '12:34', '1:02:30']) assert.equal(formatClock(parseMoment(text)), text);
});

test('de una grabación se ofrece lo que suena, sin el silencio de las puntas', () => {
  const rate = 1000;
  /** Un canal de `seconds` segundos que suena entre `from` y `to`, con un ruido de fondo mínimo. */
  const channel = (seconds, from, to, level = 0.5) => Float32Array.from({ length: seconds * rate }, (_, i) => (
    (i >= from * rate && i < to * rate ? level : 0.0004) * (i % 2 ? 1 : -1)
  ));
  const near = (actual, expected) => {
    for (const key of ['start', 'end']) assert.ok(Math.abs(actual[key] - expected[key]) < 0.002, `${key}: ${actual[key]}`);
  };
  near(heardSelection([channel(20, 3, 15)], rate), { start: 2.95, end: 15.05 });
  near(heardSelection([channel(20, 5, 6), channel(20, 3, 4)], rate), { start: 2.95, end: 6.05 });
  near(heardSelection([channel(20, 0, 20)], rate), { start: 0, end: 20 });
  near(heardSelection([channel(20, 3, 4, 0.02)], rate), { start: 2.95, end: 4.05 });
  near(heardSelection([channel(120, 4, 110)], rate), { start: 3.95, end: 13.95 });
  assert.equal(heardSelection([new Float32Array(2000)], rate), null);
  assert.equal(heardSelection([new Float32Array(2000).fill(0.0001)], rate), null, 'al comprimirlo, el silencio deja de ser justo cero');
});
