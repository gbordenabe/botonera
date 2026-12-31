// Los sonidos de práctica de «Cómo se usa»: se portan como los de verdad, pero no suenan.
import { createQueue } from './queue.js';

/**
 * `now()` da la hora en segundos, y cada sonido dura `seconds`. Las acciones devuelven un texto que cuenta
 * qué pasó. `tick()` hay que llamarla seguido: termina los que ya duraron lo suyo.
 */
export function createPractice({ now, seconds }) {
  // Cuándo empezó cada uno de los que suenan.
  const started = new Map();
  const start = (id) => {
    started.delete(id);
    started.set(id, now());
  };
  const queue = createQueue({ isBusy: () => started.size > 0, play: async (id) => start(id) });

  /** Sigue con la cola, y devuelve el que arrancó. */
  function advance() {
    const next = started.size === 0 ? queue.waiting()[0]?.id : undefined;
    queue.advance();
    return next;
  }

  return {
    click(id) {
      const again = started.has(id);
      const others = started.size - again;
      start(id);
      if (again) return `Otro clic: «${id}» volvió a empezar.`;
      if (others) return `Clic: «${id}» suena encima. Con el clic derecho esperaría su turno.`;
      return `Clic: «${id}» suena. Probá el clic derecho en otro.`;
    },

    rightClick(id) {
      if (started.delete(id)) {
        const next = advance();
        return `Clic derecho en uno que suena: «${id}» paró${next ? `, y sigue «${next}», que esperaba` : ''}.`;
      }
      const wasQuiet = started.size === 0;
      queue.add(id);
      return wasQuiet
        ? `Clic derecho: como no sonaba nada, arrancó «${id}».`
        : `Clic derecho: «${id}» quedó en la cola. El número es su turno.`;
    },

    stop() {
      started.clear();
      queue.clear();
      return 'Detener: se cortó todo, también lo que esperaba.';
    },

    /** Devuelve qué pasó, o '' si no cambió nada. */
    tick() {
      const ended = [...started].filter(([, since]) => now() - since >= seconds).map(([id]) => id);
      if (!ended.length) return '';
      for (const id of ended) started.delete(id);
      const next = advance();
      return `Terminó «${ended.at(-1)}»${next ? `, y arrancó «${next}», que esperaba` : ''}.`;
    },

    /** Los que suenan, con cuánto llevan: de 0 a 1. */
    playing: () => new Map([...started].map(([id, since]) => [id, { progress: (now() - since) / seconds }])),
    waiting: queue.waiting,
    busy: () => started.size > 0 || queue.waiting().length > 0,
  };
}
