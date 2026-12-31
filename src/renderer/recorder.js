// Graba lo que suena en la computadora, menos lo que reproduce la propia app: ni tu voz ni los sonidos.
import { MAX_IMPORT_SECONDS } from '../shared/limits.js';
import { createMeter } from './audio-engine.js';

// Con esta calidad no se nota la diferencia, y ocupa unos 2 MB por minuto.
const FORMAT = { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 256_000 };

async function openComputerAudio() {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    // Pedir la imagen es obligatorio. Llega la de esta misma ventana, y se descarta acá.
    video: true,
    audio: { restrictOwnAudio: true, channelCount: 2, echoCancellation: false, autoGainControl: false, noiseSuppression: false },
  });
  for (const track of stream.getVideoTracks()) {
    track.stop();
    stream.removeTrack(track);
  }
  // Sin permiso, macOS no avisa: entrega un audio que ya terminó.
  if (stream.getAudioTracks()[0]?.readyState !== 'live') throw new Error('No llega audio');
  return stream;
}

/**
 * `onEnd({ blob, duration, reason })` recibe cada grabación al terminar. `reason` es 'asked' si la
 * detuvieron, 'limit' si llegó al máximo, 'cut' si se cortó sola, o 'discarded' si no la quieren.
 */
export function createRecorder({ onEnd }) {
  let current = null;

  async function start() {
    if (current) return;
    const session = { startedAt: null, reason: 'cut' };
    current = session;
    try {
      session.stream = await openComputerAudio();
      session.recorder = new MediaRecorder(session.stream, FORMAT);
    } catch (error) {
      current = null;
      throw error;
    }
    const context = new AudioContext({ sinkId: { type: 'none' } });
    session.readLevel = createMeter(context, new MediaStreamAudioSourceNode(context, { mediaStream: session.stream }));
    const chunks = [];
    session.recorder.addEventListener('dataavailable', ({ data }) => chunks.push(data));
    // También llega si se corta el audio, sin que nadie la detenga.
    session.recorder.addEventListener('stop', () => {
      clearTimeout(limit);
      session.stream.getTracks().forEach((track) => track.stop());
      context.close().catch(() => {});
      current = null;
      onEnd({ blob: new Blob(chunks), duration: (performance.now() - session.startedAt) / 1000, reason: session.reason });
    });
    session.startedAt = performance.now();
    session.recorder.start(1000);
    const limit = setTimeout(end, MAX_IMPORT_SECONDS * 1000, 'limit');
  }

  function end(reason) {
    // Todavía no empezó, o ya se está deteniendo.
    if (current?.recorder?.state !== 'recording') return;
    current.reason = reason;
    current.recorder.stop();
  }

  return {
    start,
    stop: () => end('asked'),
    discard: () => end('discarded'),
    /** Lo que lleva grabado, { seconds, peak }, o null si no está grabando. */
    status: () => (current?.startedAt ? { seconds: (performance.now() - current.startedAt) / 1000, peak: current.readLevel() } : null),
  };
}
