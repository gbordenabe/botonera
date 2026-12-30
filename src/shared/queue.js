/**
 * Sonidos que esperan su turno: arranca el siguiente cuando no queda nada sonando.
 * `play(id)` resuelve cuando el sonido arrancó, o cuando se supo que no se puede.
 *
 * Un sonido puede esperar varias veces: cada vez es un turno distinto, { turn, id }.
 */
export function createQueue({ isBusy, play }) {
  let waiting = [];
  let starting = false;
  let lastTurn = 0;

  /** Hay que llamarla cada vez que termina un sonido. */
  async function advance() {
    if (starting || isBusy() || waiting.length === 0) return;
    starting = true;
    try {
      await play(waiting.shift().id);
    } finally {
      starting = false;
    }
    // Si no se pudo reproducir, sigue con el próximo.
    advance();
  }

  return {
    advance,
    add(id) {
      lastTurn += 1;
      waiting.push({ turn: lastTurn, id });
      advance();
    },
    /** Saca todos los turnos de esos sonidos. */
    remove(ids) {
      waiting = waiting.filter(({ id }) => !ids.includes(id));
    },
    drop(turn) {
      waiting = waiting.filter((item) => item.turn !== turn);
    },
    /** Lo pone adelante de otro turno, o al final con null. Si ese otro ya arrancó, queda primero. */
    move(turn, before) {
      const moved = waiting.find((item) => item.turn === turn);
      if (!moved || turn === before) return;
      const others = waiting.filter((item) => item !== moved);
      const index = before === null ? others.length : Math.max(others.findIndex((item) => item.turn === before), 0);
      waiting = others.toSpliced(index, 0, moved);
    },
    /** El sonido `id` pasó a llamarse `newId`. */
    replace(id, newId) {
      waiting = waiting.map((item) => (item.id === id ? { ...item, id: newId } : item));
    },
    clear() {
      waiting = [];
    },
    waiting: () => [...waiting],
  };
}
