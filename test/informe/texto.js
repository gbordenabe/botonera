// Arma el texto del informe. Aparte, para poder probarlo sin un Mac.

const MARKS = { pass: '✔', fail: '✖', skip: '–' };

const cell = (value) => String(value).replaceAll('|', '\\|').replace(/\s*\n\s*/g, ' ');
const table = (head, rows) => [
  `| ${head.join(' | ')} |`,
  `|${'---|'.repeat(head.length)}`,
  ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`),
].join('\n');

const count = (amount, one, many) => `${amount || 'ninguna'} ${amount > 1 ? many : one}`;

function summary(tests) {
  if (tests.length === 0) return '**No corrió ninguna prueba.** Hay que ver por qué antes de sacar conclusiones.';
  const amount = (status) => tests.filter((item) => item.status === status).length;
  const parts = [
    count(amount('pass'), 'pasó', 'pasaron'),
    count(amount('fail'), 'falló', 'fallaron'),
    count(amount('skip'), 'se salteó', 'se saltearon'),
  ];
  return `**Pruebas:** ${parts[0]}, ${parts[1]} y ${parts[2]}.`;
}

/** Bloque de código con más comillas que las que haya adentro. */
function block(text) {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(([run]) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}text\n${text}\n${fence}`;
}

export function buildReport({ version, date, computer, app, devices, person, tests }) {
  const failures = tests.filter((item) => item.status === 'fail');
  const line = ({ file, name, status, ms, reason }) => {
    const detail = status === 'skip' ? reason || 'salteada' : `${(ms / 1000).toFixed(1)} s`;
    return `- ${MARKS[status]} \`${file}\` ${name} (${detail})`;
  };
  return [
    `# Botonera ${version} en Mac`,
    `${summary(tests)}\n\n${date}`,
    `## Esta Mac\n\n${table(['Dato', 'Valor'], computer)}`,
    `## Qué ve la app\n\n${table(['Dato', 'Valor'], app)}`,
    `### Dispositivos de audio\n\n${table(['Tipo', 'Nombre'], devices)}`,
    `## Con alguien presente\n\n${person.length ? table(['Qué', 'Resultado'], person) : 'No había nadie para contestar.'}`,
    ...(failures.length ? ['## Fallas'] : []),
    ...failures.map(({ name, file, error }) => `### ${name}\n\n\`${file}\`\n\n${block(error)}`),
    `## Todas las pruebas\n\n${tests.map(line).join('\n')}`,
  ].join('\n\n').concat('\n');
}

/** Saca del texto la carpeta y el nombre de usuario. */
export function hidePerson(text, { home, user }) {
  const clean = text.replaceAll(home, '~');
  if (user.length < 3) return clean;
  return clean.replace(new RegExp(user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '(usuario)');
}
