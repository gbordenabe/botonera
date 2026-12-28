import test from 'node:test';
import assert from 'node:assert/strict';
import { asId, asName, asSettingsPatch, asSoundPatch, asSoundImport, normalizeState } from '../../src/main/validate.js';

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
  for (const bad of ['', '   ', null, 3]) assert.throws(() => asName(bad));
});

test('ajustes: acepta campos conocidos dentro de rango y rechaza el resto', () => {
  assert.deepEqual(asSettingsPatch({ micVolume: 1.5, micMuted: true }), { micVolume: 1.5, micMuted: true });
  assert.deepEqual(asSettingsPatch({ mic: { id: 'abc', label: 'Mic' } }), { mic: { id: 'abc', label: 'Mic' } });
  assert.deepEqual(asSettingsPatch({ cable: null }), { cable: null });
  for (const bad of [{ micVolume: 9 }, { micVolume: NaN }, { micVolume: '1' }, { micMuted: 1 }, { otro: 1 },
    { mic: { id: 5, label: 'x' } }, { stopShortcut: 'F9' }, null, [], 'x']) {
    assert.throws(() => asSettingsPatch(bad), undefined, JSON.stringify(bad));
  }
});

test('claves peligrosas no pasan como campos conocidos', () => {
  assert.throws(() => asSettingsPatch(JSON.parse('{"__proto__": {"x": 1}}')));
  assert.throws(() => asSettingsPatch({ constructor: 1 }));
  assert.throws(() => asSoundPatch({ toString: 1 }));
});

test('sonido: edita nombre, color y volumen, pero no archivo ni atajo', () => {
  assert.deepEqual(asSoundPatch({ name: ' Gol ', color: 'azul', volume: 0.5 }), { name: 'Gol', color: 'azul', volume: 0.5 });
  for (const bad of [{ color: 'fucsia' }, { volume: -1 }, { file: '../x' }, { shortcut: 'F6' }]) {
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
  const base = { name: 'Gol', ext: 'wav', duration: 3, bytes: wav };
  for (const bad of [{ ext: 'exe' }, { ext: '../wav' }, { ext: 'mp3' }, { duration: 10.5 }, { duration: 0 },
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
  assert.equal(state.settings.stopShortcut, 'Ctrl+Shift+F9');
});

test('estado en disco: sin tableros utilizables no es un estado válido', () => {
  for (const bad of [null, [], {}, { boards: [] }, { boards: 'x' }]) assert.throws(() => normalizeState(bad));
});
