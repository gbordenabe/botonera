// Dos salidas independientes. El micrófono solo existe en la de aire: Web Audio no permite
// conectar nodos de contextos distintos, así que la voz no puede llegar al monitor.
import { createNoiseFilter, prepareNoiseFilter } from './noise-filter.js';

export const SAMPLE_RATE = 48000;
const SILENT = { type: 'none' };
const FADE = 0.005;
const LIMITER = { threshold: -3, knee: 0, ratio: 20, attack: 0.001, release: 0.12 };

// Tono para comprobar que el cable lleva audio: tan agudo y bajo (-54 dB) que no se oye.
const PROBE = { frequency: 18000, level: 0.002, floorDb: -100, marginDb: 12, readings: 4, timeoutMs: 1500 };

// El compresor de Web Audio sube el volumen por su cuenta según esta fórmula de la especificación.
// Se compensa para que la voz a volumen normal salga igual que entró.
const automaticMakeup = (1 / 10 ** ((LIMITER.threshold - LIMITER.threshold / LIMITER.ratio) / 20)) ** 0.6;

// El compresor deja pasar algún pico en los golpes más fuertes. Esta curva no toca nada hasta 0,9
// y de ahí en más se aplana: la salida nunca pasa de 0,99, así que no puede saturar.
const CLIP_RANGE = 4;
const clipCurve = Float32Array.from({ length: 8193 }, (_, i) => {
  const value = (i / 4096 - 1) * CLIP_RANGE;
  const over = Math.abs(value) - 0.9;
  return over <= 0 ? value : Math.sign(value) * (0.9 + 0.09 * Math.tanh(over / 0.09));
});

const gain = (context, value = 1) => new GainNode(context, { gain: value });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Micrófono + sonidos → limitador. Quien lo usa conecta `output` a donde corresponda. */
export function buildAirGraph(context) {
  const mic = gain(context);
  const sounds = gain(context);
  const limiter = new DynamicsCompressorNode(context, LIMITER);
  const trim = gain(context, 1 / automaticMakeup / CLIP_RANGE);
  const output = new WaveShaperNode(context, { curve: clipCurve });
  mic.connect(limiter);
  sounds.connect(limiter);
  limiter.connect(trim).connect(output);
  return { mic, sounds, output };
}

/** Sin los retoques de Chromium: el filtro de ruido propio va aparte y es mucho mejor. */
function openInput(deviceId) {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: { exact: deviceId },
      channelCount: { ideal: 1 },
      echoCancellation: false,
      autoGainControl: false,
      noiseSuppression: false,
    },
  });
}

function smooth(param, value, context) {
  param.setTargetAtTime(value, context.currentTime, 0.01);
}

/** Devuelve la función que lee el pico de lo que pasa por `node`. */
export function createMeter(context, node) {
  const analyser = new AnalyserNode(context, { fftSize: 2048 });
  const samples = new Float32Array(analyser.fftSize);
  node.connect(analyser);
  return () => {
    analyser.getFloatTimeDomainData(samples);
    let peak = 0;
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
    return peak;
  };
}

function startSource(context, destination, buffer, volume, offset, duration) {
  const source = new AudioBufferSourceNode(context, { buffer });
  const level = gain(context, volume);
  source.connect(level).connect(destination);
  source.start(0, offset, duration);
  return {
    source,
    setVolume: (value) => smooth(level.gain, value, context),
    stop() {
      const now = context.currentTime;
      level.gain.cancelScheduledValues(now);
      level.gain.setValueAtTime(level.gain.value, now);
      level.gain.linearRampToValueAtTime(0, now + FADE);
      source.stop(now + FADE);
    },
  };
}

/** Si el dispositivo no arranca, el reloj del contexto queda quieto y no hay ningún error. */
async function clockRuns(context) {
  const start = context.currentTime;
  for (let i = 0; i < 40; i += 1) {
    await wait(25);
    if (context.currentTime > start) return true;
  }
  return false;
}

