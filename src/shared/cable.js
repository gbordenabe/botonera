// Reconoce cables virtuales y clasifica los dispositivos de audio del sistema.

// Voicemeeter también es de VB-Audio, pero es un mezclador: lo que recibe suele salir por los parlantes.
const CABLE = /VB-Audio ([\w-]+ )?Cable|\bCABLE(-[A-D])? (Input|Output|In\b)|\bVB-Cable\b|BlackHole|Virtual Audio Cable/i;
const GENERIC_IDS = new Set(['default', 'communications']);

const CABLES = {
  win32: { name: 'VB-CABLE', url: 'https://vb-audio.com/Cable/', input: 'CABLE Input', output: 'CABLE Output' },
  // En su página, la descarga gratis está detrás de un Discord: la guía lleva directo al instalador.
  darwin: { name: 'BlackHole', url: 'https://github.com/gbordenabe/botonera#instalar-blackhole', input: 'BlackHole 2ch', output: 'BlackHole 2ch' },
};

export const cableInfo = (platform) => CABLES[platform] ?? CABLES.win32;

export const isCableLabel = (label) => CABLE.test(label);

const withoutRole = (label) => label.replace(/^[^-(]+ - /, '');
// Windows antepone "2- " al nombre cuando el mismo aparato se enchufa en otro puerto.
const withoutPort = (label) => label.replace(/\((\d+)- /, '(');

const driverName = (label) => /\((.+)\)$/.exec(label)?.[1] ?? label;

/**
 * Id de la entrada por donde sale lo que se manda al cable. En Mac las dos puntas se llaman igual.
 * En Windows comparten el nombre del controlador.
 */
function otherEnd(cable, inputs) {
  const match = inputs.find((d) => isCableLabel(d.label) && d.label === cable.label)
    ?? inputs.find((d) => isCableLabel(d.label) && driverName(d.label) === driverName(cable.label));
  return match?.deviceId ?? null;
}

export function classifyDevices(devices) {
  const outputs = devices.filter((d) => d.kind === 'audiooutput');
  const inputs = devices.filter((d) => d.kind === 'audioinput');
  const concrete = (list) => list.filter((d) => !GENERIC_IDS.has(d.deviceId));
  const mics = concrete(inputs).filter((d) => !isCableLabel(d.label));
  const defaultInput = inputs.find((d) => d.deviceId === 'default');
  const defaultOutput = outputs.find((d) => d.deviceId === 'default');
  return {
    mics,
    cables: concrete(outputs)
      .filter((d) => isCableLabel(d.label))
      .map(({ deviceId, label }) => ({ deviceId, label, otherEnd: otherEnd({ label }, concrete(inputs)) })),
    monitors: concrete(outputs).filter((d) => !isCableLabel(d.label)),
    defaultMic: mics.find((d) => defaultInput && d.label === withoutRole(defaultInput.label)) ?? null,
    defaultOutputIsCable: Boolean(defaultOutput && isCableLabel(defaultOutput.label)),
  };
}

export function preferredCable(cables) {
  return cables.find((d) => /^CABLE Input/i.test(d.label)) ?? cables[0] ?? null;
}

/** Busca un dispositivo guardado aunque Windows le haya cambiado el id o el nombre. */
export function findDevice(saved, list) {
  if (!saved) return null;
  const exact = list.find((d) => d.deviceId === saved.id) ?? list.find((d) => d.label === saved.label);
  if (exact) return exact;
  const similar = list.filter((d) => withoutPort(d.label) === withoutPort(saved.label));
  return similar.length === 1 ? similar[0] : null;
}
