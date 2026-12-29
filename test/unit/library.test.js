import test from 'node:test';
import assert from 'node:assert/strict';
import { archivedSounds, describeSounds, findSound, liveSounds, soundsInView } from '../../src/shared/library.js';

const sound = (id, extra = {}) => ({ id, favorite: false, archived: false, ...extra });
const state = (view) => ({
  view,
  activeBoardId: 'a',
  boards: [
    { id: 'a', sounds: [sound('1', { favorite: true }), sound('2'), sound('3', { favorite: true, archived: true })] },
    { id: 'b', sounds: [sound('4', { favorite: true }), sound('5', { archived: true })] },
  ],
});
const ids = (list) => list.map(({ id }) => id);

test('cada pestaña muestra lo suyo, y lo archivado solo aparece en Archivados', () => {
  assert.deepEqual(ids(soundsInView(state('board'))), ['1', '2']);
  assert.deepEqual(ids(soundsInView(state('favorites'))), ['1', '4']);
  assert.deepEqual(ids(soundsInView(state('archive'))), ['3', '5']);
});

test('al borrar un tablero se dice cuánto se pierde, archivados incluidos', () => {
  const board = (live, archived) => ({
    sounds: [...Array(live).fill(sound('v')), ...Array(archived).fill(sound('a', { archived: true }))],
  });
  assert.equal(describeSounds(board(1, 0)), 'su sonido');
  assert.equal(describeSounds(board(5, 0)), 'sus 5 sonidos');
  assert.equal(describeSounds(board(4, 1)), 'sus 5 sonidos, 1 de ellos archivado');
  assert.equal(describeSounds(board(3, 2)), 'sus 5 sonidos, 2 de ellos archivados');
  assert.equal(describeSounds(board(0, 3)), 'sus 3 sonidos, todos archivados');
  assert.equal(describeSounds(board(0, 1)), 'su sonido, que está archivado');
});

test('las listas y la búsqueda recorren todos los tableros', () => {
  assert.deepEqual(ids(liveSounds(state('board'))), ['1', '2', '4']);
  assert.deepEqual(ids(archivedSounds(state('board'))), ['3', '5']);
  assert.equal(findSound(state('board'), '5').id, '5');
  assert.equal(findSound(state('board'), 'x'), undefined);
});
