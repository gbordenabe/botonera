import test from 'node:test';
import assert from 'node:assert/strict';
import {
  archivedSounds, describeExport, describeImport, describeLoss, describeSounds, findSound, formatSize, listOriginals,
  listRecordings, liveSounds, nextColor, recordingName, soundsInView, soundsToPreload,
} from '../../src/shared/library.js';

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

test('el resumen de lo importado cuenta solo lo que pasó', () => {
  const summary = (added, repeated, long, failed) => describeImport({ added, repeated, long, failed });
  assert.equal(summary(14, 6, 2, 0),
    'Agregué 14 sonidos. 6 ya los tenías. 2 duran más de 1 minuto: agregalos sueltos para recortarlos.');
  assert.equal(summary(1, 1, 1, 1),
    'Agregué 1 sonido. 1 ya lo tenías. 1 dura más de 1 minuto: agregalo suelto para recortarlo. 1 no se pudo leer.');
  assert.equal(summary(3, 0, 0, 0), 'Agregué 3 sonidos.');
  assert.equal(summary(0, 6, 0, 0), 'No había nada nuevo: ya tenías los 6 sonidos.');
  assert.equal(summary(0, 1, 0, 0), 'No había nada nuevo: ya tenías ese sonido.');
  assert.equal(summary(0, 0, 0, 2), 'No agregué ningún sonido. 2 no se pudieron leer.');
});

test('el resumen de lo exportado dice dónde quedó, cuánto pesa y qué faltó', () => {
  assert.equal(describeExport({ saved: 14, missing: 0, name: 'Audios.zip', bytes: 23.4e6 }), 'Guardé 14 sonidos en «Audios.zip» (23 MB).');
  assert.equal(describeExport({ saved: 1, missing: 1, name: 'A.zip', bytes: 2000 }),
    'Guardé 1 sonido en «A.zip» (menos de 1 MB). 1 quedó afuera porque falta su audio.');
  assert.match(describeExport({ saved: 1, missing: 3, name: 'A.zip', bytes: 2000 }), /3 quedaron afuera porque falta su audio\.$/);
});

test('se preparan de antemano los que tienen atajo y los que se ven, hasta un tope', () => {
  const full = state('board');
  Object.assign(full.boards[1].sounds[0], { shortcut: 'F6' });
  for (const item of full.boards.flatMap((board) => board.sounds)) item.duration = 10;
  assert.deepEqual(ids(soundsToPreload(full, 100)), ['4', '1', '2']);
  assert.deepEqual(ids(soundsToPreload(full, 20)), ['4', '1']);
  full.boards[0].sounds[0].shortcut = 'F7';
  assert.deepEqual(ids(soundsToPreload(full, 100)), ['1', '4', '2'], 'sin repetir');
});

test('lo preparado de antemano no pasa el tope: primero los atajos cortos, después lo último que se usó', () => {
  const lasting = (id, duration, extra) => sound(id, { duration, ...extra });
  const full = state('board');
  full.boards[0].sounds = [
    lasting('largo', 60, { shortcut: 'F1' }), lasting('eterno', 60, { shortcut: 'F2' }), lasting('corto', 2, { shortcut: 'F3' }),
    lasting('visto', 5),
  ];
  full.boards[1].sounds = [lasting('usado', 30), lasting('viejo', 30)];
  assert.deepEqual(ids(soundsToPreload(full, 70)), ['corto', 'largo', 'visto'], 'uno que no entra no deja afuera al resto');
  assert.deepEqual(ids(soundsToPreload(full, 160, ['usado', 'viejo', 'borrado'])), ['corto', 'largo', 'eterno', 'usado', 'visto']);
});

test('cada audio nuevo toma el color que le sigue al último del tablero', () => {
  assert.equal(nextColor([]), 'amarillo');
  assert.equal(nextColor([{ color: 'amarillo' }, { color: 'rosa' }]), 'violeta');
  // Con ocho partes del mismo color, contar sonidos volvía a caer en el mismo.
  assert.equal(nextColor(Array(8).fill({ color: 'amarillo' })), 'naranja');
  assert.equal(nextColor([{ color: 'hueso' }]), 'amarillo');
});

