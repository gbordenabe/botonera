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
const MAC_LABELS = { Ctrl: 'Control', Alt: 'Option' };
const COMMON_USE = {
  A: 'seleccionar todo',
  C: 'copiar',
  S: 'guardar',
  V: 'pegar',
  X: 'cortar',
  Z: 'deshacer',
};
const MAC_COMMON_USE = {
  ...COMMON_USE,
  H: 'ocultar la ventana',
  M: 'minimizar',
  N: 'abrir una ventana',
  Q: 'cerrar el programa',
  T: 'abrir una pestaña',
  W: 'cerrar la ventana',
};
const MODIFIER_CODES = /^(Control|Alt|Shift|Meta)(Left|Right)$/;
const MODIFIERS = ['Cmd', 'Ctrl', 'Alt', 'Shift'];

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
const isOnlyOption = (parts) => parts.includes('Alt') && !parts.includes('Ctrl') && !parts.includes('Cmd');

/** Los modificadores que se pueden pedir, con el nombre que tienen en el teclado. */
export const modifierNames = (mac) => (mac ? 'Cmd, Control u Option' : 'Ctrl o Alt');

/** Devuelve por qué no se puede usar la combinación, o null si sirve. Lo único que cambia en Mac es que hay Cmd. */
function problemWith(mods, key, mac) {
  if (!mac && mods.includes('Cmd')) return 'La tecla Windows no se puede usar en atajos.';
  const closesWindows = key === 'F4' && mods.includes('Alt');
  if (mac && (key === 'F12' || closesWindows)) return 'Esa combinación no se puede usar. Probá con otra.';
  if (key === 'F12') return 'Windows reserva F12. Probá con otra tecla.';
  if (closesWindows) return 'Alt + F4 cierra ventanas. Probá con otra combinación.';
  if (isNumpad(key) && mods.includes('Shift')) {
    return `Shift cambia lo que hace el teclado numérico. Usalo solo, o con ${modifierNames(mac)}.`;
  }
  if (isPlainKey(key) && mods.every((name) => name === 'Shift')) {
    return `Sumale ${modifierNames(mac)}. Solo las teclas F y el teclado numérico pueden ir sin modificador.`;
  }
  return null;
}

function warningFor(mods, key, mac) {
  if (mac && isFunctionKey(key)) return 'Si tu teclado usa las teclas F para brillo y volumen, apretala junto con fn.';
  if (!/^[A-Z0-9]$/.test(key)) return undefined;
  if (mac && isOnlyOption(mods)) {
    return 'Option escribe símbolos: puede que no puedas escribir el de esa tecla (por ejemplo, @).';
  }
  if (!mac && mods.includes('Ctrl') && mods.includes('Alt')) {
    return 'Ctrl + Alt equivale a AltGr: puede que no puedas escribir el símbolo de esa tecla (por ejemplo, @).';
  }
  // Copiar, pegar y demás van con Cmd en Mac y con Ctrl en Windows.
  const [main, use] = mac ? ['Cmd', MAC_COMMON_USE[key]] : ['Ctrl', COMMON_USE[key]];
  if (use && mods.join() === main) return `${main} + ${key} dejaría de servir para ${use} en los demás programas.`;
  return undefined;
}

export function fromKeyEvent({ code, ctrlKey, altKey, shiftKey, metaKey }, mac = false) {
  if (MODIFIER_CODES.test(code)) return { status: 'incomplete' };
  const key = keyFromCode(code);
  if (!key) return { status: 'invalid', reason: 'Esa tecla no se puede usar en atajos.' };
  const pressed = { Cmd: metaKey, Ctrl: ctrlKey, Alt: altKey, Shift: shiftKey };
  const mods = MODIFIERS.filter((name) => pressed[name]);
  const reason = problemWith(mods, key, mac);
  if (reason) return { status: 'invalid', reason };
  return { status: 'ok', accelerator: [...mods, key].join('+'), warning: warningFor(mods, key, mac) };
}

/** Por qué el sistema no dejó registrar un atajo válido. */
export function takenReason(accelerator, mac = false) {
  if (!mac) return 'Ese atajo lo tiene ocupado otro programa o Windows.';
  // Desde macOS 15, algunas versiones rechazan los atajos que solo llevan Option.
  return isOnlyOption(accelerator.split('+'))
    ? 'macOS no deja usar ese atajo. Sumale Cmd o Control.' : 'Ese atajo lo tiene ocupado otro programa o macOS.';
}

export function isValidAccelerator(value, mac = false) {
  if (typeof value !== 'string') return false;
  const parts = value.split('+');
  const key = parts.pop();
  if (!isFunctionKey(key) && !isNumpad(key) && !isPlainKey(key)) return false;
  // Una sola forma posible por atajo: así comparar textos alcanza para detectar repetidos.
  const canonical = MODIFIERS.filter((name) => parts.includes(name));
  if (canonical.join('+') !== parts.join('+')) return false;
  return problemWith(parts, key, mac) === null;
}

export function acceleratorLabel(accelerator, mac = false) {
  return accelerator
    .split('+')
    .map((part) => (mac && MAC_LABELS[part]) || (LABELS[part] ?? part.replace(/^num([0-9])$/, 'Num $1')))
    .join(' + ');
}
