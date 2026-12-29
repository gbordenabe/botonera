/**
 * Prueba Botonera en esta computadora y escribe un informe en Markdown.
 * Uso: node test/informe/index.js <informe.md>, con BOTONERA_EXE apuntando a la app instalada.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { run } from 'node:test';
import { addFiles, fixture, launch, newProfile, ROOT, savedState } from '../e2e/helpers.js';
import { buildReport, hidePerson } from './texto.js';

const TESTS = path.join(ROOT, 'test');
// Aprietan teclas o graban con herramientas de Windows.
const ONLY_WINDOWS = ['atajos.test.js', 'cable.test.js'];
const KEY_SECONDS = 30;

const exe = process.env.BOTONERA_EXE;
const [target] = process.argv.slice(2);
if (!exe || !target) throw new Error('Falta BOTONERA_EXE o dónde guardar el informe');

/** Lo que responde un comando del sistema, o por qué no se pudo saber. */
function ask(command, ...args) {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() || '(vacío)';
  } catch (error) {
    return `(no se pudo saber: ${(error.stderr || error.message).trim().split('\n')[0]})`;
  }
}

function describeComputer() {
  const bundle = exe.replace(/\/Contents\/MacOS\/.*$/, '');
  return [
    ['macOS', `${ask('sw_vers', '-productVersion')} (${ask('sw_vers', '-buildVersion')})`],
    ['Chip', ask('sysctl', '-n', 'machdep.cpu.brand_string')],
    ['Memoria', `${Math.round(os.totalmem() / 1024 ** 3)} GB`],
    ['Idioma', ask('defaults', 'read', '-g', 'AppleLocale')],
    ['Teclado', ask('defaults', 'read', path.join(os.homedir(), 'Library/Preferences/com.apple.HIToolbox'), 'AppleSelectedInputSources')
      .match(/"KeyboardLayout Name" = (.+?);/)?.[1] ?? 'no se pudo saber'],
    ['App', bundle],
    ['Firma', ask('codesign', '--verify', '--deep', '--strict', bundle).replace('(vacío)', 'válida')],
    ['Marca de descargada', ask('xattr', '-p', 'com.apple.quarantine', bundle)],
  ];
}

const terminal = process.stdin.isTTY ? readline.createInterface({ input: process.stdin, output: process.stdout }) : null;
const question = async (text) => (await terminal.question(`\n${text} `)).trim() || '(sin respuesta)';

/** Lo que solo se puede saber con alguien adelante: su teclado, su voz y sus oídos. */
async function askPerson(page, sound) {
  if (!terminal) return [];
  const answers = [];
  const note = (what, answer) => answers.push([what, answer]);
  await page.evaluate((id) => window.botonera.setShortcut(id, 'Ctrl+Alt+1'), sound)
    .catch((error) => note('Guardar Control + Option + 1', error.message));
  await page.evaluate(() => {
    window.pressed = new Promise((resolve) => {
      window.botonera.onShortcut(() => resolve(true));
    });
  });
  console.log(`\nApretá Control + Option + 1 (el de arriba de las letras). Tenés ${KEY_SECONDS} segundos.`);
  const since = Date.now();
  const arrived = await page.evaluate((limit) => Promise.race([
    window.pressed, new Promise((resolve) => setTimeout(() => resolve(false), limit)),
  ]), KEY_SECONDS * 1000);
  note('Apretar Control + Option + 1', arrived ? `Llegó a los ${((Date.now() - since) / 1000).toFixed(1)} s` : 'No llegó');
  note('¿Escuchaste una bocina?', await question(arrived
    ? '¿Escuchaste una bocina, bajita, en tus auriculares o parlantes? (sí/no)'
    : 'No me llegó la tecla. ¿Pasó algo en la pantalla cuando la apretaste?'));

  console.log('\nHablá normal durante 5 segundos…');
  const loudest = await page.evaluate(async () => {
    const meter = document.querySelector('#mic-meter');
    let level = 0;
    for (let i = 0; i < 50; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      level = Math.max(level, Number(meter.style.getPropertyValue('--level')));
    }
    return level;
  });
  note('Medidor del micrófono mientras hablabas', `${Math.round(loudest * 100)} %`);
  note('La primera vez que abriste Botonera, ¿macOS la frenó? ¿Cómo la abriste?', await question('La primera vez que abriste Botonera, ¿macOS la frenó? ¿Cómo la abriste?'));
  note('¿Te pidió permiso para usar el micrófono?', await question('¿Te pidió permiso para usar el micrófono? (sí/no)'));
  note('¿Tus amigos te escucharon en Discord?', await question('Si ya la probaste en Discord, ¿escucharon tu voz y los sonidos?'));
  note('Comentarios', await question('¿Notaste algo más? (Enter si no)'));
  return answers;
}

