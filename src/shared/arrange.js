// Cuentas para acomodar sonidos arrastrándolos.

/**
 * En qué lugar se suelta. `boxes` son los sonidos que se ven, en orden, con su posición. `index` es
 * antes de cuál, o cuántos hay si es al final. La marca va al lado de `beside`, antes o después.
 */
export function dropSpot(boxes, x, y) {
  const center = ({ left, right }) => (left + right) / 2;
  const next = boxes.findIndex((box) => y <= box.bottom && (y < box.top || x <= center(box)));
  const index = next === -1 ? boxes.length : next;
  const box = boxes[index];
  // Al final de una fila, el que sigue está en la de abajo: la marca queda donde está el puntero.
  if (box && (index === 0 || y >= box.top || x <= center(box))) return { index, beside: index, side: 'before' };
  return { index, beside: index - 1, side: 'after' };
}

/** Adelante de qué sonido queda lo que se suelta en `index`, o null si es al final. */
export const soundAfterDrop = (shown, moving, index) => (
  shown.slice(index).find(({ id }) => !moving.includes(id))?.id ?? null
);
