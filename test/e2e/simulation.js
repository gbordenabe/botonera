// Dispositivos de mentira para probar la app sin tocar el cable ni el micrófono reales.
import { chooseDevice, launch, newProfile } from './helpers.js';

/** Corre en la página antes que la app: permite enchufar y desenchufar dispositivos de mentira. */
export function simulate() {
  const devices = navigator.mediaDevices;
  const enumerate = devices.enumerateDevices.bind(devices);
  const getUserMedia = devices.getUserMedia.bind(devices);
  const contexts = [];
  const world = new AudioContext({ sampleRate: 48000, sinkId: { type: 'none' } });
  const taps = new Map();
  window.AudioContext = class extends AudioContext {
    constructor(options) {
      super(options);
      contexts.push(this);
      taps.set(this, new MediaStreamAudioDestinationNode(this));
    }
  };
  // La otra punta del cable: lo que un contexto manda a su salida se puede escuchar por acá.
  const { connect } = AudioNode.prototype;
  AudioNode.prototype.connect = function patched(target, ...rest) {
    if (target instanceof AudioDestinationNode && taps.has(this.context)) connect.call(this, taps.get(this.context));
    return connect.call(this, target, ...rest);
  };

  // Salida que tenía cada contexto al cargar su primer módulo: en ese momento Chromium la reabre.
  const firstLoads = [];
  const { addModule } = AudioWorklet.prototype;
  AudioWorklet.prototype.addModule = function patched(...args) {
    const context = contexts.find((candidate) => candidate.audioWorklet === this);
    if (!firstLoads.some((load) => load.context === context)) firstLoads.push({ context, sink: context.sinkId });
    return addModule.apply(this, args);
  };
  const worklets = [];
  window.AudioWorkletNode = class extends AudioWorkletNode {
    constructor(...args) {
      super(...args);
      worklets.push(this);
      this.port.addEventListener('message', ({ data }) => {
        if (data.type === 'ready') this.ready = true;
      });
    }
  };

  // Lo que entra por el micrófono: un tono, o lo que ponga la prueba con speak().
  const mouth = new GainNode(world);
  let speaking = new OscillatorNode(world, { frequency: 200 });
  connect.call(speaking, mouth);
  speaking.start();

  const findCable = async () => (await devices.enumerateDevices()).find((device) => /^CABLE Input/.test(device.label));
  const airContext = async () => {
    const { deviceId } = await findCable();
    return contexts.find((context) => context.state !== 'closed' && context.sinkId === deviceId);
  };

  devices.getUserMedia = async (constraints) => {
    if (window.simulation.micDenied) throw new DOMException('Sin permiso', 'NotAllowedError');
    if (window.simulation.micTaken) throw new DOMException('Ocupado', 'NotReadableError');
    if (constraints.audio?.deviceId?.exact !== 'salida-cable') {
      // Se abre el micrófono real, pero la voz es de mentira: el de verdad puede estar silenciado.
      await new Promise((resolve) => setTimeout(resolve, window.simulation.micDelayMs));
      const real = await getUserMedia(constraints);
      real.getTracks().forEach((track) => track.stop());
      window.simulation.micOpened += 1;
      const mic = new MediaStreamAudioDestinationNode(world);
      connect.call(mouth, mic);
      return mic.stream;
    }
    const air = await airContext();
    const heard = new MediaStreamAudioDestinationNode(world);
    if (air && !window.simulation.taken) connect.call(new MediaStreamAudioSourceNode(world, { mediaStream: taps.get(air).stream }), heard);
    if (window.simulation.noise) {
      // Ruido de banda ancha que pasa de casi nada a fuerte cada 0,3 s: como música con platillos.
      const buffer = new AudioBuffer({ length: 57600, sampleRate: 48000 });
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i += 1) samples[i] = (Math.random() - 0.5) * (i % 28800 < 14400 ? 0.002 : 0.2);
      const music = new AudioBufferSourceNode(world, { buffer, loop: true });
      connect.call(music, heard);
      music.start();
    }
    return heard.stream;
  };

  window.simulation = {
    world,
    contexts,
    worklets,
    firstLoads,
    cable: false,
    taken: false,
    noise: false,
    micTaken: false,
    micDenied: false,
    micOut: false,
    // Lo que tarda en abrirse, como uno Bluetooth.
    micDelayMs: 0,
    micOpened: 0,
    defaultIsCable: false,
    set(changes) {
      Object.assign(this, changes);
      devices.dispatchEvent(new Event('devicechange'));
    },
    /** Reemplaza lo que entra por el micrófono. Se repite hasta el próximo cambio. */
    speak(samples) {
      const buffer = new AudioBuffer({ length: samples.length, sampleRate: 48000 });
      buffer.copyToChannel(samples, 0);
      speaking.disconnect();
      speaking = new AudioBufferSourceNode(world, { buffer, loop: true });
      connect.call(speaking, mouth);
      speaking.start();
    },
    /** Graba lo que sale por el cable y devuelve su nivel medio en dB. */
    async listen(seconds) {
      // MediaRecorder no depende de este hilo: leer un analizador cada tanto daba niveles al azar.
      const context = await airContext();
      const since = context.currentTime;
      const recorder = new MediaRecorder(taps.get(context).stream, { audioBitsPerSecond: 256000 });
      const stopped = new Promise((resolve) => {
        recorder.ondataavailable = ({ data }) => resolve(data);
      });
      recorder.start();
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
      recorder.stop();
      const bytes = await (await stopped).arrayBuffer();
      const size = bytes.byteLength;
      const recorded = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(bytes).catch(async (error) => {
        const same = await airContext() === context;
        throw new Error(`No se grabó bien (${size} bytes). El audio avanzó ${(context.currentTime - since).toFixed(2)} s `
          + `de ${seconds}, está ${context.state} y ${same ? 'es el mismo' : 'la app lo rearmó'}. ${error.message}`);
      });
      const samples = recorded.getChannelData(0);
      return 10 * Math.log10(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length + 1e-12);
    },
  };

  devices.enumerateDevices = async () => {
    const { cable, micOut, defaultIsCable } = window.simulation;
    const label = 'CABLE Input (VB-Audio Virtual Cable)';
    // Hace de cable una salida sin parlantes: el micrófono no se escucha en la pieza. En Windows es
    // la digital. En Mac no hay, y se usa el cable real: no tiene que haber una llamada en curso.
    const mute = ({ kind, label: name }) => kind === 'audiooutput' && /Digital Output|^BlackHole 2ch/i.test(name);
    const real = (await enumerate())
      .map(({ kind, deviceId, label: name }) => ({ kind, deviceId, label: name }))
      // Si el cable real quedó por defecto en esta computadora, las pruebas no se tienen que enterar.
      .map((device) => (['default', 'communications'].includes(device.deviceId)
        ? { ...device, label: device.label.replace(/ - .*(VB-Audio|VB-Cable|BlackHole).*/i, ' - Dispositivo común') } : device))
      .filter((device) => mute(device) || !/VB-Audio|VB-Cable|BlackHole/i.test(device.label));
    const list = real
      .map((device) => (mute(device) ? { ...device, label } : device))
      .map((device) => (defaultIsCable && device.kind === 'audiooutput' && device.deviceId === 'default'
        ? { ...device, label: `Default - ${label}` } : device));
    if (cable) list.push({ kind: 'audioinput', deviceId: 'salida-cable', label: 'CABLE Output (VB-Audio Virtual Cable)' });
    return list.filter((device) => (cable || device.label !== label) && !(micOut && device.kind === 'audioinput'));
  };
}

