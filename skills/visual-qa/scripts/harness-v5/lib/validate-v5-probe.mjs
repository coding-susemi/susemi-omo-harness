import { randomInt } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { HarnessError } from './io.mjs';

const colors = { red: 0xff0000, green: 0x00a000, blue: 0x0000ff };
const shapes = {
  circle: (x, y) => x * x + y * y <= 324,
  square: () => true,
  triangle: (x, y) => 2 * Math.abs(x) <= y + 18,
};
const symbols = Object.keys(colors).flatMap(color => Object.keys(shapes).map(shape => `${color}-${shape}`));
const side = 128;
const stride = 1 + 3 * side;

function chunk(type, payload) {
  const bytes = Buffer.alloc(payload.length + 12);
  bytes.writeUInt32BE(payload.length);
  bytes.write(type, 4, 'ascii');
  payload.copy(bytes, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
  return bytes;
}

// One canonical RGB raster; no ancillary chunks, text, filenames or labels.
function render(cells) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(side);
  header.writeUInt32BE(side, 4);
  header[8] = 8;
  header[9] = 2;
  const raw = Buffer.alloc(stride * side, 255);
  for (let row = 0; row < side; row++) raw[row * stride] = 0;
  cells.forEach((symbol, i) => {
    if (symbol === '_') return;
    const [color, shape] = symbol.split('-');
    const cx = 32 + (i % 2) * 64;
    const cy = 32 + Math.floor(i / 2) * 64;
    for (let y = -18; y <= 18; y++) {
      for (let x = -18; x <= 18; x++) {
        if (shapes[shape](x, y)) raw.writeUIntBE(colors[color], (cy + y) * stride + 1 + 3 * (cx + x), 3);
      }
    }
  });
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
}

// Draw without replacement for the complete presealed batch (including retries).
export function issueProbes(n) {
  if (!Number.isInteger(n) || n < 1 || n > 20) throw new HarnessError('PROBE_COUNT', 'Expected 1..20 probes');
  const pool = Array.from({ length: 4 * symbols.length ** 3 }, (_, i) => i);
  return Array.from({ length: n }, () => {
    const [draw] = pool.splice(randomInt(pool.length), 1);
    const cells = [0, 1, 2].map(i => symbols[Math.floor(draw / symbols.length ** i) % symbols.length]);
    cells.splice(Math.floor(draw / symbols.length ** 3), 0, '_');
    return render(cells);
  });
}

export function probeMatches(encoded, answer) {
  if (typeof answer !== 'string' || answer.length > 64) return false;
  const cells = answer.split(',');
  return cells.length === 4 && cells.filter(cell => cell === '_').length === 1 &&
    cells.every(cell => cell === '_' || symbols.includes(cell)) && render(cells) === encoded;
}
