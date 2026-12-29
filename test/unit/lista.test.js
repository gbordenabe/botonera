import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Aprietan teclas de verdad o usan el cable real: no van con las demás.
const APART = ['atajos.test.js', 'cable.test.js', 'cable-mac.test.js'];

test('npm run test:app corre todas las pruebas de la app', () => {
  const root = path.join(import.meta.dirname, '..', '..');
  const { scripts } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  // node --test no avisa si un nombre está mal escrito: simplemente no lo corre.
  const listed = scripts['test:app'].split(' ').filter((word) => word.startsWith('test/e2e/')).map((file) => path.basename(file));
  const existing = fs.readdirSync(path.join(root, 'test', 'e2e')).filter((name) => name.endsWith('.test.js') && !APART.includes(name));
  assert.deepEqual(listed.sort(), existing.sort());
});
