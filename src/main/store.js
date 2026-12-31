import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { allSounds, liveSounds, nextColor } from '../shared/library.js';
import { COMMANDS, MAX_IMPORT_SECONDS } from '../shared/limits.js';
import { videoIn } from '../shared/link.js';
import { withRetry } from './files.js';
import { openOriginals } from './originals.js';
import { closeEmptyArchive, defaultSettings, matchOriginals, normalizeOriginal, normalizeState } from './validate.js';

const DAMAGED = 'botonera.dañado-';

function newState() {
  const board = { id: randomUUID(), name: 'Mi tablero', sounds: [] };
  return { version: 1, activeBoardId: board.id, view: 'board', boards: [board], originals: [], settings: defaultSettings() };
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

  if (main.exists && !main.state) fs.renameSync(file, path.join(dir, `${DAMAGED}${Date.now()}.json`));
  const originals = openOriginals(path.join(dir, 'originales'));
  // Los que se guardaron y todavía no tienen ningún sonido: id → original.
  const unused = new Map();
  state.originals = state.originals.filter(originals.exists);
  matchOriginals(state);
  // Si alguna vez se recuperaron los datos, puede haber originales que solo conoce el archivo dañado.
  if (!notice && !fs.readdirSync(dir).some((name) => name.startsWith(DAMAGED))) originals.sweep(state.originals);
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
    closeEmptyArchive(draft);
    matchOriginals(draft);
    saving(() => {
      withRetry(() => fs.copyFileSync(file, backup));
      writeState(file, draft);
    });
    const removed = state.originals.filter(({ id }) => !draft.originals.some((original) => original.id === id));
    state = draft;
    removed.forEach(originals.remove);
    return result;
  }

  function openBoard(id, draft) {
    draft.activeBoardId = board(id, draft).id;
    draft.view = 'board';
  }

  /** Nombre de lo que ya usa ese atajo, o null. `target` es el id del sonido o uno de COMMANDS. */
  function shortcutOwner(shortcut, target, from = state) {
    for (const [command, { name, setting }] of Object.entries(COMMANDS)) {
      if (command !== target && shortcut && from.settings[setting] === shortcut) return name;
    }
    return liveSounds(from).find((sound) => sound.id !== target && sound.shortcut === shortcut)?.name ?? null;
  }

  const audioPath = (sound) => path.join(audioDir, sound.file);
  function removeAudio(sound) {
    try {
      fs.rmSync(audioPath(sound), { force: true, maxRetries: 3 });
    } catch {
      // Lo tiene tomado otro programa. El sonido ya no está: el archivo queda suelto y no frena al resto.
    }
  }

  /** Guarda el audio y suma el sonido al tablero que devuelva `target`. Si falla no queda el audio suelto. */
  function storeSound({ name, ext, duration, bytes, color = null, shade = 0, volume = 1, cut = null }, target) {
    const id = randomUUID();
    const sound = {
      id, name, color, shade, volume, shortcut: null, favorite: false, archived: false, file: `${id}.${ext}`, duration, cut,
    };
    try {
      saving(() => fs.writeFileSync(audioPath(sound), bytes));
      commit((draft) => {
        const { sounds } = target(draft);
        sound.color ??= nextColor(sounds);
        sounds.push(sound);
        if (unused.has(cut?.original)) draft.originals.push(unused.get(cut.original));
      });
      unused.delete(cut?.original);
    } catch (error) {
      removeAudio(sound);
      throw error;
    }
    return sound;
  }

  /** El original guardado, o undefined si no está o alguien borró su archivo. */
  function findOriginal(id) {
    const found = state.originals.find((original) => original.id === id) ?? unused.get(id);
    return found && originals.exists(found) ? found : undefined;
  }

  const fingerprint = (bytes) => createHash('sha256').update(bytes).digest('hex');
  // Un audio guardado no cambia nunca, así que su huella se calcula una sola vez.
  const fingerprints = new Map();

  return {
    get state() {
      return state;
    },
    notice,

    createBoard(name) {
      return commit((draft) => {
        const created = { id: randomUUID(), name, sounds: [] };
        draft.boards.push(created);
        openBoard(created.id, draft);
        return created;
      });
    },
    renameBoard(id, name) {
      commit((draft) => {
        board(id, draft).name = name;
      });
    },
    activateBoard(id) {
      commit((draft) => openBoard(id, draft));
    },
    showView(view) {
      commit((draft) => {
        draft.view = view;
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

    addSound: (boardId, sound) => storeSound(sound, (draft) => board(boardId, draft)),
    /** Va al tablero que se llame `board`, que se crea si falta. Sin nombre, al `boardId`. */
    importSound({ board: name, boardId, ...sound }) {
      return storeSound(sound, (draft) => {
        if (name === null) return board(boardId, draft);
        const found = draft.boards.find((item) => item.name === name);
        if (found) return found;
        const created = { id: randomUUID(), name, sounds: [] };
        draft.boards.push(created);
        return created;
      });
    },
    /** Si ya hay un sonido con ese mismo audio, se llame como se llame. */
    async hasAudio(bytes) {
      for (const sound of allSounds(state)) {
        if (fingerprints.has(sound.file)) continue;
        const saved = await fs.promises.readFile(audioPath(sound)).catch(() => null);
        if (saved) fingerprints.set(sound.file, fingerprint(saved));
      }
      const wanted = fingerprint(bytes);
      return allSounds(state).some((sound) => fingerprints.get(sound.file) === wanted);
    },
    /** Los elegidos, o todos los que no estén archivados si `ids` es null. */
    soundsToExport(ids) {
      const chosen = ids ? ids.map((id) => locate(id)) : state.boards.flatMap((owner) => (
        owner.sounds.filter((sound) => !sound.archived).map((sound) => ({ owner, sound }))
      ));
      return chosen.map(({ owner, sound }) => ({
        name: sound.name,
        ext: path.extname(sound.file).slice(1),
        color: sound.color,
        shade: sound.shade,
        volume: sound.volume,
        board: owner.name,
        path: audioPath(sound),
      }));
    },
    updateSounds(ids, patch) {
      commit((draft) => {
        for (const { sound } of ids.map((id) => locate(id, draft))) {
          Object.assign(sound, patch);
          // Mientras estuvo archivado, otro sonido pudo quedarse con su atajo.
          if (patch.archived === false && shortcutOwner(sound.shortcut, sound.id, draft)) sound.shortcut = null;
        }
      });
    },
    setSoundShortcut(id, shortcut) {
      commit((draft) => {
        locate(id, draft).sound.shortcut = shortcut;
      });
    },
    /** Los deja juntos, en el orden de `ids`, al final del tablero o adelante de `before`, otro de sus sonidos. */
    moveSounds(ids, boardId, before = null) {
      commit((draft) => {
        const { sounds } = board(boardId, draft);
        const moved = ids.map((id) => {
          const { owner, sound } = locate(id, draft);
          owner.sounds.splice(owner.sounds.indexOf(sound), 1);
          return sound;
        });
        const index = before === null ? sounds.length : sounds.findIndex(({ id }) => id === before);
        if (index === -1) throw new Error('Ese sonido ya no existe');
        sounds.splice(index, 0, ...moved);
      });
    },
    deleteSounds(ids) {
      const removed = commit((draft) => ids.map((id) => {
        const { owner, sound } = locate(id, draft);
        owner.sounds.splice(owner.sounds.indexOf(sound), 1);
        return sound;
      }));
      removed.forEach(removeAudio);
    },
    readSound(id) {
      return fs.readFileSync(audioPath(locate(id).sound));
    },
    /**
     * Lo que hace falta para volver a recortar un sonido: el tramo que tiene, { start, end }, y su
     * original (ver readOriginal), del que sale otro tramo. Si no lo tiene, su propio audio, con `own`.
     */
    async openSound(id) {
      const { sound } = locate(id);
      const original = findOriginal(sound.cut?.original);
      if (!original) {
        const bytes = new Uint8Array(await fs.promises.readFile(audioPath(sound)).catch(() => {
          throw new Error('No encuentro su audio.');
        }));
        return { own: true, bytes, ext: path.extname(sound.file).slice(1), convert: false, offset: 0, start: 0, end: sound.duration };
      }
      const { start, end } = sound.cut;
      // Si es larguísimo, los 20 minutos que lo rodean.
      const from = Math.min((start + end - MAX_IMPORT_SECONDS) / 2, original.duration - MAX_IMPORT_SECONDS);
      return { own: false, title: original.title, ...await originals.read(original, Math.max(from, 0)), start, end };
    },
    /**
     * Cambia el audio de un sonido por otro tramo de su original, y deja todo lo demás igual. Si no
     * tenía original, pasa a serlo el audio que tenía. Devuelve su id nuevo: es otro audio.
     */
    replaceAudio(id, { ext, duration, bytes, start, end }) {
      const { sound: old } = locate(id);
      const newId = randomUUID();
      const kept = findOriginal(old.cut?.original);
      const own = kept ? null : normalizeOriginal({
        id: randomUUID(), ext: path.extname(old.file).slice(1), title: old.name, duration: old.duration,
      });
      const sound = {
        ...old, id: newId, file: `${newId}.${ext}`, duration, cut: { original: (kept ?? own).id, start, end },
      };
      try {
        saving(() => {
          fs.writeFileSync(audioPath(sound), bytes);
          if (own) originals.copyFrom(own, audioPath(old));
        });
        commit((draft) => {
          const { owner, sound: replaced } = locate(id, draft);
          owner.sounds[owner.sounds.indexOf(replaced)] = sound;
          if (own) draft.originals.push(own);
        });
      } catch (error) {
        removeAudio(sound);
        if (own) originals.remove(own);
        throw error;
      }
      removeAudio(old);
      return newId;
    },

    /**
     * Guarda un audio entero, para los sonidos que salgan de él, y devuelve su id. Viene en `bytes`, o
     * en `file`, que se muda. Hasta que un sonido lo use hay que soltarlo con `releaseOriginal`.
     */
    async keepOriginal({ bytes, file: source, ...details }) {
      const same = bytes && await originals.findSame([...state.originals, ...unused.values()], bytes);
      if (same) return same.id;
      const original = normalizeOriginal({ ...details, id: randomUUID() });
      await originals.save(original, { bytes, file: source }).catch((error) => saving(() => { throw error; }));
      unused.set(original.id, original);
      return original.id;
    },
    /** Guarda una grabación, que queda hasta que la borren, y devuelve su id. */
    async keepRecording({ title, bytes, duration }) {
      const original = normalizeOriginal({ id: randomUUID(), ext: 'webm', title, duration, convert: true, recorded: true });
      await originals.save(original, { bytes }).catch((error) => saving(() => { throw error; }));
      try {
        commit((draft) => {
          draft.originals.push(original);
        });
      } catch (error) {
        originals.remove(original);
        throw error;
      }
      return original.id;
    },
    /** Lo borra, si no lo usa ningún sonido. */
    releaseOriginal(id) {
      if (unused.has(id)) originals.remove(unused.get(id));
      unused.delete(id);
    },
    /** Los que se guardaron y no llegó a usar ningún sonido. */
    releaseUnused() {
      for (const id of unused.keys()) this.releaseOriginal(id);
    },
    async readOriginal(id, from = 0) {
      const original = findOriginal(id);
      if (!original) throw new Error('Ese audio original ya no lo tengo.');
      return originals.read(original, from);
    },
    /** El que se bajó de ese link o es de ese video (ver videoIn), o null. */
    findOriginal({ link, video = null }) {
      const wanted = new Set([video, videoIn(link)].filter(Boolean));
      return state.originals.find((original) => (
        (original.link === link || wanted.has(original.video)) && originals.exists(original)
      )) ?? null;
    },
    /** Cuánto ocupa cada uno: id → bytes. */
    originalSizes: () => Object.fromEntries(state.originals.map((original) => [original.id, originals.size(original)])),
    /** Libera su lugar. Sus sonidos siguen, pero ya no se pueden alargar. */
    deleteOriginals(ids) {
      commit((draft) => {
        draft.originals = draft.originals.filter(({ id }) => !ids.includes(id));
      });
    },

    updateSettings(patch) {
      commit((draft) => {
        Object.assign(draft.settings, patch);
      });
    },
    setCommandShortcut(command, shortcut) {
      commit((draft) => {
        draft.settings[COMMANDS[command].setting] = shortcut;
      });
    },

    shortcutOwner: (shortcut, target) => shortcutOwner(shortcut, target),
  };
}
