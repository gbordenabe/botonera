// Traduce teclas del navegador a atajos globales de Electron y valida su forma.

const NUMPAD = {
  NumpadDecimal: 'numdec',
  NumpadAdd: 'numadd',
  NumpadSubtract: 'numsub',
  NumpadMultiply: 'nummult',
  NumpadDivide: 'numdiv',
};
const NAVIGATION = {
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Insert: 'Insert',
};
const LABELS = {
  numdec: 'Num .',
  numadd: 'Num +',
  numsub: 'Num -',
  nummult: 'Num *',
  numdiv: 'Num /',
  Up: 'Flecha arriba',
  Down: 'Flecha abajo',
  Left: 'Flecha izquierda',
  Right: 'Flecha derecha',
  Home: 'Inicio',
  End: 'Fin',
  PageUp: 'Re Pág',
  PageDown: 'Av Pág',
  Insert: 'Insert',
};
const COMMON_USE = {
  A: 'seleccionar todo',
  C: 'copiar',
  S: 'guardar',
  V: 'pegar',
  X: 'cortar',
  Z: 'deshacer',
};
const MODIFIER_CODES = /^(Control|Alt|Shift|Meta)(Left|Right)$/;
const MODIFIERS = ['Ctrl', 'Alt', 'Shift'];

function keyFromCode(code) {
  let match = /^Key([A-Z])$/.exec(code) ?? /^Digit([0-9])$/.exec(code);
  if (match) return match[1];
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  match = /^Numpad([0-9])$/.exec(code);
  if (match) return `num${match[1]}`;
  return NUMPAD[code] ?? NAVIGATION[code] ?? null;
}

const isFunctionKey = (key) => /^F([1-9]|1[0-9]|2[0-4])$/.test(key);
const isNumpad = (key) => /^num([0-9]|dec|add|sub|mult|div)$/.test(key);
const isPlainKey = (key) => /^[A-Z0-9]$/.test(key) || Object.values(NAVIGATION).includes(key);

/** Devuelve por qué no se puede usar la combinación, o null si sirve. */
function problemWith(mods, key) {
  if (key === 'F12') return 'Windows reserva F12. Probá con otra tecla.';
  if (key === 'F4' && mods.includes('Alt')) return 'Alt + F4 cierra ventanas. Probá con otra combinación.';
  if (isNumpad(key) && mods.includes('Shift')) {
    return 'Shift cambia lo que hace el teclado numérico. Usalo solo, o con Ctrl o Alt.';
  }
  if (isPlainKey(key) && !mods.includes('Ctrl') && !mods.includes('Alt')) {
    return 'Sumale Ctrl o Alt. Solo las teclas F y el teclado numérico pueden ir sin modificador.';
  }
  return null;
}

function warningFor(mods, key) {
  if (!/^[A-Z0-9]$/.test(key)) return undefined;
  if (mods.includes('Ctrl') && mods.includes('Alt')) {
    return 'Ctrl + Alt equivale a AltGr: puede que no puedas escribir el símbolo de esa tecla (por ejemplo, @).';
  }
  if (mods.length === 1 && mods[0] === 'Ctrl' && COMMON_USE[key]) {
    return `Ctrl + ${key} dejaría de servir para ${COMMON_USE[key]} en los demás programas.`;
  }
  return undefined;
}

export function fromKeyEvent({ code, ctrlKey, altKey, shiftKey, metaKey }) {
  if (MODIFIER_CODES.test(code)) return { status: 'incomplete' };
  if (metaKey) return { status: 'invalid', reason: 'La tecla Windows no se puede usar en atajos.' };
  const key = keyFromCode(code);
  if (!key) return { status: 'invalid', reason: 'Esa tecla no se puede usar en atajos.' };
  const pressed = { Ctrl: ctrlKey, Alt: altKey, Shift: shiftKey };
  const mods = MODIFIERS.filter((name) => pressed[name]);
  const reason = problemWith(mods, key);
  if (reason) return { status: 'invalid', reason };
  return { status: 'ok', accelerator: [...mods, key].join('+'), warning: warningFor(mods, key) };
}

export function isValidAccelerator(value) {
  if (typeof value !== 'string') return false;
  const parts = value.split('+');
  const key = parts.pop();
  if (!isFunctionKey(key) && !isNumpad(key) && !isPlainKey(key)) return false;
  // Una sola forma posible por atajo: así comparar textos alcanza para detectar repetidos.
  const canonical = MODIFIERS.filter((name) => parts.includes(name));
  if (canonical.join('+') !== parts.join('+')) return false;
  return problemWith(parts, key) === null;
}

export function acceleratorLabel(accelerator) {
  return accelerator
    .split('+')
    .map((part) => LABELS[part] ?? part.replace(/^num([0-9])$/, 'Num $1'))
    .join(' + ');
}
