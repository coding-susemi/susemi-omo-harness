import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { HarnessError, sha256Buffer } from './io.mjs';
import { assertAllowedPath, normalizePosix } from './paths.mjs';

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

export function createSyntheticPng(spec) {
  const width = spec?.width ?? 4;
  const height = spec?.height ?? 4;
  const r = spec?.r ?? 24;
  const g = spec?.g ?? 120;
  const b = spec?.b ?? 220;
  const a = spec?.a ?? 255;
  const rowBytes = width * 4;
  const raw = Buffer.alloc(height * (rowBytes + 1));
  for (let y = 0; y < height; y += 1) {
    const start = y * (rowBytes + 1);
    raw[start] = 0;
    for (let x = 0; x < width; x += 1) {
      const idx = start + 1 + x * 4;
      raw[idx] = (r + x) & 0xff;
      raw[idx + 1] = (g + y) & 0xff;
      raw[idx + 2] = b & 0xff;
      raw[idx + 3] = a & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([PNG_SIG, pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))]);
}

export function assertValidPngBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) {
    throw new HarnessError('INVALID_PNG_SIGNATURE', 'PNG payload failed signature validation');
  }
  if (buf.subarray(12, 16).toString('ascii') !== 'IHDR') {
    throw new HarnessError('INVALID_PNG_IHDR', 'PNG payload missing IHDR chunk');
  }
}

export function withStoreLock(storeRoot, fn) {
  assertAllowedPath(storeRoot);
  fs.mkdirSync(storeRoot, { recursive: true });
  const lockPath = path.join(storeRoot, '.writer.lock');
  let fd;
  try {
    fd = fs.openSync(lockPath, 'wx');
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'EEXIST') {
      throw new HarnessError('STORE_LOCK_BUSY', `Single-writer lock already held: ${normalizePosix(lockPath)}`);
    }
    throw err;
  }
  try {
    const payload = JSON.stringify({ pid: process.pid, acquired_at_utc: new Date().toISOString() });
    fs.writeFileSync(fd, payload, 'utf8');
    return fn();
  } finally {
    fs.closeSync(fd);
    fs.rmSync(lockPath, { force: true });
  }
}

export function appendJsonlLine(filePath, record) {
  assertAllowedPath(filePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const line = `${JSON.stringify(record)}\n`;
  fs.appendFileSync(filePath, line, 'utf8');
  return Object.freeze({ bytes: Buffer.byteLength(line, 'utf8'), sha256: crypto.createHash('sha256').update(line, 'utf8').digest('hex') });
}

export function readJsonlRecords(filePath) {
  assertAllowedPath(filePath);
  if (!fs.existsSync(filePath)) return Object.freeze([]);
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  if (!raw) return Object.freeze([]);
  return Object.freeze(raw.split(/\r?\n/).map((line, idx) => {
    try {
      return JSON.parse(line);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new HarnessError('CORRUPT_JSONL', `Invalid JSONL at ${normalizePosix(filePath)}:${idx + 1}: ${msg}`);
    }
  }));
}

export function storeVerifiedPng(params) {
  const { storeRoot, pngBuffer, metadata } = params;
  if (!metadata || metadata.authorized !== true || metadata.deidentified !== true) {
    throw new HarnessError('PNG_UNAUTHORIZED_OR_IDENTIFIED', 'Only authorized and de-identified PNGs may be stored');
  }
  assertValidPngBuffer(pngBuffer);
  const sha256 = sha256Buffer(pngBuffer);
  if (metadata.expected_sha256 && metadata.expected_sha256 !== sha256) {
    throw new HarnessError('PNG_SHA256_MISMATCH', `Expected ${metadata.expected_sha256}, got ${sha256}`);
  }
  const pngDir = path.join(storeRoot, 'png');
  fs.mkdirSync(pngDir, { recursive: true });
  const pngPath = path.join(pngDir, `${sha256}.png`);
  let newlyStored = false;
  if (fs.existsSync(pngPath)) {
    const existingSha = sha256Buffer(fs.readFileSync(pngPath));
    if (existingSha !== sha256) {
      throw new HarnessError('PNG_CORRUPT_EXISTING', `Stored PNG digest mismatch at ${normalizePosix(pngPath)}`);
    }
  } else {
    fs.writeFileSync(pngPath, pngBuffer);
    newlyStored = true;
  }
  const manifestPath = path.join(storeRoot, 'png-manifest.jsonl');
  const existingManifest = readJsonlRecords(manifestPath);
  const alreadyLogged = existingManifest.some((row) => row.image_sha256 === sha256);
  const entry = Object.freeze({
    schema: 'harness-v5-png-manifest-v1',
    image_sha256: sha256,
    bytes: pngBuffer.length,
    width: pngBuffer.readUInt32BE(16),
    height: pngBuffer.readUInt32BE(20),
    stored_rel_path: `png/${sha256}.png`,
    authorized: true,
    deidentified: true,
    origin: metadata.origin ?? 'synthetic',
    recorded_at_utc: metadata.recorded_at_utc ?? new Date().toISOString(),
  });
  if (!alreadyLogged) {
    appendJsonlLine(manifestPath, entry);
  }
  return Object.freeze({ ...entry, png_path: normalizePosix(pngPath), newly_stored: newlyStored });
}
