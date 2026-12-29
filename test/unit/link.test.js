import test from 'node:test';
import assert from 'node:assert/strict';
import { asLink, asMoment } from '../../src/main/validate.js';
import { toLink } from '../../src/shared/link.js';

test('acepta links como se copian del navegador o se escriben a mano', () => {
  assert.equal(toLink(' https://www.youtube.com/watch?v=abc&t=754 '), 'https://www.youtube.com/watch?v=abc&t=754');
  assert.equal(toLink('youtu.be/abc?t=5'), 'https://youtu.be/abc?t=5');
  assert.equal(toLink('http://x.com/a/status/1'), 'http://x.com/a/status/1');
});

test('lo que no es un link público no pasa', () => {
  const bad = ['', 'hola', 'hola que tal', 'file:///C:/Windows/win.ini', 'javascript:alert(1)', 'ytsearch:gol', '--exec=calc',
    'C:\\videos\\a.mp4', 'https://localhost/x', 'https://usuario:clave@youtube.com/x', `https://a.com/${'x'.repeat(3000)}`,
    'https://a.com/x\nhttps://b.com/y'];
  for (const text of bad) assert.equal(toLink(text), null, text);
});

test('el proceso principal vuelve a controlar el link y el momento', () => {
  assert.equal(asLink('https://youtu.be/abc'), 'https://youtu.be/abc');
  for (const bad of ['hola', null, 5, {}, ['https://youtu.be/abc']]) assert.throws(() => asLink(bad), /link/);
  assert.equal(asMoment(754.5), 754.5);
  for (const bad of [-1, NaN, Infinity, '5', null, 1e9]) assert.throws(() => asMoment(bad));
});
