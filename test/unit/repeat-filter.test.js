import test from 'node:test';
import assert from 'node:assert/strict';
import { createRepeatFilter } from '../../src/main/repeat-filter.js';

/** Manda pulsaciones en los instantes indicados (en ms) y devuelve cuándo se disparó. */
function simulate(t, times) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 10_000 });
  const fired = [];
  const press = createRepeatFilter(() => fired.push(Date.now() - 10_000));
  let now = 0;
  for (const time of times) {
    // De a 1 ms: en un salto grande, el reloj simulado ya marca el final cuando corre cada espera.
    for (; now < time; now += 1) t.mock.timers.tick(1);
    press('sonido');
  }
  for (let i = 0; i < 200; i += 1) t.mock.timers.tick(1);
  return fired;
}
const held = (from, delay, until) => {
  const times = [from];
  for (let at = from + delay; at <= until; at += 33) times.push(at);
  return times;
};

test('una pulsación dispara al instante', (t) => {
  assert.deepEqual(simulate(t, [0]), [0]);
});

test('mantener apretado dispara una sola vez, con cualquier demora inicial de Windows', async (t) => {
  for (const delay of [33, 250, 500, 1000]) {
    await t.test(`${delay} ms`, (st) => assert.deepEqual(simulate(st, held(0, delay, 3000)), [0]));
  }
});

test('apretar varias veces rápido dispara todas, con una espera corta', (t) => {
  assert.deepEqual(simulate(t, [0, 180, 360]), [0, 240, 420]);
});

test('después de soltar vuelve a disparar', (t) => {
  assert.deepEqual(simulate(t, [...held(0, 500, 1500), 1900, 4000]), [0, 1960, 4000]);
});

test('cada atajo se filtra por separado', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 10_000 });
  const fired = [];
  const press = createRepeatFilter((id) => fired.push(id));
  press('a');
  press('b');
  assert.deepEqual(fired, ['a', 'b']);
});
