import test from 'node:test';
import assert from 'node:assert/strict';
import { partsAfter, startsOfSeries } from '../../src/shared/series.js';
import { partName } from '../../src/shared/split.js';

/** Un sonido por nombre, que también es su id. Los que empiezan con «-» están archivados. */
const board = (...names) => names.map((name) => (
  name.startsWith('-') ? { id: name.slice(1), name: name.slice(1), archived: true } : { id: name, name, archived: false }
));
const after = (sounds, id) => partsAfter(sounds, id).map((sound) => sound.id);

test('siguen los del mismo nombre con número más alto, por número y no por lugar', () => {
  const sounds = board('Rex 5 10', 'Rex 5 1', 'risas', 'Rex 5 3', 'Rex 5 2', 'Rex 5 9');
  assert.deepEqual(after(sounds, 'Rex 5 1'), ['Rex 5 2', 'Rex 5 3', 'Rex 5 9', 'Rex 5 10']);
  assert.deepEqual(after(sounds, 'Rex 5 3'), ['Rex 5 9', 'Rex 5 10'], 'se puede empezar por el medio, y si falta uno sigue');
  assert.deepEqual(after(sounds, 'Rex 5 10'), []);
  assert.deepEqual(after(sounds, 'risas'), []);
});

test('no mezcla nombres parecidos', () => {
  const sounds = board('gol 1', 'golazo 2', 'gol 2 bis', 'el gol 2', 'gol', '2', 'gol 3');
  assert.deepEqual(after(sounds, 'gol 1'), ['gol 3']);
  assert.deepEqual(after(sounds, 'gol'), [], 'sin número no hay de dónde seguir');
  assert.deepEqual(after(board('1', '2'), '1'), [], 'un número solo no es el nombre de nada');
});

test('no importan las mayúsculas ni si el número está pegado', () => {
  assert.deepEqual(after(board('Parte 1', 'parte 2', 'PARTE3'), 'Parte 1'), ['parte 2', 'PARTE3']);
});

test('los archivados no cuentan', () => {
  const sounds = board('-gol 1', 'gol 2', '-gol 3', 'gol 4');
  assert.deepEqual(after(sounds, 'gol 2'), ['gol 4']);
  assert.deepEqual([...startsOfSeries(sounds)], [['gol 2', true]], 'la primera es la primera que se ve');
});

test('dice cuáles tienen partes después, y cuál de esas es la primera', () => {
  const sounds = board('Rex 2', 'Rex 1', 'Rex 3', 'risas', 'solo 1');
  assert.deepEqual([...startsOfSeries(sounds)], [['Rex 1', true], ['Rex 2', false]]);
  assert.deepEqual([...startsOfSeries([])], []);
});

test('con un título larguísimo, el nombre se corta distinto del 9 al 10 y siguen siendo partes de lo mismo', () => {
  const title = 'Publicidad Mis Ladrillos + DVD (Febrero 2009) completa y sin cortes HD';
  const names = Array.from({ length: 101 }, (_, i) => partName(title, i + 1));
  assert.notEqual(names[8].slice(0, -2), names[9].slice(0, -3), 'si no, esta prueba no prueba nada');
  const sounds = board(...names);
  assert.deepEqual(after(sounds, names[0]), names.slice(1));
  assert.deepEqual(after(sounds, names[98]), names.slice(99));
  const starts = startsOfSeries(sounds);
  assert.equal(starts.get(names[0]), true);
  assert.equal(starts.get(names[9]), false, 'la 10 tiene antes a la 9');
  assert.equal(starts.has(names[100]), false, 'la última no tiene a quién seguir');
});

test('el corte de un título largo puede caer justo en un espacio', () => {
  // Con el 9 entran 58 letras y con el 10, 57: la última es un espacio, y no se guarda.
  const title = `${'a'.repeat(56)} bc`;
  const names = [9, 10, 11].map((number) => partName(title, number));
  assert.deepEqual(after(board(...names), names[0]), names.slice(1));
});
