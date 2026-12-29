/** Con esto en la línea de comandos arranca sin mostrar la ventana. */
export const HIDDEN = '--oculta';

/** Arrancar escondida al iniciar Windows. `app` es la de Electron y `exe`, el programa instalado. */
export function createAutostart(app, exe) {
  const command = { path: exe, args: [HIDDEN] };
  return {
    /** También se puede apagar desde el Administrador de tareas: ahí queda anotada, pero no arranca. */
    isOn() {
      const { openAtLogin, executableWillLaunchAtLogin } = app.getLoginItemSettings(command);
      return openAtLogin && executableWillLaunchAtLogin;
    },
    set: (openAtLogin) => app.setLoginItemSettings({ ...command, openAtLogin }),
  };
}

/** Lo que ofrece el clic derecho en el ícono de al lado del reloj. `autostart` falta si no está instalada. */
export function trayMenu({ open, stop, quit, autostart }) {
  return [
    { label: 'Abrir Botonera', click: () => open() },
    { label: 'Detener audio actual', click: () => stop() },
    { type: 'separator' },
    ...(autostart ? [{
      label: 'Arrancar con Windows, escondida',
      type: 'checkbox',
      checked: autostart.isOn(),
      click: ({ checked }) => autostart.set(checked),
    }] : []),
    { label: 'Salir', click: () => quit() },
  ];
}