/** Manda el tono de prueba por la salida y escucha si aparece en la otra punta del cable. */
async function signalArrives(context, otherEnd) {
  const stream = await openInput(otherEnd);
  const source = new MediaStreamAudioSourceNode(context, { mediaStream: stream });
  const analyser = new AnalyserNode(context, { fftSize: 4096, smoothingTimeConstant: 0 });
  const tone = new OscillatorNode(context, { frequency: PROBE.frequency });
  const spectrum = new Float32Array(analyser.frequencyBinCount);
  const bin = Math.round((PROBE.frequency * analyser.fftSize) / context.sampleRate);
  // Un tono sobresale de las frecuencias vecinas. La música o el ruido suben todas a la vez.
  const heard = () => {
    analyser.getFloatFrequencyData(spectrum);
    const around = Math.max(...spectrum.subarray(bin - 24, bin - 7), ...spectrum.subarray(bin + 8, bin + 25));
    return spectrum[bin] > Math.max(PROBE.floorDb, around + PROBE.marginDb);
  };
  source.connect(analyser);
  try {
    await wait(150);
    // Si ya hay un tono igual, viene de otro lado y no se podría distinguir del propio.
    if (heard()) return false;
    tone.connect(gain(context, PROBE.level)).connect(context.destination);
    tone.start();
    let inARow = 0;
    for (let elapsed = 0; elapsed < PROBE.timeoutMs; elapsed += 40) {
      await wait(40);
      inARow = heard() ? inARow + 1 : 0;
      if (inARow === PROBE.readings) return true;
    }
    return false;
  } finally {
    tone.disconnect();
    source.disconnect();
    stream.getTracks().forEach((track) => track.stop());
  }
}

/**
 * Eventos: 'voices' cuando arranca o termina un sonido, 'air' cuando se abre o se cierra el paso
 * al cable, 'filter' cuando cambia `filterProblem`, y 'fault' cuando algo se corta.
 */
export class AudioEngine extends EventTarget {
  #volumes = { mic: 1, sounds: 1, monitor: 1 };
  #muted = false;
  #voices = new Map();
  #micStream = null;
  #micNode = null;
  #micId = null;
  #micTarget = null;
  #filterNoise = false;
  #filterProblem = null;
  #air;
  #monitor;
  #decoder = new OfflineAudioContext(2, 1, SAMPLE_RATE);

  constructor() {
    super();
    this.#openAir();
    this.#openMonitor();
  }

