/**
 * Prueba Botonera en esta computadora y escribe un informe en Markdown.
 * Uso: node test/informe/index.js <informe.md>, con BOTONERA_EXE apuntando a la app instalada.
 *
 * El informe se guarda a medida que avanza: si algo se cuelga o se cierra la Terminal, queda lo
 * que había hasta ahí.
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
const WITH_VOICE = 'cable-mac.test.js';
const KEY_SECONDS = 30;
// El archivo más largo tarda 2 minutos y medio en una máquina lenta.
const FILE_MINUTES = 6;

const exe = process.env.BOTONERA_EXE;
const [target] = process.argv.slice(2);
if (!exe || !target) throw new Error('Falta BOTONERA_EXE o dónde guardar el informe');

const terminal = process.stdin.isTTY ? readline.createInterface({ input: process.stdin, output: process.stdout }) : null;

const report = {
  version: JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version,
  date: new Date().toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' }),
  computer: [],
  app: [],
  devices: [],
  person: terminal && [],
  tests: [],
  finished: false,
};

function save() {
  fs.writeFileSync(target, hidePerson(buildReport(report), { home: os.homedir(), user: os.userInfo().username }));
}

/** Nada puede quedar esperando para siempre: Playwright no le pone límite a todo. */
async function within(seconds, what, promise) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what}: pasaron ${seconds} segundos y no terminó`)), seconds * 1000);
  });
  try {
    return await Promise.race([promise, limit]);
  } finally {
    clearTimeout(timer);
  }
}

function describeError(error) {
  const cause = error?.cause ?? error;
  return cause?.stack || cause?.message || String(cause);
}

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

/** Lo que muestra la app con el cable en automático, como la vería cualquiera. */
async function readScreen(page) {
  // Comprobar el cable lleva un par de segundos.
  await page.waitForSelector('#sign.lit', { timeout: 10000 }).catch(() => {});
  const seen = await page.evaluate(async () => {
    const chosen = (id) => document.querySelector(id).selectedOptions[0]?.textContent ?? '(nada)';
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind.startsWith('audio'));
    return {
      app: [
        ['Encendido', document.querySelector('#sign.lit') ? 'sí' : 'no'],
        ['Estado', document.querySelector('#status').textContent],
        ['Avisos', [...document.querySelectorAll('.notice p')].map((node) => node.textContent).join(' / ') || 'ninguno'],
        ['Micrófono', chosen('#mic-select')],
        ['Monitor', chosen('#monitor-select')],
        ['Cable', chosen('#cable-select')],
      ],
      devices: devices.map(({ kind, label }) => [kind === 'audioinput' ? 'Entrada' : 'Salida', label || '(sin nombre)']),
    };
  });
  report.app.push(...seen.app);
  report.devices.push(...seen.devices);
}

async function readSystem(app) {
  const system = await app.evaluate(({ globalShortcut, systemPreferences }) => ({
    version: process.versions.electron,
    permission: systemPreferences.getMediaAccessStatus?.('microphone') ?? 'no se sabe',
    // Algunas versiones de macOS rechazan los que llevan solo Option.
    shortcuts: ['Cmd+Shift+0', 'Cmd+1', 'Alt+1', 'Ctrl+1', 'Ctrl+Alt+1', 'F6', 'num4'].map((keys) => {
      // El de detener ya lo registró la app.
      if (globalShortcut.isRegistered(keys)) return `${keys}: sí`;
      const free = globalShortcut.register(keys, () => {});
      if (free) globalShortcut.unregister(keys);
      return `${keys}: ${free ? 'sí' : 'no'}`;
    }).join(', '),
  }));
  report.app.push(
    ['Permiso del micrófono', system.permission],
    ['Atajos que deja registrar', system.shortcuts],
    ['Electron', system.version],
  );
}

async function answer(what, text = what) {
  report.person.push([what, (await terminal.question(`\n${text} `)).trim() || '(sin respuesta)']);
  save();
}

/** Lo que necesita la app abierta y a alguien adelante: su teclado, sus oídos y su voz. */
async function tryWithPerson(page, sound) {
  await page.evaluate((id) => window.botonera.setShortcut(id, 'Ctrl+Alt+1'), sound)
    .catch((error) => report.person.push(['Guardar Control + Option + 1', error.message]));
  // La ventana de Botonera queda adelante y tapa las preguntas.
  if (process.env.__CFBundleIdentifier) ask('open', '-b', process.env.__CFBundleIdentifier);
  console.log(`\nApretá Control + Option + 1 (el 1 de arriba de las letras). Tenés ${KEY_SECONDS} segundos.`);
  const since = Date.now();
  const arrived = await within(KEY_SECONDS + 15, 'Esperar la tecla', page.evaluate((limit) => new Promise((resolve) => {
    window.botonera.onShortcut(() => resolve(true));
    setTimeout(resolve, limit, false);
  }), KEY_SECONDS * 1000));
  report.person.push(['Apretar Control + Option + 1', arrived ? `Llegó a los ${((Date.now() - since) / 1000).toFixed(1)} s` : 'No llegó']);
  await answer('¿Escuchaste una bocina?', arrived
    ? '¿Escuchaste una bocina, bajita, en tus auriculares o parlantes? (sí/no)'
    : 'No me llegó la tecla. ¿Pasó algo en la pantalla cuando la apretaste?');

  console.log('\nHablá normal durante 5 segundos…');
  const loudest = await within(20, 'Leer el medidor', page.evaluate(async () => {
    const meter = document.querySelector('#mic-meter');
    let level = 0;
    for (let i = 0; i < 50; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      level = Math.max(level, Number(meter.style.getPropertyValue('--level')));
    }
    return level;
  }));
  report.person.push(['Medidor del micrófono mientras hablaba', `${Math.round(loudest * 100)} %`]);
}

async function lookAtApp() {
  const cleanups = [];
  const t = {
    after: (cleanup) => cleanups.push(cleanup),
    diagnostic: (text) => report.app.push(['Problema', text]),
  };
  let opened;
  try {
    // Fuera de Mac el cable queda apagado: correr esto en desarrollo no tiene que meterse en una llamada.
    const profile = newProfile(t, { monitorVolume: 0.3, ...(process.platform === 'darwin' && { cable: null }) });
    opened = await launch(t, profile, { patience: 180_000 });
    const { app, page, problems } = opened;
    await addFiles(page, [fixture('bocina.wav')]);
    await within(40, 'Mirar la app', readScreen(page));
    await within(20, 'Mirar el sistema', readSystem(app));
    report.app.push(['Errores en la consola', problems.join(' / ') || 'ninguno']);
    save();
    if (terminal) await tryWithPerson(page, savedState(profile).boards[0].sounds[0].id);
  } catch (error) {
    report.app.push(['Se cortó mientras miraba la app', describeError(error)]);
  }
  for (const cleanup of cleanups) {
    await within(20, 'Cerrar la app', cleanup()).catch((error) => {
      report.app.push(['Problema', error.message]);
      opened?.app.process().kill('SIGKILL');
    });
  }
  save();
}

/** De a uno: varias apps a la vez compiten por el audio. */
async function runFiles(files) {
  // Sin --test-force-exit, una prueba colgada se da por vencida pero su proceso frena a las que siguen.
  const events = run({ files, concurrency: 1, timeout: FILE_MINUTES * 60_000, execArgv: ['--test-force-exit'] });
  for await (const { type, data } of events) {
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    const { name, file, details, skip } = data;
    const skipped = skip !== undefined && skip !== false;
    const status = skipped ? 'skip' : type.slice('test:'.length);
    report.tests.push({
      file: path.basename(file ?? name), name, status, ms: details.duration_ms,
      reason: typeof skip === 'string' ? skip : '',
      error: status === 'fail' ? describeError(details.error) : '',
    });
    save();
    console.log(`${{ pass: '✔', fail: '✖', skip: '–' }[status]} ${name}`);
  }
}

const list = (folder) => fs.readdirSync(path.join(TESTS, folder))
  .filter((name) => name.endsWith('.test.js') && ![...ONLY_WINDOWS, WITH_VOICE].includes(name))
  .map((name) => path.join(TESTS, folder, name));

terminal?.on('SIGINT', () => {
  save();
  process.exit(130);
});
console.log(`Botonera ${report.version}. Voy a abrir la app un momento.`);
report.computer = describeComputer();
save();
await lookAtApp();
if (terminal) {
  await answer('La primera vez que abriste Botonera, ¿macOS la frenó? ¿Cómo la abriste?');
  await answer('¿Te pidió permiso para usar el micrófono? (sí/no)');
  await answer('Si ya la probaste en Discord, ¿escucharon tu voz y los sonidos?');
  await answer('¿Notaste algo más? (Enter si no)');
  terminal.close();
  console.log('\nAhora leé algo en voz alta, sin parar, hasta que te avise. Se va a abrir y cerrar Botonera.\n');
}
await runFiles([path.join(TESTS, 'e2e', WITH_VOICE)]);
console.log(`${terminal ? '\nListo, ya podés dejar de hablar.' : ''}
El resto corre solo, entre 5 y 10 minutos: se abren y se cierran ventanas.
No uses la computadora hasta que termine.\n`);
await runFiles([...list('unit'), ...list('e2e')]);

report.finished = true;
save();
const failed = report.tests.filter(({ status }) => status === 'fail').length;
console.log(`\n${report.tests.length - failed} de ${report.tests.length} sin fallas.`);
// Para el armado en GitHub, que no tiene que publicar nada si algo falla.
process.exitCode = failed || report.app.some(([what]) => /^(Problema|Se cortó)/.test(what)) ? 1 : 0;
