import { createDeepFilterNetAudioWorklet } from './ruido/deepfilternet.js';

const MODULE_URL = new URL('ruido/assets/deepfilternet-worklet-processor.js', import.meta.url).href;

/**
 * Carga el módulo del filtro, sin armarlo. La primera carga hace que Chromium reabra la salida del
 * contexto, así que tiene que pasar antes de que salga algo por ahí.
 */
export const prepareNoiseFilter = (context) => context.audioWorklet.addModule(MODULE_URL);

/**
 * Arma el filtro de ruido en un contexto de 48 kHz. Le suma unos 70 ms de demora a la voz.
 * `onProblem` recibe 'failed' si deja de andar y 'slow' si la computadora no llega a tiempo.
 */
export async function createNoiseFilter(context, onProblem) {
  const { node, ready } = await createDeepFilterNetAudioWorklet(context, {
    moduleUrl: MODULE_URL,
    readyTimeoutMs: 8000,
    onOverload: () => onProblem('slow'),
  });
  await ready;
  node.port.addEventListener('message', ({ data }) => {
    if (data.type === 'error') onProblem('failed');
  });
  node.addEventListener('processorerror', () => onProblem('failed'));
  return node;
}
