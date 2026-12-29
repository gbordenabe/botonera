import { classifyDevices, findDevice, preferredCable } from '../shared/cable.js';

export const NO_CABLE = 'none';
/** Lo que se guarda como cable elegido cuando la salida está apagada. */
export const CABLE_OFF = { id: NO_CABLE, label: '' };
export const isCableOff = (settings) => settings.cable?.id === NO_CABLE;
const HEALTH_MS = 2000;
// Chromium tarda 5 s en olvidar una apertura fallida: antes de eso, reintentar no sirve.
const RETRY_MS = 8000;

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
  #retryAt = Infinity;

  constructor({ engine, getSettings, onStatus }) {
    this.#engine = engine;
    this.#getSettings = getSettings;
    this.#onStatus = onStatus;
    navigator.mediaDevices.addEventListener('devicechange', () => {
      // Con cada cambio Chromium rearma sus salidas y podría pasar la del cable a los parlantes.
      engine.closeAir();
      this.refresh();
    });
    engine.addEventListener('fault', () => {
      // Si falla en medio de una actualización se espera un poco, para no reintentar sin pausa.
      if (this.#running) setTimeout(() => this.refresh(), HEALTH_MS);
      else this.refresh();
    });
    window.addEventListener('focus', () => this.refresh());
    setInterval(() => {
      if (this.#running) return;
      engine.checkHealth();
      // Cuando otro programa suelta un dispositivo no hay ningún evento que lo avise.
      if (performance.now() >= this.#retryAt) this.refresh();
    }, HEALTH_MS);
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

    const cableOff = isCableOff(settings);
    const chosenCable = settings.cable ? findDevice(settings.cable, cables) : preferredCable(cables);
    const cable = cableOff ? null : chosenCable;
    const mic = settings.mic ? findDevice(settings.mic, mics) : defaultMic ?? mics[0] ?? null;
    const monitor = settings.monitor ? findDevice(settings.monitor, monitors) : null;
    const useDefaultMonitor = !settings.monitor && !defaultOutputIsCable && monitors.length > 0;

    const attempt = (promise) => promise.then(() => null, (error) => error);
    const [airError, monitorError, micError] = await Promise.all([
      attempt(this.#engine.setAirSink(cable?.deviceId ?? null, cable?.otherEnd)),
      attempt(this.#engine.setMonitorSink(monitor?.deviceId ?? (useDefaultMonitor ? '' : null))),
      attempt(this.#engine.setMic(mic?.deviceId ?? null, settings.noiseSuppression)),
    ]);
    this.#retryAt = airError || monitorError || micError ? performance.now() + RETRY_MS : Infinity;

    // Algo cambió en el medio: lo que se sabe hasta acá ya no vale.
    if (this.#again) return;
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
