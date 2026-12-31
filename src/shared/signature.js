const ascii = (bytes, at, text) => [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0));

/** Como graba la app. También sirve para video, así que no está entre los formatos de los sonidos. */
export const isWebm = (bytes) => [0x1a, 0x45, 0xdf, 0xa3].every((byte, i) => bytes[i] === byte);

/** Reconoce el formato por los primeros bytes. La extensión del archivo puede mentir. */
export function detectFormat(bytes) {
  if (ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WAVE')) return 'wav';
  if (ascii(bytes, 0, 'OggS')) return 'ogg';
  if (ascii(bytes, 0, 'fLaC')) return 'flac';
  if (ascii(bytes, 4, 'ftyp')) return 'm4a';
  if (ascii(bytes, 0, 'ID3')) return 'mp3';
  const isMpegFrame = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x06) !== 0;
  return isMpegFrame ? 'mp3' : null;
}
