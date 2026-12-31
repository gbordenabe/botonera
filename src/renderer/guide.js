// La ventana «Cómo se usa»: tres sonidos para practicar, y lo demás en pocas líneas.
import { createPractice } from '../shared/practice.js';
import { $, element, onMac, openDialog } from './dialogs.js';

const SOUNDS = [['gol', 'amarillo'], ['risas', 'rosa'], ['bocina', 'celeste']];
const SECONDS = 8;
const WELCOME = 'Probá con estos tres: tocalos con clic y con clic derecho. Son de práctica, no los escucha nadie.';

/** `cableOutput` es el nombre de la punta del cable que se elige en Discord. */
const topics = (cableOutput) => [
  ['Agregar sonidos', 'Con el botón, arrastrando los archivos o pegando un link en el tablero. Si es largo, elegís qué parte.'],
  ['Los botones de cada sonido', 'Aparecen al pasarle el mouse. «Solo yo» es para probarlo sin que lo escuchen, y en «Editar» le ponés una tecla.'],
  ['Atajos', 'Andan con un juego adelante y con cualquier tablero abierto. Están todos en Ajustes.'],
  ['Recortar', 'En «Editar», «Recortar o alargar» cambia qué parte suena, también en uno ya hecho.'],
  ['Acomodar', `Arrastrá un sonido a otro lugar, o al nombre de otro tablero. Con ${onMac ? 'Cmd' : 'Ctrl'} + clic elegís varios.`],
  ['En cola', 'Prendido, cada sonido que toques espera a que termine el anterior. ▶▶ encola las partes de un mismo audio.'],
  ['Discord', `En Voz y video, el micrófono tiene que ser ${cableOutput}, y el perfil de entrada, Studio. Si no, los sonidos no llegan.`],
  ['La X no la cierra', onMac
    ? 'La esconde, y tu voz y los atajos siguen andando. Para volver, tocá su ícono en el Dock; para cerrarla, Cmd + Q.'
    : 'La esconde al lado del reloj, y tu voz y los atajos siguen andando. Para cerrarla, clic derecho en su ícono y «Salir».'],
];

export function createGuide({ cableOutput }) {
  const dialog = $('#guide-dialog');
  const message = $('[data-message]', dialog);
  const stop = $('.stop', dialog);

  $('dl', dialog).append(...topics(cableOutput).map(([title, text]) => (
    element('div', {}, element('dt', { text: title }), element('dd', { text }))
  )));

  function createPad(id, color, act) {
    const turn = element('span', { className: 'pad-turn', hidden: true });
    const key = element('button', { type: 'button', className: 'pad-key' }, element('span', { className: 'pad-name', text: id }), turn);
    const pad = element('article', { className: 'pad' }, key);
    pad.dataset.color = color;
    key.addEventListener('click', () => act((practice) => practice.click(id)));
    pad.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      act((practice) => practice.rightClick(id));
    });
    return { id, pad, turn };
  }

  return async function openGuide() {
    const practice = createPractice({ now: () => performance.now() / 1000, seconds: SECONDS });
    const pads = SOUNDS.map(([id, color]) => createPad(id, color, act));

    function draw() {
      const voices = practice.playing();
      const waiting = practice.waiting();
      for (const { id, pad, turn } of pads) {
        const voice = voices.get(id);
        pad.classList.toggle('playing', Boolean(voice));
        pad.style.setProperty('--progress', voice ? voice.progress.toFixed(3) : 0);
        const text = waiting.flatMap((item, index) => (item.id === id ? [index + 1] : [])).join(', ');
        if (turn.textContent !== text) turn.textContent = text;
        turn.hidden = !text;
      }
      stop.disabled = !practice.busy();
    }

    function tell(text) {
      if (text) message.textContent = text;
      draw();
    }
    function act(action) {
      tell(action(practice));
    }
    function animate() {
      if (!dialog.open) return;
      tell(practice.tick());
      requestAnimationFrame(animate);
    }

    message.textContent = WELCOME;
    stop.onclick = () => act(() => practice.stop());
    $('#practice').replaceChildren(...pads.map(({ pad }) => pad));
    draw();
    const closed = openDialog(dialog);
    animate();
    await closed;
    $('#practice').replaceChildren();
  };
}
