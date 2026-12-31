import test from 'node:test';
import assert from 'node:assert/strict';
import {
  asId, asIds, asName, asOriginalFile, asRecording, asRecut, asSettingsPatch, asSoundPatch, asSoundImport, asView, defaultSettings,
  normalizeState,
} from '../../src/main/validate.js';
import { isValidAccelerator } from '../../src/shared/accelerator.js';

const ID = '3f0e8a52-6f0f-4a5e-9f5e-0d6a1f0c1b2a';
const bytes = (head) => Uint8Array.from([...head].map((c) => c.charCodeAt(0)).concat(Array(20).fill(0)));
const wav = bytes('RIFF____WAVE');

test('ids: solo UUID, nunca rutas', () => {
  assert.equal(asId(ID), ID);
  for (const bad of ['../x', '', null, {}, `${ID}/..`, 5]) assert.throws(() => asId(bad));
});

test('nombres: recorta espacios, saca saltos y limita el largo', () => {
  assert.equal(asName('  Gol\n del  Diego '), 'Gol del Diego');
  assert.equal(asName('a'.repeat(200)).length, 60);
  assert.equal(asName(`${'a'.repeat(59)}🎉🎉`), 'a'.repeat(59), 'no deja un emoji cortado por la mitad');
  assert.equal(asName('Gol 🎉'), 'Gol 🎉');
  for (const bad of ['', '   ', null, 3]) assert.throws(() => asName(bad));
});

test('ajustes: acepta campos conocidos dentro de rango y rechaza el resto', () => {
  assert.deepEqual(asSettingsPatch({ micVolume: 1.5, micMuted: true }), { micVolume: 1.5, micMuted: true });
  assert.deepEqual(asSettingsPatch({ mic: { id: 'abc', label: 'Mic' } }), { mic: { id: 'abc', label: 'Mic' } });
  assert.deepEqual(asSettingsPatch({ cable: null }), { cable: null });
  for (const padSize of ['small', 'normal', 'large']) assert.deepEqual(asSettingsPatch({ padSize }), { padSize });
  const off = { cable: { id: 'none', label: '' }, lastCable: { id: 'abc', label: 'CABLE Input' } };
  assert.deepEqual(asSettingsPatch(off), off);
  for (const bad of [{ micVolume: 9 }, { micVolume: NaN }, { micVolume: '1' }, { micMuted: 1 }, { otro: 1 }, { padSize: 'enorme' },
    { mic: { id: 5, label: 'x' } }, { stopShortcut: 'F9' }, null, [], 'x']) {
    assert.throws(() => asSettingsPatch(bad), undefined, JSON.stringify(bad));
  }
});

test('claves peligrosas no pasan como campos conocidos', () => {
  assert.throws(() => asSettingsPatch(JSON.parse('{"__proto__": {"x": 1}}')));
  assert.throws(() => asSettingsPatch({ constructor: 1 }));
  assert.throws(() => asSoundPatch({ toString: 1 }));
});

test('listas de ids: sin repetidos, no vacías y con tope', () => {
  const other = '11111111-1111-4111-8111-111111111111';
  assert.deepEqual(asIds([ID, other, ID]), [ID, other]);
  for (const bad of [[], [ID, '../x'], ID, null, Array(10001).fill(ID)]) assert.throws(() => asIds(bad));
});

test('pestaña: solo las que existen', () => {
  assert.equal(asView('favorites'), 'favorites');
  for (const bad of ['otra', '', null, {}]) assert.throws(() => asView(bad));
});

test('sonido: edita nombre, color, volumen, favorito y archivado, pero no archivo ni atajo', () => {
  assert.deepEqual(asSoundPatch({ name: ' Gol ', color: 'azul', volume: 0.5 }), { name: 'Gol', color: 'azul', volume: 0.5 });
  assert.deepEqual(asSoundPatch({ favorite: true, archived: false }), { favorite: true, archived: false });
  for (const bad of [{ color: 'fucsia' }, { volume: -1 }, { file: '../x' }, { shortcut: 'F6' }, { archived: 1 }]) {
    assert.throws(() => asSoundPatch(bad), undefined, JSON.stringify(bad));
  }
});

