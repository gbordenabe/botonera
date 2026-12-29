import { liveSounds } from '../shared/library.js';

/**
 * Mantiene registrados en el sistema los atajos de todos los sonidos y el de cortar todo.
 * `system` es globalShortcut de Electron. `onTrigger` recibe el id del sonido o 'stop'.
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
      const { stopShortcut } = state.settings;
      wanted = new Map(liveSounds(state).filter((sound) => sound.shortcut).map((sound) => [sound.shortcut, sound.id]));
      if (stopShortcut) wanted.set(stopShortcut, 'stop');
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
