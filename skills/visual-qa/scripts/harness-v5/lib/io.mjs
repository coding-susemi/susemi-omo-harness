import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assertAllowedPath, normalizePosix } from './paths.mjs';

export class HarnessError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = 'HarnessError';
    this.code = code;
    this.details = details;
  }
}

export function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function sha256String(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

export function readFileBytesSafe(filePath) {
  assertAllowedPath(filePath);
  return fs.readFileSync(filePath);
}

export function sha256File(filePath) {
  const buf = readFileBytesSafe(filePath);
  return Object.freeze({ bytes: buf.length, sha256: sha256Buffer(buf) });
}

export function readJsonFile(filePath) {
  const buf = readFileBytesSafe(filePath);
  const data = JSON.parse(buf.toString('utf8'));
  return Object.freeze({ data, bytes: buf.length, sha256: sha256Buffer(buf) });
}

export function writeTextAtomic(filePath, text) {
  assertAllowedPath(filePath);
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, text, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function writeJsonAtomic(filePath, value) {
  writeTextAtomic(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

export function extractMarkdownLinks(text) {
  const links = [];
  const re = /\[([^\]]*)\]\(([^)]+)\)/g;
  let match = re.exec(text);
  while (match !== null) {
    const target = match[2].trim();
    let kind = 'relative';
    if (/^https?:\/\//i.test(target)) kind = 'external-url';
    else if (target.startsWith('#')) kind = 'anchor';
    else if (target.includes('/memory/agents/') || target.includes('memory/agents/')) kind = 'refused-memory-link';
    links.push(Object.freeze({ text: match[1], target, kind }));
    match = re.exec(text);
  }
  return Object.freeze(links);
}

export function statMarkdownFile(filePath, slotMeta) {
  assertAllowedPath(filePath);
  if (!fs.existsSync(filePath)) {
    return Object.freeze({
      ...slotMeta,
      path: normalizePosix(filePath),
      exists: false,
      bytes: 0,
      sha256: null,
      lines: 0,
      crlf: false,
      links: Object.freeze([]),
    });
  }
  const buf = fs.readFileSync(filePath);
  const text = buf.toString('utf8');
  const crlf = text.includes('\r\n');
  const lines = text.length === 0 ? 0 : text.split(/\r?\n/).length;
  return Object.freeze({
    ...slotMeta,
    path: normalizePosix(filePath),
    exists: true,
    bytes: buf.length,
    sha256: sha256Buffer(buf),
    lines,
    crlf,
    links: extractMarkdownLinks(text),
  });
}

export function listDirEntries(dirPath) {
  assertAllowedPath(dirPath);
  if (!fs.existsSync(dirPath)) {
    return Object.freeze({ exists: false, entries: Object.freeze([]) });
  }
  const entries = fs
    .readdirSync(dirPath, { withFileTypes: true })
    .map((ent) =>
      Object.freeze({
        name: ent.name,
        type: ent.isDirectory() ? 'dir' : ent.isFile() ? 'file' : ent.isSymbolicLink() ? 'symlink' : 'other',
      }),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  return Object.freeze({ exists: true, entries: Object.freeze(entries) });
}

export function walkFilesRelative(dirPath, baseDir = dirPath) {
  assertAllowedPath(dirPath);
  if (!fs.existsSync(dirPath)) return [];
  const results = [];
  for (const ent of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, ent.name);
    if (ent.isDirectory()) {
      results.push(...walkFilesRelative(full, baseDir));
    } else if (ent.isFile()) {
      results.push(path.relative(baseDir, full).replace(/\\/g, '/'));
    }
  }
  return results.sort();
}
