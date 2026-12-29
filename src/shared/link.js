import { MAX_LINK_LENGTH } from './limits.js';

/** El link que hay en `text`, completo, o null si no es uno. Vale sin el https:// de adelante. */
export function toLink(text) {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > MAX_LINK_LENGTH || /\s/.test(trimmed)) return null;
  const full = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  if (!URL.canParse(full)) return null;
  const { hostname, username, password, port } = new URL(full);
  // «hola» y «C:\video.mp4» también se pueden leer como direcciones.
  if (!/^[^.]+(\.[^.]+)+$/.test(hostname) || username || password || port) return null;
  return full;
}
