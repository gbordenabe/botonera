/**
 * Sonidos que esperan su turno: arranca el siguiente cuando no queda nada sonando.
 * `play(id)` resuelve cuando el sonido arrancó, o cuando se supo que no se puede.
 */
export function createQueue({ isBusy, play }) {
  let waiting = [];
  let starting = false;

  /** Hay que llamarla cada vez que termina un sonido. */
  async function advance() {
    if (starting || isBusy() || waiting.length === 0) return;
    starting = true;
    try {
      await play(waiting.shift());
    } finally {
      starting = false;
    }
    // Si no se pudo reproducir, sigue con el próximo.
    advance();
  }

  return {
    advance,
    add(id) {
      waiting.push(id);
      advance();
    },
    remove(ids) {
      waiting = waiting.filter((id) => !ids.includes(id));
    },
    clear() {
      waiting = [];
    },
    waiting: () => [...waiting],
  };
}
