// La sección «Arranque» de Ajustes: si Botonera se inicia con el sistema, y si lo hace sin mostrarse.
import { $, onMac } from './dialogs.js';

const SYSTEM = onMac ? 'la Mac' : 'Windows';
const HIDDEN_HINT = `${onMac ? 'Queda en el Dock' : 'Queda al lado del reloj, en la flechita ^'}, sin abrir la ventana. Si la abrís vos, la ventana se ve.`;

export function createStartup({ api }) {
  const root = $('#startup-panel');
  const system = $('[name=system]', root);
  const hidden = $('[name=hidden]', root);
  const problem = $('[data-problem]', root);

  function show({ available, withSystem, hidden: startsHidden }) {
    system.checked = withSystem;
    system.disabled = !available;
    hidden.checked = startsHidden;
    // Sin lo primero no cambia nada: si la abren a mano, la ventana se ve.
    hidden.disabled = !withSystem;
    problem.textContent = available ? '' : 'Solo anda con Botonera instalada.';
  }

  /** Hace el cambio y muestra cómo quedó de verdad. */
  async function change(action) {
    let failure = '';
    await action().catch((error) => { failure = error.message; });
    show(await api.getStartup());
    if (failure) problem.textContent = failure;
  }

  $('[data-system]', root).textContent = `Iniciar Botonera con ${SYSTEM}`;
  $('[data-hidden]', root).textContent = HIDDEN_HINT;
  system.addEventListener('change', () => change(() => api.startWithSystem(system.checked)));
  hidden.addEventListener('change', () => change(() => api.updateSettings({ startHidden: hidden.checked })));

  return { enter: async () => show(await api.getStartup()) };
}
