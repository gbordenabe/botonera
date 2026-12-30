import test from 'node:test';
import assert from 'node:assert/strict';
import { dropSpot, soundAfterDrop } from '../../src/shared/arrange.js';

test('soltar entre dos sonidos dice adelante de cuál queda, sin contar los que se mueven', () => {
  const shown = ['1', '2', '3', '4'].map((id) => ({ id }));
  assert.equal(soundAfterDrop(shown, ['4'], 1), '2');
  assert.equal(soundAfterDrop(shown, ['2'], 1), '3', 'en su mismo lugar');
  assert.equal(soundAfterDrop(shown, ['2', '3'], 1), '4');
  assert.equal(soundAfterDrop(shown, ['1'], 4), null, 'al final');
  assert.equal(soundAfterDrop(shown, ['4'], 3), null);
});

test('el lugar donde se suelta sale de la posición del puntero, también entre filas', () => {
  // Dos filas de tres, y una tercera con uno solo. Miden 100 × 50 con 10 de separación.
  const boxes = Array.from({ length: 7 }, (_, i) => {
    const [left, top] = [(i % 3) * 110, Math.floor(i / 3) * 60];
    return { left, top, right: left + 100, bottom: top + 50 };
  });
  const at = (x, y) => dropSpot(boxes, x, y);
  assert.deepEqual(at(20, 25), { index: 0, beside: 0, side: 'before' });
  assert.deepEqual(at(80, 25), { index: 1, beside: 1, side: 'before' });
  assert.deepEqual(at(105, 25), { index: 1, beside: 1, side: 'before' }, 'en el espacio del medio');
  assert.deepEqual(at(310, 25), { index: 3, beside: 2, side: 'after' }, 'al final de la fila la marca queda en esa fila');
  assert.deepEqual(at(20, 85), { index: 3, beside: 3, side: 'before' });
  assert.deepEqual(at(80, 145), { index: 7, beside: 6, side: 'after' });
  assert.deepEqual(at(300, 145), { index: 7, beside: 6, side: 'after' }, 'en lo que sobra de la última fila');
  assert.deepEqual(at(20, 900), { index: 7, beside: 6, side: 'after' }, 'abajo de todo');
  assert.deepEqual(at(80, -20), { index: 0, beside: 0, side: 'before' }, 'arriba de todo');
});
