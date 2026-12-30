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

const YOUTUBE = /^((www|m|music)\.)?youtube(-nocookie)?\.com$/;

function youtubeId(link) {
  const { hostname, pathname, searchParams } = new URL(link);
  const [, first, second] = pathname.split('/');
  let id = null;
  if (hostname === 'youtu.be') id = first;
  else if (YOUTUBE.test(hostname)) id = first === 'watch' ? searchParams.get('v') : second;
  const isVideo = hostname === 'youtu.be' || ['watch', 'shorts', 'live', 'embed'].includes(first);
  return isVideo && /^[\w-]{11}$/.test(id ?? '') ? id : null;
}

/** Con qué se reconoce el video de ese link, esté como esté escrito, o null si solo lo sabe la página. */
export function videoIn(link) {
  const id = youtubeId(link);
  return id && `youtube:${id}`;
}

/** El momento que trae el link de un video de YouTube, en segundos, o null. */
export function momentIn(link) {
  if (!youtubeId(link)) return null;
  const { searchParams, hash } = new URL(link);
  const text = searchParams.get('t') ?? searchParams.get('start') ?? new URLSearchParams(hash.slice(1)).get('t') ?? '';
  const match = /^(?=\d)(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(text);
  if (!match) return null;
  const [hours, minutes, seconds] = match.slice(1).map((part) => Number(part ?? 0));
  return hours * 3600 + minutes * 60 + seconds;
}
