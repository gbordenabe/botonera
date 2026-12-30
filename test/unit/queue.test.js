import test from 'node:test';
import assert from 'node:assert/strict';
import { createQueue } from '../../src/shared/queue.js';

/** Un reproductor de mentira: suena lo que diga `playing` hasta que la prueba llame a finish(). */
function setup({ broken = [] } = {}) {
  const played = [];
  let playing = null;
  const queue = createQueue({
    isBusy: () => playing !== null,
    async play(id) {
      await null;
      if (broken.includes(id)) return;
      played.push(id);
      playing = id;
    },
  });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  return {
    queue,
    ids: () => queue.waiting().map(({ id }) => id),
    turnOf: (index) => queue.waiting()[index].turn,
    played,
    settle,
    start: (id) => { playing = id; },
    async finish() {
      playing = null;
      queue.advance();
      await settle();
    },
  };
}

test('el primero arranca enseguida y los demás esperan su turno, aunque se repitan', async () => {
  const { queue, ids, played, settle, finish } = setup();
  for (const id of ['gol', 'risas', 'gol']) queue.add(id);
  await settle();
  assert.deepEqual(played, ['gol']);
  assert.deepEqual(ids(), ['risas', 'gol']);
  await finish();
  assert.deepEqual(played, ['gol', 'risas']);
  await finish();
  await finish();
  assert.deepEqual(played, ['gol', 'risas', 'gol']);
  assert.deepEqual(queue.waiting(), []);
});

test('espera a lo que ya estaba sonando', async () => {
  const { queue, played, settle, start, finish } = setup();
  start('otro');
  queue.add('gol');
  await settle();
  assert.deepEqual(played, []);
  await finish();
  assert.deepEqual(played, ['gol']);
});

test('uno que no se puede reproducir no traba la cola', async () => {
  const { queue, played, settle } = setup({ broken: ['roto'] });
  for (const id of ['roto', 'roto', 'gol']) queue.add(id);
  await settle();
  assert.deepEqual(played, ['gol']);
});

test('sacar un sonido le quita todos sus turnos y corre a los demás', async () => {
  const { queue, ids, played, settle, finish } = setup();
  for (const id of ['gol', 'risas', 'bocina', 'risas']) queue.add(id);
  await settle();
  queue.remove(['risas']);
  assert.deepEqual(ids(), ['bocina']);
  await finish();
  assert.deepEqual(played, ['gol', 'bocina']);
});

test('vaciarla deja sin turno a los que esperaban', async () => {
  const { queue, played, settle, finish } = setup();
  for (const id of ['gol', 'risas']) queue.add(id);
  await settle();
  queue.clear();
  await finish();
  assert.deepEqual(played, ['gol']);
});

test('un turno se puede sacar sin tocar los otros del mismo sonido', async () => {
  const { queue, ids, turnOf, settle } = setup();
  for (const id of ['gol', 'risas', 'bocina', 'risas']) queue.add(id);
  await settle();
  queue.drop(turnOf(0));
  assert.deepEqual(ids(), ['bocina', 'risas']);
  // Ya no está: pudo arrancar mientras se iba a sacar.
  queue.drop(-1);
  assert.deepEqual(ids(), ['bocina', 'risas']);
});

test('un turno se puede pasar adelante de otro o al final', async () => {
  const { queue, ids, turnOf, settle } = setup();
  for (const id of ['gol', 'a', 'b', 'c']) queue.add(id);
  await settle();
  queue.move(turnOf(2), turnOf(0));
  assert.deepEqual(ids(), ['c', 'a', 'b']);
  queue.move(turnOf(0), null);
  assert.deepEqual(ids(), ['a', 'b', 'c']);
  queue.move(turnOf(1), turnOf(1));
  assert.deepEqual(ids(), ['a', 'b', 'c'], 'adelante de sí mismo queda igual');
});

test('mover un turno que ya arrancó, o adelante de uno que ya arrancó, no rompe la cola', async () => {
  const { queue, ids, turnOf, settle, finish } = setup();
  for (const id of ['gol', 'a', 'b', 'c']) queue.add(id);
  await settle();
  const started = turnOf(0);
  await finish();
  queue.move(started, null);
  assert.deepEqual(ids(), ['b', 'c'], 'no vuelve a entrar');
  queue.move(turnOf(1), started);
  assert.deepEqual(ids(), ['c', 'b'], 'va primero, que es donde estaba el otro');
});

test('un sonido que cambia de identificador conserva sus turnos', async () => {
  const { queue, ids, played, settle, finish } = setup();
  for (const id of ['gol', 'viejo', 'risas', 'viejo']) queue.add(id);
  await settle();
  queue.replace('viejo', 'nuevo');
  assert.deepEqual(ids(), ['nuevo', 'risas', 'nuevo']);
  await finish();
  assert.deepEqual(played, ['gol', 'nuevo']);
});
