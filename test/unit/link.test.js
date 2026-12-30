import test from 'node:test';
import assert from 'node:assert/strict';
import { asLink, asMoment } from '../../src/main/validate.js';
import { momentIn, toLink, videoIn } from '../../src/shared/link.js';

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

test('reconoce un video de YouTube, esté como esté escrito el link', () => {
  const id = 'dQw4w9WgXcQ';
  const links = [
    `https://www.youtube.com/watch?v=${id}`, `https://youtube.com/watch?app=desktop&v=${id}&list=PLabc&index=3`,
    `https://m.youtube.com/watch?v=${id}&t=43s`, `https://music.youtube.com/watch?v=${id}`, `http://YouTube.com/watch?v=${id}#t=5`,
    `https://youtu.be/${id}`, `https://youtu.be/${id}?si=AbC-1_2&t=43`, `https://www.youtube.com/shorts/${id}?feature=share`,
    `https://www.youtube.com/live/${id}`, `https://www.youtube.com/embed/${id}`, `https://www.youtube-nocookie.com/embed/${id}`,
  ];
  for (const link of links) assert.equal(videoIn(link), `youtube:${id}`, link);
});

test('nunca confunde dos videos, ni toma por video lo que no lo es', () => {
  // Las mayúsculas importan: son dos videos distintos.
  assert.notEqual(videoIn('https://youtu.be/dQw4w9WgXcQ'), videoIn('https://youtu.be/dqw4w9wgxcq'));
  for (const link of [
    'https://www.youtube.com/playlist?list=PLabcdefghijk', 'https://www.youtube.com/@canal', 'https://www.youtube.com/watch?v=corto',
    'https://www.youtube.com/watch', 'https://youtu.be/', 'https://notyoutube.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com.otro.com/watch?v=dQw4w9WgXcQ', 'https://www.tiktok.com/@a/video/6742501081818877190',
  ]) assert.equal(videoIn(link), null, link);
});

test('lee el momento de un link de YouTube', () => {
  const cases = {
    't=43': 43, 't=43s': 43, 't=1m30s': 90, 't=1h2m30s': 3750, 't=2h': 7200, 'start=12': 12, '': null, 't=': null, 't=hola': null, 't=0': 0,
  };
  for (const [query, expected] of Object.entries(cases)) {
    assert.equal(momentIn(`https://www.youtube.com/watch?v=dQw4w9WgXcQ&${query}`), expected, query);
  }
  assert.equal(momentIn('https://youtu.be/dQw4w9WgXcQ#t=1m5s'), 65);
  // En X, `t` es otra cosa.
  assert.equal(momentIn('https://x.com/a/status/1?t=123&s=20'), null);
});