  #openBranch() {
    // Nace muda: solo suena cuando se le asigna un dispositivo.
    const context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive', sinkId: SILENT });
    return { context, sink: null, lastTime: 0 };
  }

  #openAir() {
    const branch = this.#openBranch();
    const { context } = branch;
    const graph = buildAirGraph(context);
    const gate = gain(context, 0);
    graph.output.connect(gate).connect(context.destination);
    graph.mic.gain.value = this.#muted ? 0 : this.#volumes.mic;
    graph.sounds.gain.value = this.#volumes.sounds;
    this.#air = Object.assign(branch, graph, {
      gate,
      open: false,
      attempt: 0,
      // Si falla se nota al armar el filtro, y ahí se avisa.
      prepared: prepareNoiseFilter(context).catch(() => {}),
      filter: null,
      readMic: createMeter(context, graph.mic),
      readSounds: createMeter(context, graph.sounds),
      readOutput: createMeter(context, gate),
    });
    const interrupted = () => {
      if (this.#air !== branch || !branch.open) return;
      this.closeAir();
      this.#fault();
    };
    context.addEventListener('error', interrupted);
    context.addEventListener('statechange', () => {
      if (context.state !== 'running') interrupted();
    });
  }

  #openMonitor() {
    const branch = this.#openBranch();
    const { context } = branch;
    const sounds = gain(context, this.#monitorGain);
    sounds.connect(context.destination);
    this.#monitor = Object.assign(branch, { sounds, readSounds: createMeter(context, sounds) });
    context.addEventListener('error', () => {
      if (this.#monitor === branch) this.#fault();
    });
  }

  #fault() {
    this.dispatchEvent(new Event('fault'));
  }

  /** `deviceId` null deja la salida muda. '' es la salida por defecto del sistema. */
  async #setSink(branch, deviceId) {
    const { context } = branch;
    if (branch.sink === deviceId && context.state === 'running') return;
    try {
      await context.setSinkId(deviceId === null ? SILENT : deviceId);
      if (context.state !== 'running') context.resume().catch(() => {});
      if (deviceId !== null && !(await clockRuns(context))) throw new Error('La salida no arranca');
      branch.sink = deviceId;
    } catch (error) {
      branch.sink = null;
      await context.setSinkId(SILENT).catch(() => {});
      throw error;
    }
  }

  /** Corta ya mismo todo lo que sale al cable, también si se estaba por abrir. */
  closeAir() {
    const { gate, context } = this.#air;
    gate.gain.cancelScheduledValues(context.currentTime);
    gate.gain.value = 0;
    this.#air.attempt += 1;
    this.#setOpen(false);
  }

  #setOpen(open) {
    if (this.#air.open === open) return;
    this.#air.open = open;
    this.dispatchEvent(new Event('air'));
  }

  /** Verdadero solo mientras el audio sale de verdad por el cable. */
  get airOpen() {
    return this.#air.open;
  }

  /**
   * Abre el paso al cable solo después de comprobar que el audio llega a la otra punta. No alcanza
   * con que setSinkId funcione: si otro programa tiene tomado el cable, Chromium pasa a la salida
   * por defecto sin avisar, y la voz terminaría en los parlantes.
   */
  async setAirSink(deviceId, otherEnd) {
    const air = this.#air;
    if (deviceId !== null && air.open && air.sink === deviceId) return;
    this.closeAir();
    const { attempt } = air;
    if (deviceId !== null) {
      // Con el paso cerrado: preparar el módulo reabre la salida, y armar el filtro la frena un
      // momento, que podría confundirse con un cable que no anda.
      await air.prepared;
      await this.#wantedFilter(air);
    }
    await this.#setSink(air, deviceId);
    if (deviceId === null) return;
    const arrives = Boolean(otherEnd) && await signalArrives(air.context, otherEnd).catch(() => false);
    if (arrives && this.#air === air && air.attempt === attempt) {
      smooth(air.gate.gain, 1, air.context);
      this.#setOpen(true);
      return;
    }
    await this.#setSink(air, null);
    throw new Error('El audio no llega a la otra punta del cable');
  }

  setMonitorSink(deviceId) {
    return this.#setSink(this.#monitor, deviceId);
  }

  get #micLive() {
    return this.#micStream?.getAudioTracks()[0].readyState === 'live';
  }

  async setMic(deviceId, filterNoise) {
    this.#filterNoise = filterNoise;
    // Apagar el filtro y volver a prenderlo sirve para reintentar.
    if (!filterNoise) {
      // Cada filtro avisa una sola vez que no llega: para enterarse de nuevo hace falta otro.
      if (this.#filterProblem === 'slow') this.#air.filter = null;
      this.#setFilterProblem(null);
    }
    if (deviceId !== this.#micId || !this.#micLive) {
      this.#closeMic();
      if (!deviceId) return;
      const stream = await openInput(deviceId);
      stream.getAudioTracks()[0].addEventListener('ended', () => this.#fault());
      this.#micStream = stream;
      this.#micId = deviceId;
      this.#attachMic();
    }
    await this.#routeMic();
  }

  /** Trae el micrófono al contexto de aire. Todavía no suena: falta #routeMic. */
  #attachMic() {
    this.#micTarget = null;
    this.#micNode = this.#micStream
      && new MediaStreamAudioSourceNode(this.#air.context, { mediaStream: this.#micStream });
  }

  /** Conecta el micrófono directo o por el filtro. Si el filtro no anda, la voz sale igual. */
  async #routeMic() {
    const air = this.#air;
    const source = this.#micNode;
    if (!source) return;
    const filter = await this.#wantedFilter(air);
    if (this.#air !== air || this.#micNode !== source) return;
    const target = filter ?? air.mic;
    if (this.#micTarget === target) return;
    source.disconnect();
    source.connect(target);
    this.#micTarget = target;
  }

  /** El filtro ya listo, o null si está apagado o no anda. */
  async #wantedFilter(air) {
    return this.#filterNoise && this.#filterProblem !== 'failed' ? this.#loadFilter(air) : null;
  }

  /** Se arma una sola vez por contexto. Apagado queda desconectado, y así no consume nada. */
  async #loadFilter(air) {
    const onProblem = (problem) => {
      if (this.#air !== air) return;
      if (problem === 'failed') air.filter = null;
      this.#setFilterProblem(problem);
      this.#routeMic();
    };
    air.filter ??= createNoiseFilter(air.context, onProblem).then((node) => {
      node.connect(air.mic);
      return node;
    });
    try {
      return await air.filter;
    } catch {
      onProblem('failed');
      return null;
    }
  }

  #setFilterProblem(problem) {
    if (this.#filterProblem === problem) return;
    this.#filterProblem = problem;
    this.dispatchEvent(new Event('filter'));
  }

  /** 'failed' si el filtro no anda y la voz sale sin filtrar, 'slow' si no llega a tiempo, o null. */
  get filterProblem() {
    return this.#filterProblem;
  }

  #closeMic() {
    this.#micNode?.disconnect();
    this.#micStream?.getTracks().forEach((track) => track.stop());
    this.#micNode = null;
    this.#micStream = null;
    this.#micId = null;
  }

  setVolumes({ mic, sounds, monitor, muted }) {
    this.#volumes = { mic, sounds, monitor };
    this.#muted = muted;
    smooth(this.#air.mic.gain, muted ? 0 : mic, this.#air.context);
    smooth(this.#air.sounds.gain, sounds, this.#air.context);
    smooth(this.#monitor.sounds.gain, this.#monitorGain, this.#monitor.context);
  }

  /** Sigue al volumen de los sonidos: al 100 % del monitor se escuchan igual que como salen al aire. */
  get #monitorGain() {
    return this.#volumes.sounds * this.#volumes.monitor;
  }

  levels() {
    return {
      mic: this.#air.readMic(),
      sounds: this.#air.readSounds(),
      monitor: this.#monitor.readSounds(),
      air: this.#air.readOutput(),
    };
  }

  /** `bytes` queda inutilizable: el navegador se adueña del buffer al decodificar. */
  decode(bytes) {
    return this.#decoder.decodeAudioData(bytes);
  }

  play(id, buffer, { volume = 1, onlyMonitor = false, offset = 0, duration = buffer.duration } = {}) {
    this.stop(id);
    const start = (branch) => startSource(branch.context, branch.sounds, buffer, volume, offset, duration);
    const outputs = onlyMonitor ? [start(this.#monitor)] : [start(this.#monitor), start(this.#air)];
    const voice = { outputs, onlyMonitor, duration, startedAt: performance.now() };
    this.#voices.set(id, voice);
    const finish = () => {
      if (this.#voices.get(id) !== voice) return;
      this.#voices.delete(id);
      this.#announceVoices();
    };
    // Vale la primera que termina: sin cable, la salida muda puede atrasar respecto de lo que se escucha.
    outputs.forEach(({ source }) => source.addEventListener('ended', finish));
    this.#announceVoices();
  }

  stop(id) {
    const voice = this.#voices.get(id);
    if (!voice) return;
    this.#voices.delete(id);
    voice.outputs.forEach((output) => output.stop());
    this.#announceVoices();
  }

  stopAll() {
    [...this.#voices.keys()].forEach((id) => this.stop(id));
  }

  setVoiceVolume(id, volume) {
    this.#voices.get(id)?.outputs.forEach((output) => output.setVolume(volume));
  }

  /** Sonidos en curso: id → { onlyMonitor, progress de 0 a 1 }. */
  playing() {
    const now = performance.now();
    return new Map([...this.#voices].map(([id, { onlyMonitor, startedAt, duration }]) => [
      id, { onlyMonitor, progress: Math.min((now - startedAt) / 1000 / duration, 1) },
    ]));
  }

  #announceVoices() {
    this.dispatchEvent(new Event('voices'));
  }

  /**
   * Un contexto puede quedar trabado cuando desaparece su dispositivo. Si su reloj no avanzó
   * desde la revisión anterior, se arma de nuevo, mudo, y se avisa para reasignar dispositivos.
   */
  checkHealth() {
    const stuck = (branch) => {
      const advanced = branch.context.currentTime > branch.lastTime;
      branch.lastTime = branch.context.currentTime;
      return branch.context.state !== 'running' || !advanced;
    };
    const airStuck = stuck(this.#air);
    const monitorStuck = stuck(this.#monitor);
    if (airStuck) this.#rebuildAir();
    if (monitorStuck) this.#rebuildMonitor();
    if (airStuck || monitorStuck) this.#fault();
  }

  #rebuildAir() {
    this.stopAll();
    this.closeAir();
    this.#micNode?.disconnect();
    this.#air.context.close().catch(() => {});
    this.#openAir();
    // El aviso de falla hace que se vuelvan a asignar los dispositivos, y ahí se conecta.
    this.#attachMic();
    this.#setFilterProblem(null);
  }

  /** Los sonidos que están saliendo al aire siguen: solo se pierden los del monitor. */
  #rebuildMonitor() {
    for (const [id, voice] of this.#voices) {
      if (voice.onlyMonitor) this.stop(id);
      else voice.outputs.shift();
    }
    this.#monitor.context.close().catch(() => {});
    this.#openMonitor();
  }
}
