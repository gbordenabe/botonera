// Lo que cambia en Mac. La interfaz se prueba en cualquier sistema haciéndole creer que está en uno;
// el menú y los permisos, solo en un Mac de verdad.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addFiles, fixture, launch, newProfile, pad } from './helpers.js';

const onlyMac = { skip: process.platform !== 'darwin' && 'Solo en Mac' };
const pretendMac = () => Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'MacIntel' });

test('los atajos se piden y se muestran con los nombres del teclado de Mac', async (t) => {
  const { page, problems } = await launch(t, newProfile(t, { stopShortcut: 'Ctrl+Alt+Shift+F5' }), { init: pretendMac });
  assert.equal(await page.textContent('#stop-shortcut'), 'Control + Option + Shift + F5');
  await addFiles(page, [fixture('bocina.wav')]);
  await pad(page, 'bocina').getByText('Atajo').click();
  await page.click('#shortcut-dialog .shortcut-field button:nth-of-type(1)');
  const hint = page.locator('#shortcut-dialog .hint');
  assert.match(await hint.textContent(), /Control u Option/);
  await page.keyboard.press('KeyG');
  assert.match(await hint.textContent(), /Sumale Control u Option/);
  await page.keyboard.press('Control+Alt+Numpad4');
  await page.waitForFunction(() => document.querySelector('#shortcut-dialog .shortcut-value').textContent === 'Control + Option + Num 4');
  assert.equal(await hint.textContent(), '', 'los teclados de Mac no tienen Bloq Num');
  await page.click('#shortcut-dialog [data-cancel]');
  assert.equal(await pad(page, 'bocina').locator('.pad-shortcut').textContent(), 'Control + Option + Num 4');
  assert.deepEqual(problems, []);
});

test('Cmd + clic empieza a elegir, porque en Mac Ctrl + clic es clic derecho', async (t) => {
  const { page } = await launch(t, newProfile(t), { init: pretendMac });
  await addFiles(page, [fixture('bocina.wav')]);
  await pad(page, 'bocina').locator('.pad-key').click({ modifiers: ['Meta'] });
  await page.waitForSelector('#selection-bar:not([hidden])');
  assert.equal(await page.locator('.pad.playing').count(), 0);
});

test('el menú está en español y no deja recargar ni abrir herramientas de desarrollo', onlyMac, async (t) => {
  const { app } = await launch(t, newProfile(t));
  const menu = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map(({ label, submenu }) => ({
    label, items: submenu.items.filter((item) => item.type !== 'separator').map((item) => [item.role, item.label]),
  })));
  assert.deepEqual(menu.map(({ label }) => label), ['Botonera', 'Edición', 'Ventana']);
  const items = menu.flatMap((section) => section.items);
  for (const role of ['quit', 'copy', 'paste', 'undo', 'minimize']) assert.ok(items.some(([found]) => found === role), role);
  assert.doesNotMatch(JSON.stringify(items), /reload|devtools|zoomin/i);
  assert.doesNotMatch(items.map(([, label]) => label).join(), /Quit|Copy|Paste|Undo|Hide|About|Close/);
});
