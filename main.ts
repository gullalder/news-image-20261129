import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';

// The submitted artwork is local; runtime needs only Node's standard library.
const artwork = readFileSync(new URL('./entry.png', import.meta.url));
const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
if (!artwork.subarray(0, 8).equals(signature)) throw new Error('Expected PNG artwork');
if (artwork.length > 1048576) throw new Error('Artwork exceeds 1 MiB');
if (artwork.toString('ascii', 12, 16) !== 'IHDR' || artwork.readUInt32BE(16) !== 1024 || artwork.readUInt32BE(20) !== 1024) {
  throw new Error('Artwork must be exactly 1024 by 1024');
}
// Verify chunk boundaries and checksums, then decode the compressed pixel stream.
function checksum(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
let cursor = 8;
let finished = false;
const compressed: Buffer[] = [];
while (cursor < artwork.length) {
  if (cursor + 12 > artwork.length) throw new Error('Truncated PNG chunk');
  const length = artwork.readUInt32BE(cursor);
  const end = cursor + 12 + length;
  if (end > artwork.length) throw new Error('Incomplete PNG payload');
  const kind = artwork.toString('ascii', cursor + 4, cursor + 8);
  if (checksum(artwork.subarray(cursor + 4, end - 4)) !== artwork.readUInt32BE(end - 4)) {
    throw new Error('PNG checksum mismatch');
  }
  if (kind === 'IDAT') compressed.push(artwork.subarray(cursor + 8, end - 4));
  cursor = end;
  if (kind === 'IEND') {
    if (length !== 0 || cursor !== artwork.length) throw new Error('Invalid PNG ending');
    finished = true;
    break;
  }
}
if (!finished || compressed.length === 0) throw new Error('Missing PNG image data or ending');
const channels = new Map([[2, 3], [6, 4]]).get(artwork[25]);
if (artwork[24] !== 8 || !channels || artwork[26] !== 0 || artwork[27] !== 0 || artwork[28] !== 0) {
  throw new Error('Expected noninterlaced eight-bit RGB or RGBA artwork');
}
const stride = 1024 * channels + 1;
const pixels = inflateSync(Buffer.concat(compressed), { maxOutputLength: stride * 1024 });
if (pixels.length !== stride * 1024) throw new Error('Incorrect PNG scanline count');
for (let row = 0; row < 1024; row++) {
  if (pixels[row * stride] > 4) throw new Error('Invalid PNG row filter');
}
const destination = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
mkdirSync(destination, { recursive: true });
writeFileSync(resolve(destination, 'entry.png'), artwork);
