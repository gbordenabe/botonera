import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, hidePerson } from '../informe/texto.js';

const DATA = {
  version: '1.4.0',
  date: '29/12/2026 14:30',
  computer: [['macOS', '26.1 (25B78)'], ['Chip', 'Apple M3']],
  app: [['Estado', 'Tu voz y los sonidos salen por BlackHole 2ch.'], ['Permiso del micrófono', 'granted']],
  devices: [['Entrada', 'BlackHole 2ch (Virtual)'], ['Salida', 'Raro | con barra']],
  person: [['Apretar Control + Option + 1', 'Llegó en 2,1 s']],
  tests: [
    { file: 'sonidos.test.js', name: 'suena', status: 'pass', ms: 12.4 },
    { file: 'ruido.test.js', name: 'filtra', status: 'fail', ms: 900, error: 'Error: no filtró\n    at x ```raro```' },
    { file: 'cable.test.js', name: 'cable', status: 'skip', ms: 0, reason: 'No hay cable' },
  ],
};

test('el informe empieza por el resultado y muestra completa cada falla', () => {
  const text = buildReport(DATA);
  assert.match(text, /^# Botonera 1\.4\.0 en Mac\n/);
  assert.match(text, /1 pasó, 1 falló y 1 se salteó/);
  assert.match(text, /### filtra\n\n`ruido\.test\.js`/);
  assert.ok(text.includes('Error: no filtró\n    at x ```raro```'));
  assert.ok(text.indexOf('## Fallas') < text.indexOf('## Todas las pruebas'));
  assert.match(text, /No hay cable/);
});

test('un nombre con barra no rompe la tabla, ni un error con comillas el bloque de código', () => {
  const text = buildReport(DATA);
  assert.ok(text.includes('| Salida | Raro \\| con barra |'));
  assert.match(text, /\n````text\nError: no filtró[^]*```raro```\n````\n/);
});

test('si no falló nada lo dice, y sin nadie presente no inventa respuestas', () => {
  const text = buildReport({ ...DATA, person: null, tests: [DATA.tests[0], { ...DATA.tests[0], name: 'otra' }] });
  assert.match(text, /2 pasaron, ninguna falló y ninguna se salteó/);
  assert.doesNotMatch(text, /## Fallas/);
  assert.match(text, /No había nadie/);
});

test('si había alguien pero no llegó a contestar, no dice que no había nadie', () => {
  const text = buildReport({ ...DATA, person: [] });
  assert.doesNotMatch(text, /No había nadie/);
  assert.match(text, /No llegó a contestar/);
});

test('un informe a medio hacer lo dice arriba de todo, con lo que haya hasta ahí', () => {
  const text = buildReport({ ...DATA, finished: false });
  assert.ok(text.indexOf('Se cortó antes de terminar') < text.indexOf('1 pasó'));
  assert.match(text, /Se cortó antes de terminar/);
  assert.match(text, /### filtra/);
  assert.doesNotMatch(buildReport({ ...DATA, finished: true }), /Se cortó/);
});

test('si las pruebas no llegaron a correr, no parece que pasó todo', () => {
  assert.match(buildReport({ ...DATA, tests: [] }), /No corrió ninguna prueba/);
});

test('no lleva el usuario de la computadora', () => {
  const person = { home: '/Users/juanperez', user: 'juanperez' };
  assert.equal(hidePerson('en /Users/juanperez/Desktop, de JuanPerez', person), 'en ~/Desktop, de (usuario)');
  const ana = { home: '/Users/ana', user: 'ana' };
  assert.equal(hidePerson('la ventana de ana, en /Users/ana/x', ana), 'la ventana de (usuario), en ~/x', 'tachado adentro de una palabra, delata cuál es');
  assert.equal(hidePerson('AirPods de Ana', ana), 'AirPods de (usuario)');
  assert.equal(hidePerson('Peña y peñas', { home: '/Users/peña', user: 'peña' }), '(usuario) y peñas');
});
