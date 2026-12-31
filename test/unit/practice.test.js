import test from 'node:test';
import assert from 'node:assert/strict';
import { createPractice } from '../../src/shared/practice.js';

/** La práctica con un reloj que se mueve a mano. Cada sonido dura 5 segundos. */
function setup() {
  let time = 0;
  const practice = createPractice({ now: () => time, seconds: 5 });
  return {
    practice,
    playing: () => [...practice.playing().keys()],
    waiting: () => practice.waiting().map(({ id }) => id),
    settle: () => new Promise((resolve) => setImmediate(resolve)),
    pass(seconds) {
      time += seconds;
      return practice.tick();
    },
  };
}

test('clic: suena, encima de lo que haya, y si ya sonaba vuelve a empezar', () => {
  const { practice, playing, pass } = setup();
  assert.equal(practice.busy(), false);
  assert.match(practice.click('gol'), /«gol» suena/);
  assert.equal(practice.busy(), true);
  assert.match(practice.click('risas'), /«risas» suena encima/);
  assert.deepEqual(playing(), ['gol', 'risas']);
  pass(3);
  assert.equal(practice.playing().get('gol').progress, 0.6);
  assert.match(practice.click('gol'), /«gol» volvió a empezar/);
  assert.equal(practice.playing().get('gol').progress, 0);
  pass(2.5);
  assert.deepEqual(playing(), ['gol'], 'risas ya terminó');
});

test('clic derecho: para el que suena, y a otro lo pone en la cola', async () => {
  const { practice, playing, waiting, pass, settle } = setup();
  assert.match(practice.rightClick('gol'), /no sonaba nada.*«gol»/);
  await settle();
  assert.match(practice.rightClick('risas'), /«risas» quedó en la cola/);
  practice.rightClick('bocina');
  assert.deepEqual([playing(), waiting()], [['gol'], ['risas', 'bocina']]);
  assert.match(practice.rightClick('gol'), /«gol» paró, y sigue «risas»/);
  await settle();
  assert.deepEqual([playing(), waiting()], [['risas'], ['bocina']]);
  assert.match(pass(5.1), /Terminó «risas».*«bocina»/);
  await settle();
  assert.deepEqual([playing(), waiting()], [['bocina'], []]);
  assert.equal(pass(1), '', 'si no pasó nada, no hay nada para contar');
  assert.match(practice.rightClick('bocina'), /«bocina» paró\.$/);
  assert.equal(practice.busy(), false);
});

test('Detener corta todo, también lo que espera', () => {
  const { practice, playing, waiting } = setup();
  practice.click('gol');
  practice.rightClick('risas');
  assert.match(practice.stop(), /todo/);
  assert.deepEqual([playing(), waiting(), practice.busy()], [[], [], false]);
});