export const change = (page, changes) => page.evaluate((value) => window.simulation.set(value), changes);

export const waitStatus = (page, text) => page.waitForFunction(
  (expected) => document.querySelector('#status').textContent.includes(expected), text, { timeout: 8000 },
);

export const lit = (page) => page.locator('#sign.lit').count();
export const notices = async (page) => (await page.locator('.notice p').allTextContents()).join(' | ');

/** Pone el cable en automático recién con la simulación andando: así nunca se abre el real. */
export async function launchSimulated(t, settings) {
  const profile = newProfile(t, settings);
  const session = await launch(t, profile, { init: simulate });
  await chooseDevice(session.page, '#cable-select', '');
  await waitStatus(session.page, 'falta el cable');
  return { ...session, profile };
}

/** Como launchSimulated, pero saltea la prueba si no hay una salida que pueda hacer de cable. */
export async function start(t, settings) {
  const session = await launchSimulated(t, settings);
  const hasDigital = await session.page.evaluate(async () => {
    window.simulation.cable = true;
    const list = await navigator.mediaDevices.enumerateDevices();
    window.simulation.cable = false;
    const digital = list.find((device) => device.kind === 'audiooutput' && device.label.startsWith('CABLE Input'));
    // El micrófono de mentira va con el reloj de una placa, como uno real. Sin salida usa un
    // temporizador que Windows vuelve impreciso con la ventana minimizada, y pierde pedazos.
    if (digital) await window.simulation.world.setSinkId(digital.deviceId);
    return Boolean(digital);
  });
  if (!hasDigital) t.skip('Esta computadora no tiene una salida muda para hacer de cable');
  return { ...session, hasDigital };
}
