import test from 'node:test';
import assert from 'node:assert/strict';
import { archivedSounds, findSound, liveSounds, soundsInView } from '../../src/shared/library.js';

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

test('las listas y la búsqueda recorren todos los tableros', () => {
  assert.deepEqual(ids(liveSounds(state('board'))), ['1', '2', '4']);
  assert.deepEqual(ids(archivedSounds(state('board'))), ['3', '5']);
  assert.equal(findSound(state('board'), '5').id, '5');
  assert.equal(findSound(state('board'), 'x'), undefined);
});
