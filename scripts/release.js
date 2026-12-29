/**
 * Publica en GitHub la versión de package.json, con su etiqueta y los instaladores para descargar.
 * Qué cambió sale de CAMBIOS.md. El de Windows se arma y se prueba acá, y el de Mac, a la vez, en los
 * Mac de GitHub (.github/workflows/mac.yml). Si algo falla en cualquiera de los dos, main queda como
 * estaba y no se publica nada: la etiqueta la crea GitHub recién al final.
 */
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const REPO = 'https://github.com/gbordenabe/botonera';
// Siempre los mismos nombres, para que los links de descarga del README no cambien con cada versión.
const WINDOWS = 'Botonera-Instalador.exe';
// Los lee la app instalada: cuál es la última versión, y qué partes cambiaron para bajar solo esas.
const WINDOWS_UPDATE = ['latest.yml', `${WINDOWS}.blockmap`];
const MAC = 'Botonera-Mac.dmg';
// Lo baja scripts/probar-en-mac.sh.
const MAC_TESTS = 'Botonera-Pruebas-Mac.tar.gz';
// Con chip Apple y con Intel. Si GitHub no tiene libres de uno, alcanza con el otro: el .dmg es el mismo.
const MACHINES = ['macos-26', 'macos-26-intel'];

const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const tag = `v${version}`;
const cache = path.resolve('.cache');

const read = (command, ...args) => execFileSync(command, args, { encoding: 'utf8' }).trim();
const npm = (script, env) => execSync(`npm run ${script}`, { stdio: 'inherit', env: { ...process.env, ...env } });

function requireThat(ok, problem) {
  if (ok) return;
  console.error(`No publiqué nada. ${problem}`);
  process.exit(1);
}

function succeeds(command, ...args) {
  try {
    execFileSync(command, args, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** Si se corta internet, insiste unos minutos antes de abandonar. */
async function insist(action) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return action();
    } catch (error) {
      if (attempt === 10) throw error;
      await wait(30_000);
    }
  }
}

function startMac(machine) {
  const [url, id] = /https:\S+\/runs\/(\d+)/.exec(read('gh', 'workflow', 'run', 'mac.yml', '--ref', branch, '-f', `mac=${machine}`)) ?? [];
  requireThat(id, 'GitHub no dijo qué corrida arma la versión de Mac.');
  console.log(`${machine}: se arma en ${url}`);
  return { machine, url, id, done: false };
}

/** Devuelve si esa máquina la armó y la probó bien. Si GitHub no tenía ninguna libre, null. */
async function finishMac(run) {
  console.log(`Esperando a ${run.machine}…`);
  let result;
  while (result?.status !== 'completed') {
    if (!succeeds('gh', 'run', 'watch', run.id, '--interval', '30')) await wait(10_000);
    result = await insist(() => JSON.parse(read('gh', 'run', 'view', run.id, '--json', 'status,conclusion,headSha,jobs')));
  }
  run.done = true;
  if (result.conclusion !== 'success' && result.jobs.every((job) => job.steps.length === 0)) return null;
  requireThat(result.conclusion === 'success', `Falló en ${run.machine}. El informe está en ${run.url}`);
  requireThat(result.headSha === commit, `${run.machine} armó otro commit.`);
  return true;
}

async function download(run, folder) {
  await insist(() => {
    fs.rmSync(folder, { recursive: true, force: true });
    read('gh', 'run', 'download', run.id, '--name', 'mac', '--dir', folder);
  });
}

/** GitHub guarda una copia de cada armado: ya no hace falta. */
function deleteCopies(run) {
  const copies = read('gh', 'api', `repos/{owner}/{repo}/actions/runs/${run.id}/artifacts`, '--jq', '.artifacts[].id');
  for (const id of copies.split('\n').filter(Boolean)) {
    read('gh', 'api', '--method', 'DELETE', `repos/{owner}/{repo}/actions/artifacts/${id}`);
  }
}

