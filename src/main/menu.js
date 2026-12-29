/**
 * Menú de la barra de arriba en Mac. Sin él no andan Cmd + C ni Cmd + Q, y el de Electron deja
 * recargar la ventana, que corta la voz.
 */
export const MAC_MENU = [
  {
    label: 'Botonera',
    submenu: [
      { role: 'about', label: 'Acerca de Botonera' },
      { type: 'separator' },
      { role: 'hide', label: 'Ocultar Botonera' },
      { role: 'hideOthers', label: 'Ocultar otros' },
      { role: 'unhide', label: 'Mostrar todo' },
      { type: 'separator' },
      { role: 'quit', label: 'Salir de Botonera' },
    ],
  },
  {
    label: 'Edición',
    submenu: [
      { role: 'undo', label: 'Deshacer' },
      { role: 'redo', label: 'Rehacer' },
      { type: 'separator' },
      { role: 'cut', label: 'Cortar' },
      { role: 'copy', label: 'Copiar' },
      { role: 'paste', label: 'Pegar' },
      { role: 'selectAll', label: 'Seleccionar todo' },
    ],
  },
  {
    label: 'Ventana',
    submenu: [
      { role: 'minimize', label: 'Minimizar' },
      { role: 'close', label: 'Cerrar' },
    ],
  },
];
