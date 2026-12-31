// Los textos que mandan a tocar algo tienen que nombrarlo como se llama.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const QUOTED = /«([^»${}]+)»/g;

test('los botones que se nombran en la pantalla y en la guía existen', () => {
  const screen = read('src/renderer/index.html');
  const texts = `${screen}${read('src/renderer/guide.js')}`.replace(/^\/\/.*$/gm, '');
  const names = new Set([...texts.matchAll(QUOTED)].map(([, name]) => name));
  assert.ok(names.size >= 8, [...names].join());
  const buttons = `${screen}${read('src/renderer/pads.js')}${read('src/main/tray.js')}`.replaceAll(QUOTED, '');
  for (const name of names) assert.match(buttons, new RegExp(`(>|'|<strong>|\\s)${name}(<|')`), `no hay nada que se llame «${name}»`);
});

test('las partes de Ajustes que nombra el README existen', () => {
  const sections = [...read('src/renderer/index.html').matchAll(/data-section="\w+">([^<]+)</g)].map(([, name]) => name);
  const named = [...read('README.md').matchAll(/Ajustes → ([^*,.):;]+)\*\*/g)].map(([, name]) => name);
  assert.ok(named.length >= 5, named.join());
  for (const name of named) assert.ok(sections.includes(name), `Ajustes no tiene «${name}»`);
});