/** Abre la app como la usaría cualquiera, con el cable en automático, y anota lo que ve. */
async function lookAtApp() {
  const cleanups = [];
  const t = { after: (cleanup) => cleanups.push(cleanup) };
  try {
    // Fuera de Mac el cable queda apagado: correr esto en desarrollo no tiene que meterse en una llamada.
    const profile = newProfile(t, { monitorVolume: 0.3, ...(process.platform === 'darwin' && { cable: null }) });
    const { app, page, problems } = await launch(t, profile);
    await addFiles(page, [fixture('bocina.wav')]);
    // Comprobar el cable lleva un par de segundos.
    await page.waitForSelector('#sign.lit', { timeout: 10000 }).catch(() => {});
    const seen = await page.evaluate(async () => {
      const chosen = (id) => document.querySelector(id).selectedOptions[0]?.textContent ?? '(nada)';
      const devices = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind.startsWith('audio'));
      return {
        app: [
          ['Al aire', document.querySelector('#sign.lit') ? 'sí' : 'no'],
          ['Estado', document.querySelector('#status').textContent],
          ['Avisos', [...document.querySelectorAll('.notice p')].map((node) => node.textContent).join(' / ') || 'ninguno'],
          ['Micrófono', chosen('#mic-select')],
          ['Monitor', chosen('#monitor-select')],
          ['Cable', chosen('#cable-select')],
        ],
        devices: devices.map(({ kind, label }) => [kind === 'audioinput' ? 'Entrada' : 'Salida', label || '(sin nombre)']),
      };
    });
    const system = await app.evaluate(({ globalShortcut, systemPreferences }) => ({
      version: process.versions.electron,
      permission: systemPreferences.getMediaAccessStatus?.('microphone') ?? 'no se sabe',
      // Algunas versiones de macOS rechazan los que llevan solo Option.
      shortcuts: ['Alt+1', 'Ctrl+1', 'Ctrl+Alt+1', 'F6', 'num4'].map((keys) => {
        const free = globalShortcut.register(keys, () => {});
        if (free) globalShortcut.unregister(keys);
        return `${keys}: ${free ? 'sí' : 'no'}`;
      }).join(', '),
    }));
    return {
      ...seen,
      app: [
        ...seen.app,
        ['Permiso del micrófono', system.permission],
        ['Atajos que deja registrar', system.shortcuts],
        ['Electron', system.version],
        ['Errores en la consola', problems.join(' / ') || 'ninguno'],
      ],
      person: await askPerson(page, savedState(profile).boards[0].sounds[0].id),
    };
  } catch (error) {
    return { app: [['No pude mirar la app', describeError(error)]], devices: [], person: [] };
  } finally {
    for (const cleanup of cleanups) await cleanup();
  }
}

async function runTests() {
  const list = (folder) => fs.readdirSync(path.join(TESTS, folder))
    .filter((name) => name.endsWith('.test.js') && !ONLY_WINDOWS.includes(name))
    .map((name) => path.join(TESTS, folder, name));
  const results = [];
  // De a una: varias apps a la vez compiten por el audio.
  const events = run({ files: [...list('unit'), ...list('e2e')], concurrency: 1 });
  for await (const { type, data } of events) {
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    const { name, file, details, skip } = data;
    const skipped = skip !== undefined && skip !== false;
    const status = skipped ? 'skip' : type.slice('test:'.length);
    results.push({
      file: path.basename(file ?? name), name, status, ms: details.duration_ms,
      reason: typeof skip === 'string' ? skip : '',
      error: status === 'fail' ? describeError(details.error) : '',
    });
    console.log(`${{ pass: '✔', fail: '✖', skip: '–' }[status]} ${name}`);
  }
  return results;
}

function describeError(error) {
  const cause = error?.cause ?? error;
  return cause?.stack || cause?.message || String(cause);
}

const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
console.log(`Botonera ${version}. Voy a abrir la app un momento.`);
const computer = describeComputer();
const seen = await lookAtApp();
terminal?.close();
console.log('\nListo lo tuyo. Ahora corren las pruebas solas: se abren y se cierran ventanas.\nNo uses la Mac hasta que termine.\n');
const tests = await runTests();

const report = buildReport({ version, date: new Date().toLocaleString('es-AR'), computer, ...seen, tests });
fs.writeFileSync(target, hidePerson(report, { home: os.homedir(), user: os.userInfo().username }));
const failed = tests.filter(({ status }) => status === 'fail').length;
console.log(`\n${tests.length - failed} de ${tests.length} sin fallas. El informe quedó en ${target}`);
// Para el armado en GitHub, que no tiene que publicar nada si algo falla.
process.exitCode = failed || tests.length === 0 ? 1 : 0;
