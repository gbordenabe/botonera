// Los menús que se abren con un botón: son `popover`, así que Escape o un clic afuera los cierran solos.

/** Le suma a un menú lo que falta para usarlo con el teclado, y cerrarse al elegir. */
export function setUpMenu(menu) {
  const items = () => [...menu.querySelectorAll('[role=menuitem]')].filter((item) => !item.hidden && !item.disabled);

  menu.addEventListener('toggle', ({ newState }) => {
    if (newState === 'open') items()[0]?.focus();
  });
  // Antes de hacer lo elegido: así el foco ya volvió al botón si eso abre una ventana.
  menu.addEventListener('click', ({ target }) => {
    if (target.closest('[role=menuitem]')) menu.hidePopover();
  }, true);
  menu.addEventListener('keydown', (event) => {
    const list = items();
    const at = list.indexOf(document.activeElement);
    const next = { ArrowDown: (at + 1) % list.length, ArrowUp: (at - 1 + list.length) % list.length, Home: 0, End: list.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    list[next].focus();
  });
}