const changes = fs.readFileSync('CAMBIOS.md', 'utf8')
  .split(/^## /m)
  .find((section) => section.split('\n')[0].trim() === version)
  ?.split('\n').slice(1).join('\n').trim();

requireThat(changes, `Falta contar en CAMBIOS.md qué trae la ${version}.`);
requireThat(read('git', 'branch', '--show-current') === 'main', 'Hay que estar en la rama main.');
requireThat(!read('git', 'status', '--porcelain'), 'Hay cambios sin commit.');
requireThat(succeeds('gh', 'auth', 'status'), 'Falta iniciar sesión: gh auth login.');
requireThat(!read('git', 'ls-remote', 'origin', `refs/tags/${tag}`), `La ${version} ya está publicada: subí la versión en package.json.`);
read('git', 'fetch', '--quiet', 'origin', 'main');
requireThat(succeeds('git', 'merge-base', '--is-ancestor', 'origin/main', 'HEAD'), 'En GitHub hay commits que acá no están: hacé git pull.');

const commit = read('git', 'rev-parse', 'HEAD');
// Existe solo mientras se arma. Así el README no ofrece en main una versión que todavía no está.
const branch = `armado-${commit.slice(0, 7)}`;

// Las herramientas de empaquetado se guardan en el proyecto, y son CommonJS.
fs.mkdirSync(cache, { recursive: true });
fs.writeFileSync(path.join(cache, 'package.json'), '{"type":"commonjs"}\n');

npm('test');

const macRuns = [];
read('git', 'push', '--quiet', 'origin', `${commit}:refs/heads/${branch}`);
process.on('exit', () => {
  for (const run of macRuns.filter(({ done }) => !done)) succeeds('gh', 'run', 'cancel', run.id);
  succeeds('git', 'push', '--quiet', 'origin', '--delete', branch);
});
for (const machine of MACHINES) macRuns.push(startMac(machine));

npm('dist', {
  electron_config_cache: path.join(cache, 'electron'),
  ELECTRON_BUILDER_CACHE: path.join(cache, 'electron-builder'),
  npm_config_cache: path.join(cache, 'npm'),
});
npm('test:app', { BOTONERA_EXE: path.resolve('dist/win-unpacked/Botonera.exe') });
// Si saliera una versión que no se sabe actualizar, habría que pedirle a cada uno que la reinstale.
npm('test:update');

const ready = [];
for (const run of macRuns) {
  if (await finishMac(run)) ready.push(run);
  else console.log(`GitHub no tenía ninguna ${run.machine} libre.`);
}
requireThat(ready.length, 'GitHub no tenía ningún Mac libre. Probá de nuevo en un rato.');

const release = path.join(cache, 'release');
await download(ready[0], release);
for (const name of [WINDOWS, ...WINDOWS_UPDATE]) fs.copyFileSync(path.join('dist', name), path.join(release, name));
const latest = fs.readFileSync(path.join(release, 'latest.yml'), 'utf8');
requireThat(latest.includes(`version: ${version}\n`) && latest.includes(`url: ${WINDOWS}\n`), 'latest.yml no es de esta versión.');

const notes = `${changes}

---

- **Windows**: descargá **${WINDOWS}** y abrilo. Windows avisa que el instalador no es conocido: **Más información → Ejecutar de todas formas**.
- **Mac**: descargá **${MAC}** y seguí la [guía para instalarla](${REPO}#en-mac), porque la primera vez macOS no la deja abrir. Necesita macOS 13 o superior.

Si ya tenías Botonera, se instala encima y conserva tus sonidos. Si es la primera vez, seguí la [guía para configurar el cable y Discord](${REPO}#readme).
`;

read('git', 'push', '--quiet', 'origin', `${commit}:refs/heads/main`);
execFileSync(
  'gh',
  [
    'release', 'create', tag, ...[WINDOWS, ...WINDOWS_UPDATE, MAC, MAC_TESTS].map((name) => path.join(release, name)),
    '--target', commit, '--title', `Botonera ${version}`, '--notes-file', '-',
  ],
  { input: notes, stdio: ['pipe', 'inherit', 'inherit'] },
);
console.log(`Publicada la ${version}: ${REPO}/releases/latest`);
console.log(`Probada en Windows y en ${ready.map(({ machine }) => machine).join(' y ')}.`);

fs.rmSync(release, { recursive: true });
ready.forEach(deleteCopies);
read('git', 'fetch', '--quiet', '--tags', 'origin');
