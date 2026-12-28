// Dos salidas independientes. El micrófono solo existe en la de aire: Web Audio no permite
// conectar nodos de contextos distintos, así que la voz no puede llegar al monitor.

export const SAMPLE_RATE = 48000;
const SILENT = { type: 'none' };
const FADE = 0.005;
const LIMITER = { threshold: -3, knee: 0, ratio: 20, attack: 0.001, release: 0.12 };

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

export function buildAirGraph(context) {
  const mic = gain(context);
  const sounds = gain(context);
  const limiter = new DynamicsCompressorNode(context, LIMITER);
  const trim = gain(context, 1 / automaticMakeup / CLIP_RANGE);
  const output = new WaveShaperNode(context, { curve: clipCurve });
  mic.connect(limiter);
  sounds.connect(limiter);
  limiter.connect(trim).connect(output).connect(context.destination);
  return { mic, sounds, output };
}

function smooth(param, value, context) {
  param.setTargetAtTime(value, context.currentTime, 0.01);
}

function createMeter(context, node) {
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

/** Eventos: 'voices' cuando arranca o termina un sonido, 'fault' cuando algo se corta. */
export class AudioEngine extends EventTarget {
  #volumes = { mic: 1, sounds: 1, monitor: 1 };
  #muted = false;
  #voices = new Map();
  #micStream = null;
  #micNode = null;
  #micKey = null;
  #air;
  #monitor;

  constructor() {
    super();
    this.#openAir();
    this.#openMonitor();
  }

  #openContext() {
    // Nace muda: solo suena cuando setSink le asigna un dispositivo.
    const context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive', sinkId: SILENT });
    context.addEventListener('error', () => this.#fault());
    return { context, sink: null, lastTime: 0 };
  }

  #openAir() {
    const branch = this.#openContext();
    const graph = buildAirGraph(branch.context);
    graph.mic.gain.value = this.#muted ? 0 : this.#volumes.mic;
    graph.sounds.gain.value = this.#volumes.sounds;
    this.#air = {
      ...branch,
      ...graph,
      readMic: createMeter(branch.context, graph.mic),
      readSounds: createMeter(branch.context, graph.sounds),
      readOutput: createMeter(branch.context, graph.output),
    };
  }

  #openMonitor() {
    const branch = this.#openContext();
    const sounds = gain(branch.context, this.#volumes.monitor);
    sounds.connect(branch.context.destination);
    this.#monitor = { ...branch, sounds, readSounds: createMeter(branch.context, sounds) };
  }

  #fault() {
    this.dispatchEvent(new Event('fault'));
  }

  /** `deviceId` null deja la salida muda. '' es la salida por defecto del sistema. */
  async #setSink(branch, deviceId) {
    if (branch.sink === deviceId && branch.context.state === 'running') return;
    try {
      await branch.context.setSinkId(deviceId === null ? SILENT : deviceId);
      branch.sink = deviceId;
    } catch (error) {
      branch.sink = null;
      await branch.context.setSinkId(SILENT).catch(() => {});
      throw error;
    } finally {
      if (branch.context.state === 'suspended') await branch.context.resume().catch(() => {});
    }
  }

  setAirSink(deviceId) {
    return this.#setSink(this.#air, deviceId);
  }

  setMonitorSink(deviceId) {
    return this.#setSink(this.#monitor, deviceId);
  }

  get airSink() {
    return this.#air.context.state === 'running' ? this.#air.sink : null;
  }

  get monitorSink() {
    return this.#monitor.context.state === 'running' ? this.#monitor.sink : null;
  }

  get micLive() {
    return this.#micStream?.getAudioTracks()[0].readyState === 'live';
  }

  async setMic(deviceId, noiseSuppression) {
    const key = deviceId && `${deviceId}|${noiseSuppression}`;
    if (key === this.#micKey && (key === null || this.micLive)) return;
    this.#closeMic();
    if (!deviceId) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: { exact: deviceId },
        channelCount: { ideal: 1 },
        echoCancellation: false,
        autoGainControl: false,
        noiseSuppression,
      },
    });
    stream.getAudioTracks()[0].addEventListener('ended', () => this.#fault());
    this.#micStream = stream;
    this.#micKey = key;
    this.#connectMic();
  }

  #connectMic() {
    if (!this.#micStream) return;
    this.#micNode = new MediaStreamAudioSourceNode(this.#air.context, { mediaStream: this.#micStream });
    this.#micNode.connect(this.#air.mic);
  }

  #closeMic() {
    this.#micNode?.disconnect();
    this.#micStream?.getTracks().forEach((track) => track.stop());
    this.#micNode = null;
    this.#micStream = null;
    this.#micKey = null;
  }

  setVolumes({ mic, sounds, monitor, muted }) {
    this.#volumes = { mic, sounds, monitor };
    this.#muted = muted;
    smooth(this.#air.mic.gain, muted ? 0 : mic, this.#air.context);
    smooth(this.#air.sounds.gain, sounds, this.#air.context);
    smooth(this.#monitor.sounds.gain, monitor, this.#monitor.context);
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
    return this.#monitor.context.decodeAudioData(bytes);
  }

  play(id, buffer, { volume = 1, onlyMonitor = false, offset = 0, duration = buffer.duration } = {}) {
    this.stop(id);
    const start = (branch) => startSource(branch.context, branch.sounds, buffer, volume, offset, duration);
    const outputs = onlyMonitor ? [start(this.#monitor)] : [start(this.#monitor), start(this.#air)];
    const voice = { outputs, onlyMonitor, duration, startedAt: performance.now() };
    this.#voices.set(id, voice);
    outputs.at(-1).source.addEventListener('ended', () => {
      if (this.#voices.get(id) !== voice) return;
      this.#voices.delete(id);
      this.#announceVoices();
    });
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
    if (!airStuck && !monitorStuck) return;
    this.stopAll();
    if (airStuck) {
      this.#micNode?.disconnect();
      this.#air.context.close().catch(() => {});
      this.#openAir();
      this.#connectMic();
    }
    if (monitorStuck) {
      this.#monitor.context.close().catch(() => {});
      this.#openMonitor();
    }
    this.#fault();
  }
}
