/**
 * Publica en GitHub la versión de package.json, con su etiqueta y el instalador para descargar.
 * Qué cambió sale de CAMBIOS.md. Si algo falla antes del final, no queda nada publicado:
 * la etiqueta la crea GitHub recién al publicar.
 */
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const REPO = 'https://github.com/gbordenabe/botonera';
// Siempre el mismo nombre, para que el link de descarga del README no cambie con cada versión.
const ASSET = 'Botonera-Instalador.exe';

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

// Las herramientas de empaquetado se guardan en el proyecto, y son CommonJS.
fs.mkdirSync(cache, { recursive: true });
fs.writeFileSync(path.join(cache, 'package.json'), '{"type":"commonjs"}\n');

npm('test');
npm('dist', {
  electron_config_cache: path.join(cache, 'electron'),
  ELECTRON_BUILDER_CACHE: path.join(cache, 'electron-builder'),
  npm_config_cache: path.join(cache, 'npm'),
});
npm('test:app', { BOTONERA_EXE: path.resolve('dist/win-unpacked/Botonera.exe') });

const installer = path.join(cache, ASSET);
fs.copyFileSync(`dist/Botonera-Instalador-${version}.exe`, installer);

const notes = `${changes}

---

Descargá **${ASSET}** y abrilo. Si ya tenías Botonera, se instala encima y conserva tus sonidos. Windows avisa que el instalador no es conocido: **Más información → Ejecutar de todas formas**.

Si es la primera vez, seguí la [guía para configurar el cable y Discord](${REPO}#readme).
`;

read('git', 'push', '--quiet', 'origin', `${commit}:refs/heads/main`);
execFileSync(
  'gh',
  ['release', 'create', tag, installer, '--target', commit, '--title', `Botonera ${version}`, '--notes-file', '-'],
  { input: notes, stdio: ['pipe', 'inherit', 'inherit'] },
);
fs.rmSync(installer);
read('git', 'fetch', '--quiet', '--tags', 'origin');
console.log(`Publicada la ${version}: ${REPO}/releases/latest/download/${ASSET}`);
