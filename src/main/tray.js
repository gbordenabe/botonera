/** Con esto en la línea de comandos se sabe que la inició Windows, y no una persona. */
export const AT_LOGIN = '--oculta';

/**
 * Iniciarla junto con el sistema. `app` es la de Electron y `exe`, el programa instalado. En Mac no se le
 * pueden pasar argumentos: ahí se pregunta si la abrió el sistema.
 */
export function createAutostart(app, exe, mac) {
  const command = mac ? {} : { path: exe, args: [AT_LOGIN] };
  /** También se puede apagar desde el Administrador de tareas: ahí queda anotada, pero no arranca. */
  function isOn() {
    const { openAtLogin, executableWillLaunchAtLogin } = app.getLoginItemSettings(command);
    return openAtLogin && (mac || executableWillLaunchAtLogin);
  }
  return {
    isOn,
    /** Devuelve si el sistema aceptó el cambio. */
    set(openAtLogin) {
      app.setLoginItemSettings({ ...command, openAtLogin });
      return isOn() === openAtLogin;
    },
  };
}

/** Si la abre una persona, es para verla: solo se esconde cuando la inicia el sistema. */
export const startsHidden = ({ argv, startHidden, openedAtLogin = false }) => (
  startHidden && (argv.includes(AT_LOGIN) || openedAtLogin)
);

/** Lo que ofrece el clic derecho en el ícono de al lado del reloj. `startup` falta si no está instalada. */
export function trayMenu({ open, stop, quit, startup }) {
  return [
    { label: 'Abrir Botonera', click: () => open() },
    { label: 'Detener audio actual', click: () => stop() },
    { type: 'separator' },
    ...(startup ? [
      {
        label: 'Iniciar con Windows',
        type: 'checkbox',
        checked: startup.isOn(),
        click: ({ checked }) => startup.set(checked),
      },
      {
        label: 'Arrancar minimizada',
        type: 'checkbox',
        checked: startup.isHidden(),
        enabled: startup.isOn(),
        click: ({ checked }) => startup.setHidden(checked),
      },
      { type: 'separator' },
    ] : []),
    { label: 'Salir', click: () => quit() },
  ];
}
