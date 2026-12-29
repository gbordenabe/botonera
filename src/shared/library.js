// Qué sonidos corresponden a cada pestaña. Las usan el proceso principal y la ventana.

export const VIEWS = ['board', 'favorites', 'archive'];

const allSounds = ({ boards }) => boards.flatMap((board) => board.sounds);

/** Los que se pueden usar: ni sus atajos ni sus nombres cuentan si están archivados. */
export const liveSounds = (state) => allSounds(state).filter((sound) => !sound.archived);
export const archivedSounds = (state) => allSounds(state).filter((sound) => sound.archived);
export const favoriteSounds = (state) => liveSounds(state).filter((sound) => sound.favorite);

export const activeBoard = ({ boards, activeBoardId }) => boards.find((board) => board.id === activeBoardId);
export const findSound = (state, id) => allSounds(state).find((sound) => sound.id === id);

/** Cuánto se pierde al borrar un tablero que tiene algo. */
export function describeSounds({ sounds }) {
  const archived = sounds.filter((sound) => sound.archived).length;
  if (sounds.length === 1) return archived ? 'su sonido, que está archivado' : 'su sonido';
  const total = `sus ${sounds.length} sonidos`;
  if (!archived) return total;
  if (archived === sounds.length) return `${total}, todos archivados`;
  return `${total}, ${archived} de ellos ${archived === 1 ? 'archivado' : 'archivados'}`;
}

/** Los sonidos de la pestaña abierta. */
export function soundsInView(state) {
  if (state.view === 'favorites') return favoriteSounds(state);
  if (state.view === 'archive') return archivedSounds(state);
  return activeBoard(state).sounds.filter((sound) => !sound.archived);
}
