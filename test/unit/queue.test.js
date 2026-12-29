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
  const { queue, played, settle, finish } = setup();
  for (const id of ['gol', 'risas', 'gol']) queue.add(id);
  await settle();
  assert.deepEqual(played, ['gol']);
  assert.deepEqual(queue.waiting(), ['risas', 'gol']);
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
  const { queue, played, settle, finish } = setup();
  for (const id of ['gol', 'risas', 'bocina', 'risas']) queue.add(id);
  await settle();
  queue.remove(['risas']);
  assert.deepEqual(queue.waiting(), ['bocina']);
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
