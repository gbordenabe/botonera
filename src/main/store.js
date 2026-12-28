import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { COLORS } from '../shared/limits.js';
import { defaultSettings, normalizeState } from './validate.js';

function newState() {
  const board = { id: randomUUID(), name: 'Mi tablero', sounds: [] };
  return { version: 1, activeBoardId: board.id, boards: [board], settings: defaultSettings() };
}

function writeAtomic(file, data) {
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, data, { flush: true });
  fs.renameSync(temporary, file);
}

function readState(file) {
  try {
    return { state: normalizeState(JSON.parse(fs.readFileSync(file, 'utf8'))), exists: true };
  } catch (error) {
    return { state: null, exists: error.code !== 'ENOENT' };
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
  const state = main.state ?? spare.state ?? newState();
  let notice = null;
  if (!main.state && spare.state) notice = 'backup';
  else if (!main.state && (main.exists || spare.exists)) notice = 'reset';

  if (main.exists && !main.state) fs.renameSync(file, path.join(dir, `botonera.dañado-${Date.now()}.json`));
  if (!main.state) writeAtomic(file, JSON.stringify(state, null, 2));

  function save() {
    fs.copyFileSync(file, backup);
    writeAtomic(file, JSON.stringify(state, null, 2));
  }

  function board(id) {
    const found = state.boards.find((item) => item.id === id);
    if (!found) throw new Error('Ese tablero ya no existe');
    return found;
  }

  function locate(soundId) {
    for (const owner of state.boards) {
      const sound = owner.sounds.find((item) => item.id === soundId);
      if (sound) return { owner, sound };
    }
    throw new Error('Ese sonido ya no existe');
  }

  const audioPath = (sound) => path.join(audioDir, sound.file);
  const removeAudio = (sound) => fs.rmSync(audioPath(sound), { force: true });

  return {
    state,
    notice,

    createBoard(name) {
      const created = { id: randomUUID(), name, sounds: [] };
      state.boards.push(created);
      state.activeBoardId = created.id;
      save();
      return created;
    },
    renameBoard(id, name) {
      board(id).name = name;
      save();
    },
    activateBoard(id) {
      state.activeBoardId = board(id).id;
      save();
    },
    deleteBoard(id) {
      const removed = board(id);
      if (state.boards.length === 1) throw new Error('Tiene que quedar al menos un tablero');
      const index = state.boards.indexOf(removed);
      state.boards.splice(index, 1);
      if (state.activeBoardId === id) state.activeBoardId = state.boards[Math.max(0, index - 1)].id;
      save();
      removed.sounds.forEach(removeAudio);
    },

    addSound(boardId, { name, ext, duration, bytes }) {
      const owner = board(boardId);
      const id = randomUUID();
      const color = COLORS[owner.sounds.length % COLORS.length];
      const sound = { id, name, color, volume: 1, shortcut: null, file: `${id}.${ext}`, duration };
      fs.writeFileSync(audioPath(sound), bytes);
      owner.sounds.push(sound);
      save();
      return sound;
    },
    updateSound(id, patch) {
      Object.assign(locate(id).sound, patch);
      save();
    },
    setSoundShortcut(id, shortcut) {
      locate(id).sound.shortcut = shortcut;
      save();
    },
    deleteSound(id) {
      const { owner, sound } = locate(id);
      owner.sounds.splice(owner.sounds.indexOf(sound), 1);
      save();
      removeAudio(sound);
    },
    readSound(id) {
      return fs.readFileSync(audioPath(locate(id).sound));
    },

    updateSettings(patch) {
      Object.assign(state.settings, patch);
      save();
    },
    setStopShortcut(shortcut) {
      state.settings.stopShortcut = shortcut;
      save();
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
