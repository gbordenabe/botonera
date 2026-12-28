import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { COLORS } from '../shared/limits.js';
import { defaultSettings, normalizeState } from './validate.js';

const LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES']);

/** Un antivirus o un backup pueden tomar el archivo un instante: se reintenta antes de fallar. */
function withRetry(action) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return action();
    } catch (error) {
      if (attempt === 5 || !LOCKED.has(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40);
    }
  }
}

function newState() {
  const board = { id: randomUUID(), name: 'Mi tablero', sounds: [] };
  return { version: 1, activeBoardId: board.id, boards: [board], settings: defaultSettings() };
}

function writeState(file, state) {
  const temporary = `${file}.tmp`;
  withRetry(() => fs.writeFileSync(temporary, JSON.stringify(state, null, 2), { flush: true }));
  withRetry(() => fs.renameSync(temporary, file));
}

/** Lanza si el archivo existe pero no se puede leer: tomarlo por dañado haría perder los datos. */
function readState(file) {
  let text;
  try {
    text = withRetry(() => fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return { state: null, exists: false };
    throw error;
  }
  try {
    return { state: normalizeState(JSON.parse(text)), exists: true };
  } catch {
    return { state: null, exists: true };
  }
}

/** Abre los datos guardados en `dir`. Es el único lugar que lee o escribe archivos del usuario. */
export function openStore(dir) {
  const file = path.join(dir, 'botonera.json');
  const backup = `${file}.bak`;
  const audioDir = path.join(dir, 'audio');
  fs.mkdirSync(audioDir, { recursive: true });

  const main = readState(file);
  const spare = main.state ? null : readState(backup);
  let state = main.state ?? spare.state ?? newState();
  let notice = null;
  if (!main.state && spare.state) notice = 'backup';
  else if (!main.state && (main.exists || spare.exists)) notice = 'reset';

  if (main.exists && !main.state) fs.renameSync(file, path.join(dir, `botonera.dañado-${Date.now()}.json`));
  if (!main.state) writeState(file, state);

  function board(id, from = state) {
    const found = from.boards.find((item) => item.id === id);
    if (!found) throw new Error('Ese tablero ya no existe');
    return found;
  }

  function locate(soundId, from = state) {
    for (const owner of from.boards) {
      const sound = owner.sounds.find((item) => item.id === soundId);
      if (sound) return { owner, sound };
    }
    throw new Error('Ese sonido ya no existe');
  }

  function saving(action) {
    try {
      return action();
    } catch (error) {
      throw new Error('No pude guardar los cambios. Fijate que haya espacio en el disco y que otro programa no tenga tomado el archivo.', { cause: error });
    }
  }

  /** Aplica el cambio sobre una copia, que reemplaza al estado solo si se pudo guardar. */
  function commit(change) {
    const draft = structuredClone(state);
    const result = change(draft);
    saving(() => {
      withRetry(() => fs.copyFileSync(file, backup));
      writeState(file, draft);
    });
    state = draft;
    return result;
  }

  const audioPath = (sound) => path.join(audioDir, sound.file);
  const removeAudio = (sound) => fs.rmSync(audioPath(sound), { force: true, maxRetries: 3 });

  return {
    get state() {
      return state;
    },
    notice,

    createBoard(name) {
      return commit((draft) => {
        const created = { id: randomUUID(), name, sounds: [] };
        draft.boards.push(created);
        draft.activeBoardId = created.id;
        return created;
      });
    },
    renameBoard(id, name) {
      commit((draft) => {
        board(id, draft).name = name;
      });
    },
    activateBoard(id) {
      commit((draft) => {
        draft.activeBoardId = board(id, draft).id;
      });
    },
    deleteBoard(id) {
      const removed = commit((draft) => {
        const target = board(id, draft);
        if (draft.boards.length === 1) throw new Error('Tiene que quedar al menos un tablero');
        const index = draft.boards.indexOf(target);
        draft.boards.splice(index, 1);
        if (draft.activeBoardId === id) draft.activeBoardId = draft.boards[Math.max(0, index - 1)].id;
        return target;
      });
      removed.sounds.forEach(removeAudio);
    },

    addSound(boardId, { name, ext, duration, bytes }) {
      const id = randomUUID();
      const color = COLORS[board(boardId).sounds.length % COLORS.length];
      const sound = { id, name, color, volume: 1, shortcut: null, file: `${id}.${ext}`, duration };
      try {
        saving(() => fs.writeFileSync(audioPath(sound), bytes));
        commit((draft) => {
          board(boardId, draft).sounds.push(sound);
        });
      } catch (error) {
        removeAudio(sound);
        throw error;
      }
      return sound;
    },
    updateSound(id, patch) {
      commit((draft) => {
        Object.assign(locate(id, draft).sound, patch);
      });
    },
    setSoundShortcut(id, shortcut) {
      commit((draft) => {
        locate(id, draft).sound.shortcut = shortcut;
      });
    },
    deleteSound(id) {
      const removed = commit((draft) => {
        const { owner, sound } = locate(id, draft);
        owner.sounds.splice(owner.sounds.indexOf(sound), 1);
        return sound;
      });
      removeAudio(removed);
    },
    readSound(id) {
      return fs.readFileSync(audioPath(locate(id).sound));
    },

    updateSettings(patch) {
      commit((draft) => {
        Object.assign(draft.settings, patch);
      });
    },
    setStopShortcut(shortcut) {
      commit((draft) => {
        draft.settings.stopShortcut = shortcut;
      });
    },

    /** Nombre de lo que ya usa ese atajo, o null. `target` es el id del sonido o 'stop'. */
    shortcutOwner(shortcut, target) {
      if (target === 'stop') {
        return state.boards.flatMap((item) => item.sounds).find((sound) => sound.shortcut === shortcut)?.name ?? null;
      }
      if (state.settings.stopShortcut === shortcut) return 'Cortar todo';
      const { owner } = locate(target);
      return owner.sounds.find((sound) => sound.id !== target && sound.shortcut === shortcut)?.name ?? null;
    },
  };
}
