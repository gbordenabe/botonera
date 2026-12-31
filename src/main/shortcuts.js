import { liveSounds } from '../shared/library.js';
import { COMMANDS } from '../shared/limits.js';

/**
 * Mantiene registrados en el sistema los atajos de todos los sonidos y los de COMMANDS.
 * `system` es globalShortcut de Electron. `onTrigger` recibe el id del sonido, 'stop' o 'record'.
 */
export function createShortcuts(system, onTrigger) {
  let wanted = new Map();
  let busy = [];
  let suspended = false;

  function register(accelerator, target) {
    try {
      return system.register(accelerator, () => onTrigger(target));
    } catch {
      return false;
    }
  }

  function sync() {
    system.unregisterAll();
    if (suspended) return;
    busy = [...wanted].filter(([accelerator, target]) => !register(accelerator, target)).map(([accelerator]) => accelerator);
  }

  return {
    apply(state) {
      wanted = new Map(liveSounds(state).filter((sound) => sound.shortcut).map((sound) => [sound.shortcut, sound.id]));
      for (const [command, { setting }] of Object.entries(COMMANDS)) {
        if (state.settings[setting]) wanted.set(state.settings[setting], command);
      }
      sync();
    },
    suspend() {
      suspended = true;
      sync();
    },
    resume() {
      suspended = false;
      sync();
    },
    /** Prueba si el sistema deja usar el atajo, sin cambiar lo que está registrado. */
    isFree(accelerator) {
      if (!suspended && wanted.has(accelerator) && !busy.includes(accelerator)) return true;
      const free = register(accelerator, null);
      if (free) system.unregister(accelerator);
      return free;
    },
    busy: () => [...busy],
  };
}
