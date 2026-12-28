import { classifyDevices, findDevice, preferredCable } from '../shared/cable.js';

export const NO_CABLE = 'none';

/**
 * Elige qué dispositivo usa cada rama y los reasigna cuando cambian.
 * Una rama sin dispositivo queda muda: nunca se reemplaza por otra salida.
 */
export class DeviceManager {
  #engine;
  #getSettings;
  #onStatus;
  #running = null;
  #again = false;

  constructor({ engine, getSettings, onStatus }) {
    this.#engine = engine;
    this.#getSettings = getSettings;
    this.#onStatus = onStatus;
    navigator.mediaDevices.addEventListener('devicechange', () => this.refresh());
    engine.addEventListener('fault', () => this.refresh());
    window.addEventListener('focus', () => this.refresh());
    setInterval(() => engine.checkHealth(), 2000);
  }

  /** Si ya hay una actualización en curso, al terminar se hace otra con los datos nuevos. */
  refresh() {
    if (this.#running) {
      this.#again = true;
      return this.#running;
    }
    this.#running = (async () => {
      do {
        this.#again = false;
        await this.#update();
      } while (this.#again);
    })().finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  async #update() {
    const settings = this.#getSettings();
    const devices = classifyDevices(await navigator.mediaDevices.enumerateDevices());
    const { mics, cables, monitors, defaultMic, defaultOutputIsCable } = devices;

    const cableOff = settings.cable?.id === NO_CABLE;
    const chosenCable = settings.cable ? findDevice(settings.cable, cables) : preferredCable(cables);
    const cable = cableOff ? null : chosenCable;
    const mic = settings.mic ? findDevice(settings.mic, mics) : defaultMic ?? mics[0] ?? null;
    const monitor = settings.monitor ? findDevice(settings.monitor, monitors) : null;
    const useDefaultMonitor = !settings.monitor && !defaultOutputIsCable && monitors.length > 0;

    const attempt = (promise) => promise.then(() => null, (error) => error);
    const [airError, monitorError, micError] = await Promise.all([
      attempt(this.#engine.setAirSink(cable?.deviceId ?? null)),
      attempt(this.#engine.setMonitorSink(monitor?.deviceId ?? (useDefaultMonitor ? '' : null))),
      attempt(this.#engine.setMic(mic?.deviceId ?? null, settings.noiseSuppression)),
    ]);

    this.#onStatus({
      mics,
      cables,
      monitors,
      cable,
      cableOff,
      mic,
      monitor,
      defaultOutputIsCable,
      airReady: Boolean(cable) && !airError,
      monitorReady: Boolean(monitor || useDefaultMonitor) && !monitorError,
      micReady: Boolean(mic) && !micError,
      micDenied: micError?.name === 'NotAllowedError',
    });
  }
}