test('importar: valida extensión, firma, duración y tamaño', () => {
  const ok = asSoundImport({ name: 'Gol', ext: 'wav', duration: 3, bytes: wav });
  assert.equal(ok.ext, 'wav');
  assert.equal(ok.bytes.byteLength, wav.byteLength);
  const m4a = Uint8Array.from([0, 0, 0, 24, ...bytes('ftypM4A ')]);
  assert.ok(asSoundImport({ name: 'a', ext: 'm4a', duration: 1, bytes: m4a }));
  assert.ok(asSoundImport({ name: 'a', ext: 'mp3', duration: 1, bytes: Uint8Array.from([0xff, 0xfb, 0x90, 0, ...Array(20).fill(0)]) }));
  assert.ok(asSoundImport({ name: 'a', ext: 'mp3', duration: 1, bytes: bytes('ID3') }));
  assert.ok(asSoundImport({ name: 'a', ext: 'ogg', duration: 1, bytes: bytes('OggS') }));
  assert.ok(asSoundImport({ name: 'a', ext: 'flac', duration: 1, bytes: bytes('fLaC') }));
  assert.ok(asSoundImport({ name: 'a', ext: 'wav', duration: 60, bytes: wav }));
  const part = asSoundImport({ name: 'Gol 1', ext: 'wav', duration: 3, bytes: wav, color: 'azul', shade: -1 });
  assert.deepEqual([part.color, part.shade], ['azul', -1]);
  const base = { name: 'Gol', ext: 'wav', duration: 3, bytes: wav };
  for (const bad of [{ color: 'x' }, { shade: 0.5 }, { shade: -1.1 }, { shade: '0' }, { shade: NaN }]) {
    assert.throws(() => asSoundImport({ ...base, ...bad }), undefined, JSON.stringify(bad));
  }
  for (const bad of [{ ext: 'exe' }, { ext: '../wav' }, { ext: 'mp3' }, { duration: 60.5 }, { duration: 0 },
    { bytes: new Uint8Array(0) }, { bytes: 'RIFF' }, { bytes: bytes('MZ') }, { extra: 1 }]) {
    assert.throws(() => asSoundImport({ ...base, ...bad }), undefined, JSON.stringify(Object.keys(bad)));
  }
  assert.throws(() => asSoundImport({ ...base, bytes: new Uint8Array(25 * 1024 * 1024 + 1) }));
});

test('estado en disco: completa lo que falta y descarta lo que no sirve', () => {
  const state = normalizeState({
    version: 1,
    activeBoardId: 'inexistente',
    boards: [{
      id: ID,
      name: 'Memes',
      sounds: [
        { id: ID, name: 'Gol', color: 'azul', volume: 1, shortcut: 'Ctrl+1', file: `${ID}.wav`, duration: 2 },
        { id: ID, name: 'Repetido', color: 'azul', volume: 1, shortcut: null, file: `${ID}.wav`, duration: 2 },
        { id: '11111111-1111-4111-8111-111111111111', name: 'Escape', file: '../../secreto.wav', duration: 2 },
        { id: '22222222-2222-4222-8222-222222222222', name: 'Raro', color: 'x', volume: 99, shortcut: 'G',
          file: '22222222-2222-4222-8222-222222222222.mp3', duration: 2 },
      ],
    }],
    settings: { micVolume: 50, monitorVolume: 0.3 },
  });
  assert.equal(state.activeBoardId, ID);
  assert.deepEqual(state.boards[0].sounds.map((s) => s.name), ['Gol', 'Raro']);
  const odd = state.boards[0].sounds[1];
  assert.deepEqual([odd.color, odd.volume, odd.shortcut], ['amarillo', 1, null]);
  assert.equal(state.settings.micVolume, 1);
  assert.equal(state.settings.monitorVolume, 0.3);
  assert.equal(state.settings.stopShortcut, defaultSettings().stopShortcut);
  // Datos de una versión anterior: no tienen estos campos.
  assert.equal(state.view, 'board');
  assert.deepEqual([odd.favorite, odd.archived, odd.shade], [false, false, 0]);
});

test('de fábrica los sonidos salen bajos y se oyen igual que como les llegan a los demás', () => {
  const { soundsVolume, monitorVolume } = defaultSettings();
  assert.deepEqual([soundsVolume, monitorVolume], [0.1, 1]);
});

test('quien ya usaba la app conserva sus volúmenes', () => {
  const { settings } = normalizeState({
    boards: [{ id: ID, name: 'Memes', sounds: [] }], settings: { soundsVolume: 0.8, monitorVolume: 0.5 },
  });
  assert.deepEqual([settings.soundsVolume, settings.monitorVolume], [0.8, 0.5]);
});

test('el atajo de fábrica para detener se puede usar en cada sistema', () => {
  assert.equal(defaultSettings(false).stopShortcut, 'Ctrl+Shift+F9');
  // En Mac, F9 necesita fn, y el modificador de siempre es Cmd.
  assert.equal(defaultSettings(true).stopShortcut, 'Cmd+Shift+0');
  for (const mac of [true, false]) assert.equal(isValidAccelerator(defaultSettings(mac).stopShortcut, mac), true);
});

