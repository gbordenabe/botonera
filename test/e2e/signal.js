// Análisis de grabaciones para la prueba con el cable real.

/** Amplitud de una frecuencia puntual (algoritmo de Goertzel). */
export function toneLevel(samples, frequency, sampleRate) {
  const factor = 2 * Math.cos((2 * Math.PI * frequency) / sampleRate);
  let previous = 0;
  let last = 0;
  for (const sample of samples) [previous, last] = [last, sample + factor * last - previous];
  return (2 * Math.sqrt(previous ** 2 + last ** 2 - factor * previous * last)) / samples.length;
}

/**
 * Parecido entre dos grabaciones simultáneas de la misma fuente, de 0 a 1, probando demoras de
 * hasta `maxLag` muestras para cada lado.
 */
export function similarity(a, b, maxLag) {
  const length = Math.min(a.length, b.length) - 2 * maxLag;
  const window = a.subarray(maxLag, maxLag + length);
  const energy = (samples) => Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0));
  let best = 0;
  for (let lag = 0; lag <= 2 * maxLag; lag += 1) {
    const other = b.subarray(lag, lag + length);
    let dot = 0;
    for (let i = 0; i < length; i += 1) dot += window[i] * other[i];
    best = Math.max(best, Math.abs(dot) / (energy(window) * energy(other) || 1));
  }
  return best;
}