test('las listas y la búsqueda recorren todos los tableros', () => {
  assert.deepEqual(ids(liveSounds(state('board'))), ['1', '2', '4']);
  assert.deepEqual(ids(archivedSounds(state('board'))), ['3', '5']);
  assert.equal(findSound(state('board'), '5').id, '5');
  assert.equal(findSound(state('board'), 'x'), undefined);
});

test('cada original dice de dónde vino, cuánto ocupa y qué sonidos salieron de él, el más pesado primero', () => {
  const from = (original) => ({ original, start: 0, end: 1 });
  const state = {
    originals: [
      { id: 'a', title: 'entrevista', link: null },
      { id: 'b', title: 'Partido', link: 'https://www.youtube.com/watch?v=abc' },
    ],
    boards: [
      { name: 'Rex', sounds: [
        { id: '1', name: 'Rex 1', cut: from('b') }, { id: '2', name: 'suelto', cut: null }, { id: '3', name: 'Rex 2', cut: from('b'), archived: true },
      ] },
      { name: 'Vacío', sounds: [] },
      { name: 'Otro', sounds: [{ id: '4', name: 'gol', cut: from('b') }, { id: '5', name: 'hola', cut: from('a') }] },
    ],
  };
  assert.deepEqual(listOriginals(state, { a: 5, b: 2e8 }), [
    { id: 'b', title: 'Partido', source: 'youtube.com', bytes: 2e8, count: 3, places: 'Rex: Rex 1, Rex 2 (archivado) · Otro: gol' },
    { id: 'a', title: 'entrevista', source: 'archivo', bytes: 5, count: 1, places: 'Otro: hola' },
  ]);
});

test('las grabaciones van aparte, la última primero, tengan sonidos o no', () => {
  const state = {
    originals: [
      { id: 'a', title: 'Primera', link: null, recorded: true, duration: 45 },
      { id: 'b', title: 'Partido', link: 'https://youtu.be/abc', recorded: false, duration: 60 },
      { id: 'c', title: 'Segunda', link: null, recorded: true, duration: 192 },
    ],
    boards: [{ name: 'Rex', sounds: [{ id: '1', name: 'gol', cut: { original: 'c', start: 0, end: 1 } }] }],
  };
  assert.deepEqual(listRecordings(state, { a: 1e6, b: 5, c: 6e6 }), [
    { id: 'c', title: 'Segunda', source: 'grabación', bytes: 6e6, count: 1, places: 'Rex: gol', duration: 192 },
    { id: 'a', title: 'Primera', source: 'grabación', bytes: 1e6, count: 0, places: '', duration: 45 },
  ]);
  assert.deepEqual(listOriginals(state, {}).map(({ source }) => source), ['grabación', 'youtu.be', 'grabación']);
});

test('antes de borrar originales se dice justo lo que se pierde', () => {
  const link = { source: 'youtube.com', count: 1 };
  const file = { source: 'archivo', count: 2 };
  const recording = { source: 'grabación', count: 0 };
  assert.equal(describeLoss([link]), 'Su sonido sigue sonando igual, pero no lo vas a poder alargar, solo acortar. Si volvés a pegar el mismo link, se baja de nuevo.');
  assert.equal(describeLoss([file]), 'Sus 2 sonidos siguen sonando igual, pero no los vas a poder alargar, solo acortar.');
  assert.equal(describeLoss([recording]), 'La grabación no se puede recuperar.');
  assert.equal(describeLoss([{ ...recording, count: 1 }, recording]), 'Su sonido sigue sonando igual, pero no lo vas a poder alargar, solo acortar. Las grabaciones no se pueden recuperar.');
});

test('una grabación se llama por cuándo se hizo', () => {
  assert.equal(recordingName(new Date(2026, 11, 31, 9, 5)), 'Grabación 31-12-2026 09:05');
});

test('los tamaños se leen de un vistazo', () => {
  assert.deepEqual([0, 9e5, 1.4e6, 380e6, 999.4e6, 1.25e9, 12e9].map(formatSize), [
    'menos de 1 MB', 'menos de 1 MB', '1 MB', '380 MB', '999 MB', '1,3 GB', '12,0 GB',
  ]);
});
