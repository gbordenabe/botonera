// Windows repite el atajo unas 30 veces por segundo mientras la tecla sigue apretada, después de
// una demora inicial de hasta un segundo, y no avisa cuándo se suelta.
const REPEAT_GAP = 100;
const LONGEST_INITIAL_DELAY = 1100;
const DOUBT = 60;

/**
 * Deja pasar cada pulsación y descarta las repeticiones. Una pulsación cercana a la anterior puede
 * ser la primera repetición: se espera un instante, y si llega otra pegada, era repetición.
 */
export function createRepeatFilter(fire) {
  const keys = new Map();

  return (id) => {
    const key = keys.get(id) ?? { last: -Infinity, doubt: null };
    keys.set(id, key);
    const elapsed = Date.now() - key.last;
    key.last = Date.now();

    if (elapsed < REPEAT_GAP) {
      clearTimeout(key.doubt);
      key.doubt = null;
    } else if (elapsed < LONGEST_INITIAL_DELAY) {
      key.doubt = setTimeout(() => {
        key.doubt = null;
        fire(id);
      }, DOUBT);
    } else {
      fire(id);
    }
  };
}
