// La ventana «Arranque»: si Botonera se inicia con el sistema, y si lo hace sin mostrarse.
import { $, onMac, openDialog } from './dialogs.js';

const SYSTEM = onMac ? 'la Mac' : 'Windows';
const HIDDEN_HINT = `${onMac ? 'Queda en el Dock' : 'Queda al lado del reloj, en la flechita ^'}, sin abrir la ventana. Si la abrís vos, la ventana se ve.`;

export async function openStartup({ api }) {
  const dialog = $('#startup-dialog');
  const system = $('[name=system]', dialog);
  const hidden = $('[name=hidden]', dialog);
  const problem = $('[data-problem]', dialog);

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

  $('[data-system]', dialog).textContent = `Iniciar Botonera con ${SYSTEM}`;
  $('[data-hidden]', dialog).textContent = HIDDEN_HINT;
  system.onchange = () => change(() => api.startWithSystem(system.checked));
  hidden.onchange = () => change(() => api.updateSettings({ startHidden: hidden.checked }));
  show(await api.getStartup());
  await openDialog(dialog);
}