test('estado en disco: un atajo repetido queda en el tablero abierto, y Archivados vacío no se abre', () => {
  const uuid = (n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
  const sound = (n, extra) => ({ id: uuid(n), name: `s${n}`, shortcut: 'Ctrl+1', file: `${uuid(n)}.wav`, duration: 1, ...extra });
  const state = normalizeState({
    view: 'archive',
    activeBoardId: uuid(6),
    boards: [
      { id: uuid(5), name: 'Uno', sounds: [sound(1), sound(2, { archived: 'sí' })] },
      { id: uuid(6), name: 'Dos', sounds: [sound(3), sound(4, { shortcut: defaultSettings().stopShortcut, favorite: true })] },
    ],
  });
  assert.deepEqual(state.boards.flatMap((board) => board.sounds).map((item) => item.shortcut), [null, null, 'Ctrl+1', null]);
  assert.equal(state.boards[1].sounds[1].favorite, true);
  assert.equal(state.view, 'board');
  const archived = normalizeState({ view: 'archive', boards: [{ id: uuid(5), sounds: [sound(1), sound(2, { archived: true })] }] });
  assert.equal(archived.view, 'archive');
  assert.deepEqual(archived.boards[0].sounds.map((item) => item.shortcut), ['Ctrl+1', 'Ctrl+1']);
});

test('estado en disco: sin tableros utilizables no es un estado válido', () => {
  for (const bad of [null, [], {}, { boards: [] }, { boards: 'x' }]) assert.throws(() => normalizeState(bad));
});

test('un sonido nuevo puede decir de qué tramo de un original salió', () => {
  const sound = { name: 'Gol', ext: 'wav', duration: 3, bytes: wav };
  const cut = { original: ID, start: 3600, end: 3603 };
  assert.deepEqual(asSoundImport({ ...sound, cut }).cut, cut);
  for (const bad of [
    { ...cut, original: '../x' }, { ...cut, end: 3600 }, { ...cut, start: -1 }, { ...cut, end: 3700 }, { ...cut, end: NaN }, null, 'x',
  ]) assert.throws(() => asSoundImport({ ...sound, cut: bad }), undefined, JSON.stringify(bad));
});

test('volver a recortar: solo el audio nuevo y su tramo', () => {
  const recut = { ext: 'wav', duration: 3, bytes: wav, start: 5, end: 8 };
  assert.deepEqual(asRecut(recut), recut);
  for (const bad of [{ end: 5 }, { end: 100 }, { start: -1 }, { ext: 'mp3' }, { duration: 0 }, { name: 'otro' }, { bytes: 'x' }]) {
    assert.throws(() => asRecut({ ...recut, ...bad }), undefined, JSON.stringify(bad));
  }
  const { start, ...incomplete } = recut;
  assert.throws(() => asRecut(incomplete));
});

test('el original de un archivo: solo formatos conocidos y con algo adentro', () => {
  const file = { title: ' Partido ', ext: 'mp3', bytes: wav };
  assert.deepEqual(asOriginalFile(file), { ...file, title: 'Partido' });
  // Lo que no se espera, como de qué link salió, no pasa.
  assert.deepEqual(Object.keys(asOriginalFile({ ...file, file: 'C:/x', link: 'https://a.com' })), ['title', 'ext', 'bytes']);
  for (const bad of [{ ext: 'exe' }, { ext: '../a' }, { bytes: new Uint8Array() }, { bytes: 'x' }, { title: '' }]) {
    assert.throws(() => asOriginalFile({ ...file, ...bad }), undefined, JSON.stringify(bad));
  }
});

test('una grabación: solo el formato en que graba la app, y hasta lo que entra en el editor', () => {
  const webm = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2]);
  assert.deepEqual(asRecording({ bytes: webm, duration: 12 }), { bytes: webm, duration: 12 });
  assert.equal(asRecording({ bytes: webm, duration: 1200.4 }).duration, 1200, 'lo que se pasa al detenerse no cuenta');
  for (const bad of [
    null, { bytes: webm }, { duration: 1 }, { bytes: wav, duration: 1 }, { bytes: [...webm], duration: 1 },
    { bytes: new Uint8Array(), duration: 1 }, { bytes: webm, duration: 0 }, { bytes: webm, duration: Infinity },
  ]) assert.throws(() => asRecording(bad));
});

test('estado en disco: si la tecla de grabar se repite, queda para lo que ya estaba', () => {
  const read = (settings, shortcut) => normalizeState({
    boards: [{ id: ID, name: 'x', sounds: [{ id: ID.replace('3', '4'), file: `${ID.replace('3', '4')}.wav`, duration: 1, shortcut }] }],
    settings,
  });
  assert.equal(read({ stopShortcut: 'F9', recordShortcut: 'F9' }).settings.recordShortcut, null);
  const state = read({ stopShortcut: 'F9', recordShortcut: 'F8' }, 'F8');
  assert.equal(state.settings.recordShortcut, 'F8');
  assert.equal(state.boards[0].sounds[0].shortcut, null);
  assert.equal(read({ recordShortcut: 'cualquiera' }).settings.recordShortcut, null);
});
