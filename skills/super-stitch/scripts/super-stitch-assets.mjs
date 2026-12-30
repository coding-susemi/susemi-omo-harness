#!/usr/bin/env node
// Ideas adapted from google-gemini/demolab and google-labs-code/stitch-skills
// (Apache-2.0); independent implementation, zero vendored code.
/**
 * super-stitch-assets.mjs
 *
 * Helper CLI for the Super-Stitch (Option A) hybrid UI design pipeline.
 * Routes Nano Banana 3 (`gflow 0.124.0`) asset commands (`t2i`, `layers`, `svg`,
 * `upscale`, `credits`) through `gflow-auto-reauth.mjs`, inspects produced
 * PNG/JPEG/WebP/SVG artifacts (dimensions, SHA-256, PNG RGBA alpha channel &
 * actual transparent pixel ratios, SVG vector element counts), and writes a
 * machine-readable `super-stitch-manifest.json`.
 *
 * Zero external dependencies (Node ESM built-ins only).
 * Never logs or writes secret environment variables.
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { throws } from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);

export const DEFAULT_REAUTH_SCRIPT =
  process.env.SUPER_STITCH_REAUTH_SCRIPT ||
  `${(process.env.USERPROFILE || process.env.HOME || "").replace(/\\/g, "/")}/.omo-stable-500/home/.omo/agent/skills/gflow-cli/gflow-auto-reauth.mjs`;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ASSET_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".svg"]);
const MANIFEST_NAME = "super-stitch-manifest.json";

const USAGE = `super-stitch-assets.mjs — Nano Banana 3 (gflow 0.124.0) asset & manifest helper

USAGE
  node super-stitch-assets.mjs <command> [options]

COMMANDS
  t2i <prompt>         Generate concept image(s) via gflow image t2i (default --model nano3 --aspect 9:16)
  layers <source>      Split local image or Flow media UUID into aligned background + transparent RGBA PNGs (0 Veo credits)
  svg <prompt>         Generate layered SVG (vector text/groups + RGBA rasters) via gflow image svg (0 Veo credits)
  upscale <mediaId>    Upscale a Flow-generated image to 2k, 4k, or 8k (Nano Banana 3 supports 8k on Ultra)
  credits              Query remaining Flow credits via gflow-auto-reauth.mjs (0 credits)
  inspect <path>       Inspect local image/SVG file or directory and emit metadata/manifest (0 credits, offline)
  check-contrast       Audit text boxes on a local PNG (offline; exit 1 on any failure)
  clean-rgba           Remove sparse fringe pixels and fill transparent RGB (offline)
  inspect-alpha        Measure transparency, anchored edges and visible spans (offline)
  --self-test          Run built-in deterministic self-test suite (PNG alpha, JPEG/WebP/SVG parsers, mock CLI)
  --help, -h           Show this help message

COMMON OPTIONS
  --provider flow              Locked to Flow; only t2i forwards this flag, exactly once
  --out-dir <dir>              Output directory for generated assets & super-stitch-manifest.json
  --project <id>               Existing Flow project ID
  --profile <name>             gflow profile override
  --browser-visibility <mode>  auto | headless | headed
  --reauth-script <path>       Override path to gflow-auto-reauth.mjs
  --no-manifest                Skip writing super-stitch-manifest.json

COMMAND-SPECIFIC OPTIONS
  t2i:     --model <alias> (default: nano3)  --aspect <ratio> (default: 9:16)  --count <1-4>
           --resolution <1k|2k>  --thinking-level <low|medium|high>
  layers:  --prompt <guidance>
  svg:     --image <path|uuid>  --ref <path|uuid> (repeatable)  --aspect <ratio>  --embed | --no-embed
  upscale: --scale <2k|4k|8k> (default: 2k)
  inspect: --manifest <file> (write manifest JSON to explicit path)
  check-contrast --image <png> (--boxes <JSON or path> | --region <label:color:fontSize:fontWeight:x,y,w,h> ...)
           [--min-ratio <n>] [--worst-factor <n>] [--max-luma-std <n>] [--allow-busy-bg] [--matte r,g,b]
           Boxes: array or {"boxes":[...]}; DPR=1 CSS px or fractions, x/y/w/h or x0/y0/x1/y1.
  clean-rgba [--src] <png> --out <file.png> [--bleed r,g,b] [--flip-x] [--min-neighbors n]
           [--window-radius n] [--split-left <png>] [--split-right <png>]
  inspect-alpha [--src] <png>

EXAMPLES
  node super-stitch-assets.mjs layers ./concept.jpg --out-dir ./layers_out
  node super-stitch-assets.mjs svg "Tactical HUD cockpit" --image ./concept.jpg --out-dir ./svg_out
  node super-stitch-assets.mjs t2i "OLED EV cockpit UI" --model nano3 --aspect 9:16 --out-dir ./concepts
  node super-stitch-assets.mjs inspect ./layers_out
  node super-stitch-assets.mjs --self-test
`;

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export const MAX_PNG_DIM = 16384;
export const MAX_PNG_PIXELS = 40_000_000;
const PNG_SIG = Buffer.from("89504e470d0a1a0a", "hex");
const PNG_TYPES = {
  0: { name: "grayscale", channels: 1, depths: [1, 2, 4, 8, 16] },
  2: { name: "rgb", channels: 3, depths: [8, 16] },
  3: { name: "indexed", channels: 1, depths: [1, 2, 4, 8] },
  4: { name: "grayscale-alpha", channels: 2, depths: [8, 16] },
  6: { name: "rgba", channels: 4, depths: [8, 16] },
};

function checkDimensions(width, height) {
  if (![width, height].every(n => Number.isInteger(n) && n > 0 && n <= MAX_PNG_DIM) ||
      width * height > MAX_PNG_PIXELS) {
    throw new RangeError(`Invalid or oversized PNG dimensions ${width}x${height} (limit ${MAX_PNG_DIM} per side, ${MAX_PNG_PIXELS} pixels)`);
  }
}

function parsePngChunks(buf) {
  if (!Buffer.isBuffer(buf) || !buf.subarray(0, 8).equals(PNG_SIG)) throw new TypeError("Invalid PNG signature");
  if (buf.length < 33 || buf.readUInt32BE(8) !== 13 || buf.toString("latin1", 12, 16) !== "IHDR") {
    throw new TypeError("Missing or malformed PNG IHDR");
  }
  const width = buf.readUInt32BE(16), height = buf.readUInt32BE(20);
  checkDimensions(width, height);
  const bitDepth = buf[24], colorType = buf[25], interlace = buf[28];
  if (!PNG_TYPES[colorType]?.depths.includes(bitDepth) || buf[26] || buf[27] || interlace > 1) {
    throw new TypeError(`Invalid PNG IHDR methods or color type/depth ${colorType}/${bitDepth}`);
  }
  let palette = null, trnsChunk = null, idatEnded = false;
  const idatChunks = [];
  for (let offset = 33; offset + 12 <= buf.length;) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString("latin1", offset + 4, offset + 8);
    const end = offset + 8 + length;
    if (end + 4 > buf.length) throw new RangeError(`Truncated PNG chunk ${type}`);
    const chunk = buf.subarray(offset + 8, end);
    offset = end + 4;
    if (idatChunks.length && type !== "IDAT") idatEnded = true;
    switch (type) {
      case "PLTE":
        if (palette || trnsChunk || idatEnded || colorType === 0 || colorType === 4 ||
            !length || length % 3 || length > 768 || (colorType === 3 && length / 3 > 2 ** bitDepth)) {
          throw new TypeError("Invalid PNG PLTE length, order or color type");
        }
        palette = chunk;
        break;
      case "tRNS":
        if (trnsChunk || idatEnded || !(
          (colorType === 0 && length === 2) || (colorType === 2 && length === 6) ||
          (colorType === 3 && palette && length >= 1 && length <= palette.length / 3)
        )) throw new TypeError("Invalid PNG tRNS length, order or color type");
        trnsChunk = chunk;
        break;
      case "IDAT":
        if (idatEnded) throw new TypeError("Non-consecutive PNG IDAT chunks");
        if (colorType === 3 && !palette) throw new TypeError("Indexed PNG requires PLTE");
        idatChunks.push(chunk);
        break;
      case "IEND":
        if (length || offset !== buf.length) throw new TypeError("Invalid PNG IEND");
        if (!idatChunks.some(c => c.length)) throw new TypeError("Missing PNG IDAT");
        return { width, height, colorType, bitDepth, interlace, palette, trnsChunk, idatChunks };
      default:
        if (!/^[a-z][A-Za-z]{3}$/.test(type)) throw new TypeError(`Unexpected critical PNG chunk ${type}`);
    }
  }
  throw new TypeError("Missing PNG IEND");
}

function decodePixels({ width, height, colorType, bitDepth, interlace, palette, trnsChunk, idatChunks }) {
  if (interlace !== 0) throw new TypeError("Interlaced PNGs cannot be decoded; supply a non-interlaced PNG");
  const channels = PNG_TYPES[colorType].channels;
  const bpp = Math.ceil(channels * bitDepth / 8);
  const stride = Math.ceil(width * channels * bitDepth / 8);
  const expectedLen = height * (1 + stride);
  const idat = idatChunks.length === 1 ? idatChunks[0] : Buffer.concat(idatChunks);
  const raw = zlib.inflateSync(idat, { maxOutputLength: expectedLen });
  if (raw.length !== expectedLen) throw new RangeError(`Truncated PNG IDAT: expected ${expectedLen} bytes, got ${raw.length}`);
  const rgba = Buffer.alloc(width * height * 4);
  const max = 2 ** bitDepth - 1;
  const byte = value => bitDepth === 16 ? value >> 8 : bitDepth === 8 ? value : value * (255 / max);
  const key = trnsChunk && colorType !== 3
    ? Array.from({ length: channels }, (_, i) => trnsChunk.readUInt16BE(2 * i)) : null;
  let prev = Buffer.alloc(stride), row = Buffer.alloc(stride);
  const sample = i => bitDepth === 16 ? row.readUInt16BE(i * 2) : bitDepth === 8 ? row[i]
    : (row[(i * bitDepth) >> 3] >> (8 - bitDepth - ((i * bitDepth) & 7))) & max;
  let src = 0, dst = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[src++];
    for (let i = 0; i < stride; i++) {
      const left = i >= bpp ? row[i - bpp] : 0, up = prev[i];
      const value = raw[src++];
      switch (filter) {
        case 0: row[i] = value; break;
        case 1: row[i] = value + left; break;
        case 2: row[i] = value + up; break;
        case 3: row[i] = value + ((left + up) >> 1); break;
        case 4: row[i] = value + paethPredictor(left, up, i >= bpp ? prev[i - bpp] : 0); break;
        default: throw new TypeError(`Unsupported PNG filter ${filter}`);
      }
    }
    for (let i = 0; i < width * channels; i += channels) {
      const first = sample(i);
      if (colorType === 3) {
        const p = first * 3;
        if (p >= palette.length) throw new RangeError("PNG index outside PLTE");
        rgba[dst++] = palette[p];
        rgba[dst++] = palette[p + 1];
        rgba[dst++] = palette[p + 2];
        rgba[dst++] = trnsChunk?.[first] ?? 255;
        continue;
      }
      const gray = channels <= 2;
      const green = gray ? first : sample(i + 1), blue = gray ? first : sample(i + 2);
      const transparent = key && key[0] === first && (gray || (key[1] === green && key[2] === blue));
      rgba[dst++] = byte(first);
      rgba[dst++] = byte(green);
      rgba[dst++] = byte(blue);
      rgba[dst++] = channels % 2 === 0 ? byte(sample(i + channels - 1)) : transparent ? 0 : 255;
    }
    [prev, row] = [row, prev];
  }
  return { width, height, rgba };
}

export function decodePngRgba(buf) {
  return decodePixels(parsePngChunks(buf));
}

export function inspectPngBuffer(buf) {
  let png;
  try {
    png = parsePngChunks(buf);
  } catch (err) {
    if (!(err instanceof Error)) throw err;
    return { valid: false, error: err.message };
  }
  const { width, height, bitDepth, colorType, interlace, trnsChunk } = png;
  const hasAlphaChannel = colorType === 4 || colorType === 6 || trnsChunk !== null;

  const info = {
    valid: true,
    format: "png",
    width,
    height,
    bitDepth,
    colorType,
    colorTypeName: PNG_TYPES[colorType].name,
    interlaced: interlace !== 0,
    sawIend: true,
    hasTrnsChunk: trnsChunk !== null,
    hasAlphaChannel,
    hasTransparentPixels: false,
    transparentPixelCount: 0,
    fullyTransparentPixelCount: 0,
    totalPixels: width * height,
    transparentRatio: 0,
    minAlpha: hasAlphaChannel ? null : 255,
    maxAlpha: hasAlphaChannel ? null : 255,
    alphaInspected: false,
  };

  if (hasAlphaChannel && !interlace) {
    try {
      const { rgba } = decodePixels(png);
      info.minAlpha = 255;
      info.maxAlpha = 0;
      for (let i = 3; i < rgba.length; i += 4) {
        const a = rgba[i];
        info.minAlpha = Math.min(info.minAlpha, a);
        info.maxAlpha = Math.max(info.maxAlpha, a);
        if (a < 255) info.transparentPixelCount++;
        if (a === 0) info.fullyTransparentPixelCount++;
      }
      info.alphaInspected = true;
      info.hasTransparentPixels = info.transparentPixelCount > 0;
      info.transparentRatio = Number((info.transparentPixelCount / info.totalPixels).toFixed(4));
    } catch (err) {
      if (!(err instanceof Error)) throw err;
      info.alphaInspectError = err.message;
    }
  }

  return info;
}

/**
 * Parse a JPEG buffer's SOF marker for width/height.
 */
export function inspectJpegBuffer(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    return { valid: false, error: "Invalid JPEG signature" };
  }
  let i = 2;
  while (i + 4 < buf.length) {
    if (buf[i] !== 0xff) {
      i++;
      continue;
    }
    while (i < buf.length && buf[i] === 0xff) i++;
    if (i >= buf.length) break;
    const marker = buf[i];
    i++;
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (i + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(i);
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      if (i + 7 <= buf.length) {
        const height = buf.readUInt16BE(i + 3);
        const width = buf.readUInt16BE(i + 5);
        return {
          valid: width > 0 && height > 0,
          format: "jpeg",
          width,
          height,
          hasAlphaChannel: false,
          hasTransparentPixels: false,
        };
      }
    }
    i += segLen;
  }
  return { valid: false, error: "JPEG SOF dimension marker not found" };
}

/**
 * Parse a WebP buffer (VP8 / VP8L / VP8X) for dimensions and alpha flag.
 */
export function inspectWebpBuffer(buf) {
  if (
    buf.length < 30 ||
    buf.subarray(0, 4).toString("ascii") !== "RIFF" ||
    buf.subarray(8, 12).toString("ascii") !== "WEBP"
  ) {
    return { valid: false, error: "Invalid WebP header" };
  }
  const chunk = buf.subarray(12, 16).toString("ascii");
  if (chunk === "VP8X" && buf.length >= 30) {
    const flags = buf[20];
    const hasAlphaChannel = Boolean(flags & 0x10);
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { valid: true, format: "webp", subtype: "VP8X", width, height, hasAlphaChannel };
  }
  if (chunk === "VP8L" && buf.length >= 25) {
    const b0 = buf[21];
    const b1 = buf[22];
    const b2 = buf[23];
    const b3 = buf[24];
    const width = 1 + (b0 | ((b1 & 0x3f) << 8));
    const height = 1 + (((b1 & 0xc0) >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10));
    const hasAlphaChannel = Boolean(b3 & 0x10);
    return { valid: true, format: "webp", subtype: "VP8L", width, height, hasAlphaChannel };
  }
  if (chunk === "VP8 " && buf.length >= 30) {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { valid: true, format: "webp", subtype: "VP8", width, height, hasAlphaChannel: false };
  }
  return { valid: false, error: `Unsupported WebP chunk ${chunk}` };
}

/**
 * Inspect an SVG text document for viewBox, dimensions, groups, vector texts,
 * and embedded or linked raster images.
 */
export function inspectSvgText(text) {
  const svgOpenMatch = text.match(/<svg\b([^>]*)>/i);
  if (!svgOpenMatch) {
    return { valid: false, error: "Missing <svg> root element" };
  }
  const attrs = svgOpenMatch[1];
  const getAttr = (name) => {
    const m = attrs.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, "i"));
    return m ? m[1] : null;
  };
  const viewBox = getAttr("viewBox");
  const widthAttr = getAttr("width");
  const heightAttr = getAttr("height");
  let width = widthAttr ? parseFloat(widthAttr) : null;
  let height = heightAttr ? parseFloat(heightAttr) : null;
  if (viewBox) {
    const parts = viewBox.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite)) {
      if (!Number.isFinite(width)) width = parts[2];
      if (!Number.isFinite(height)) height = parts[3];
    }
  }

  const groupCount = (text.match(/<g\b/gi) || []).length;
  const textCount = (text.match(/<text\b/gi) || []).length;
  const pathCount = (text.match(/<path\b/gi) || []).length;
  const rectCount = (text.match(/<rect\b/gi) || []).length;
  const imageTags = text.match(/<image\b[^>]*>/gi) || [];
  let embeddedDataUriImages = 0;
  const linkedImageHrefs = [];
  for (const tag of imageTags) {
    const hrefMatch = tag.match(/\b(?:xlink:)?href\s*=\s*["']([^"']+)["']/i);
    if (!hrefMatch) continue;
    const href = hrefMatch[1];
    if (href.startsWith("data:image/")) {
      embeddedDataUriImages++;
    } else {
      linkedImageHrefs.push(href);
    }
  }

  return {
    valid: true,
    format: "svg",
    viewBox,
    width: Number.isFinite(width) ? width : null,
    height: Number.isFinite(height) ? height : null,
    groupCount,
    textCount,
    pathCount,
    rectCount,
    imageTagCount: imageTags.length,
    embeddedDataUriImages,
    linkedImageHrefs,
  };
}

export function inspectAssetFile(filePath, baseDir = null) {
  const absPath = path.resolve(filePath);
  const stat = fs.statSync(absPath);
  const buf = fs.readFileSync(absPath);
  const ext = path.extname(absPath).toLowerCase();
  let meta;
  if (ext === ".png") {
    meta = inspectPngBuffer(buf);
  } else if (ext === ".jpg" || ext === ".jpeg") {
    meta = inspectJpegBuffer(buf);
  } else if (ext === ".webp") {
    meta = inspectWebpBuffer(buf);
  } else if (ext === ".svg") {
    meta = inspectSvgText(buf.toString("utf8"));
  } else {
    meta = { valid: false, error: `Unsupported extension ${ext}` };
  }

  return {
    file: path.basename(absPath),
    relativePath: baseDir ? path.relative(baseDir, absPath).replace(/\\/g, "/") : path.basename(absPath),
    absolutePath: absPath.replace(/\\/g, "/"),
    bytes: stat.size,
    sha256: sha256Buffer(buf),
    ...meta,
  };
}

function walkAssets(dirPath) {
  const out = [];
  if (!fs.existsSync(dirPath)) return out;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of entries) {
    const full = path.join(dirPath, ent.name);
    if (ent.isDirectory()) {
      out.push(...walkAssets(full));
    } else if (ent.isFile() && ent.name !== MANIFEST_NAME) {
      const ext = path.extname(ent.name).toLowerCase();
      if (ASSET_EXTS.has(ext)) out.push(full);
    }
  }
  return out;
}

export function buildManifest({ command, outDir, source = null, prompt = null, gflowArgs = [], gflowExitCode = 0, gflowParsedJson = null }) {
  const absOutDir = path.resolve(outDir);
  const files = walkAssets(absOutDir);
  const assets = files.map((f) => inspectAssetFile(f, absOutDir));

  const rasterAssets = assets.filter((a) => a.format === "png" || a.format === "jpeg" || a.format === "webp");
  const pngAssets = assets.filter((a) => a.format === "png");
  const svgAssets = assets.filter((a) => a.format === "svg");
  const uniqueDims = [...new Set(rasterAssets.filter((a) => a.width && a.height).map((a) => `${a.width}x${a.height}`))];
  const alphaChannelCount = pngAssets.filter((a) => a.hasAlphaChannel).length;
  const transparentLayerCount = pngAssets.filter((a) => a.hasTransparentPixels).length;
  const invalidAssets = assets.filter((a) => !a.valid);

  const checks = {
    assetCount: assets.length,
    rasterCount: rasterAssets.length,
    pngCount: pngAssets.length,
    svgCount: svgAssets.length,
    invalidCount: invalidAssets.length,
    uniqueRasterDimensions: uniqueDims,
    allRastersAligned: rasterAssets.length > 0 ? uniqueDims.length === 1 : null,
    pngWithAlphaChannelCount: alphaChannelCount,
    pngWithTransparentPixelsCount: transparentLayerCount,
    valid: gflowExitCode === 0 && assets.length > 0 && invalidAssets.length === 0,
  };

  if (command === "layers") {
    checks.layersPassed = checks.valid && pngAssets.length >= 2 && transparentLayerCount >= 1;
  } else if (command === "svg") {
    checks.svgPassed = checks.valid && svgAssets.length >= 1;
  }

  return {
    schemaVersion: "super-stitch-manifest/v1",
    generatedAt: new Date().toISOString(),
    command,
    outDir: absOutDir.replace(/\\/g, "/"),
    source: source ? (UUID_RE.test(source) ? source : path.resolve(source).replace(/\\/g, "/")) : null,
    prompt,
    gflowArgs,
    gflowExitCode,
    gflowResult: gflowParsedJson,
    checks,
    assets,
  };
}

function tryParseJson(text) {
  const trimmed = (text || "").trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    // Some CLI commands print status lines before a final JSON block
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function runReauthGflow(reauthScript, gflowArgs, timeoutMs = 600000) {
  if (!fs.existsSync(reauthScript)) {
    throw new Error(`gflow-auto-reauth script not found: ${reauthScript}`);
  }
  const res = spawnSync(process.execPath, [reauthScript, ...gflowArgs], {
    encoding: "utf8",
    windowsHide: true,
    timeout: timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (res.error) {
    throw res.error;
  }
  return {
    status: res.status ?? 1,
    stdout: res.stdout || "",
    stderr: res.stderr || "",
  };
}

function parseCliArgs(rawArgs) {
  // Check every occurrence before option parsing can swallow a flag as another option's value.
  const argv = [];
  for (let i = 0; i < rawArgs.length; i++) {
    const token = rawArgs[i];
    if (token === "--provider" || token.startsWith("--provider=")) {
      const value = token === "--provider" ? rawArgs[++i] : token.slice("--provider=".length);
      if (value?.toLowerCase() !== "flow") throw new TypeError("Only --provider flow is allowed (value required)");
    } else {
      argv.push(token);
    }
  }
  const positionals = [];
  const opts = { refs: [], regions: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      opts.help = true;
    } else if (a === "--self-test") {
      opts.selfTest = true;
    } else if (a === "--embed") {
      opts.embed = true;
    } else if (a === "--no-embed") {
      opts.embed = false;
    } else if (a === "--no-manifest") {
      opts.noManifest = true;
    } else if (a === "--allow-busy-bg") {
      opts.allowBusyBg = true;
    } else if (a === "--flip-x") {
      opts.flipX = true;
    } else if (
      [
        "--out-dir",
        "--out",
        "--project",
        "--profile",
        "--browser-visibility",
        "--reauth-script",
        "--model",
        "--aspect",
        "--count",
        "-n",
        "--resolution",
        "--thinking-level",
        "--prompt",
        "--image",
        "--ref",
        "--scale",
        "--manifest",
        "--src",
        "--boxes",
        "--region",
        "--min-ratio",
        "--worst-factor",
        "--max-luma-std",
        "--matte",
        "--bleed",
        "--min-neighbors",
        "--window-radius",
        "--split-left",
        "--split-right",
      ].includes(a)
    ) {
      const val = argv[++i];
      if (!val?.trim() || val.startsWith("--")) throw new TypeError(`Missing value for ${a}`);
      if (a === "--out") opts.outRaw = val;
      if (a === "--out-dir" || a === "--out") opts.outDir = val;
      else if (a === "--project") opts.project = val;
      else if (a === "--profile") opts.profile = val;
      else if (a === "--browser-visibility") opts.browserVisibility = val;
      else if (a === "--reauth-script") opts.reauthScript = val;
      else if (a === "--model") opts.model = val;
      else if (a === "--aspect") opts.aspect = val;
      else if (a === "--count" || a === "-n") opts.count = val;
      else if (a === "--resolution") opts.resolution = val;
      else if (a === "--thinking-level") opts.thinkingLevel = val;
      else if (a === "--prompt") opts.prompt = val;
      else if (a === "--image") opts.image = val;
      else if (a === "--ref") opts.refs.push(val);
      else if (a === "--scale") opts.scale = val;
      else if (a === "--manifest") opts.manifestPath = val;
      else if (a === "--region") opts.regions.push(val);
      else opts[a.slice(2).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())] = val;
    } else if (a.startsWith("-")) {
      throw new Error(`Unknown option: ${a}`);
    } else {
      positionals.push(a);
    }
  }
  return { positionals, opts };
}

function ensureLocalSourceExists(source, label = "source") {
  if (!source) throw new Error(`Missing required ${label}`);
  if (UUID_RE.test(source)) return source;
  const abs = path.resolve(source);
  if (!fs.existsSync(abs)) {
    throw new Error(`Local ${label} file not found: ${abs}`);
  }
  return abs;
}

function appendCommonGflowOpts(args, opts, { includeVisibility = true } = {}) {
  if (opts.project) args.push("--project", opts.project);
  if (opts.profile) args.push("--profile", opts.profile);
  if (includeVisibility && opts.browserVisibility) {
    args.push("--browser-visibility", opts.browserVisibility);
  }
}

const CRC32_TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  let c = value;
  for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  return c;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ CRC32_TABLE[(c ^ buf[i]) & 255];
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length);
  chunk.write(type, 4, "ascii");
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), 8 + data.length);
  return chunk;
}

function pngHeader({ width, height, bitDepth = 8, colorType = 6, interlace = 0 }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = bitDepth;
  ihdr[9] = colorType;
  ihdr[12] = interlace;
  return pngChunk("IHDR", ihdr);
}

function checkRgba({ width, height, rgba }) {
  checkDimensions(width, height);
  if (!Buffer.isBuffer(rgba) || rgba.length !== width * height * 4) throw new RangeError("Expected 4 RGBA bytes per pixel");
}

export function encodePngRgba(rgbaBuf, w, h) {
  checkRgba({ rgba: rgbaBuf, width: w, height: h });
  const stride = 4 * w;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) rgbaBuf.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return Buffer.concat([PNG_SIG, pngHeader({ width: w, height: h }),
    pngChunk("IDAT", zlib.deflateSync(raw)), pngChunk("IEND", Buffer.alloc(0))]);
}

function rgbTriplet(value, name) {
  const parts = typeof value === "string" ? value.split(",").map(s => /^\s*\d+\s*$/.test(s) ? Number(s) : NaN) : value;
  if (!Array.isArray(parts) || parts.length !== 3 || !parts.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) {
    throw new RangeError(`${name} requires three integers in [0,255]`);
  }
  return parts;
}

function parseCssColor(value) {
  const color = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(color)) {
    const hex = color.length <= 5 ? color.slice(1).replace(/./g, "$&$&") : color.slice(1);
    const bytes = Buffer.from(hex, "hex");
    return [bytes[0], bytes[1], bytes[2], (bytes[3] ?? 255) / 255];
  }
  const match = /^(rgba?)\(([^()]*)\)$/.exec(color);
  if (!match) throw new TypeError("Invalid CSS color; use hex, rgb() or rgba()");
  const body = match[2].trim();
  const parts = body.includes(",") ? body.split(/\s*,\s*/) : body.replace(/\s*\/\s*/, " / ").split(/\s+/);
  if (!body.includes(",") && parts.length === 5 && parts[3] === "/") parts.splice(3, 1);
  else if (!body.includes(",") && parts.length !== 3) throw new TypeError("Invalid CSS color syntax");
  if (parts.length !== (match[1] === "rgb" ? 3 : 4)) throw new TypeError("Invalid CSS color component count");
  const result = parts.map((part, i) => {
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)%?$/.test(part)) throw new TypeError("Invalid CSS color component");
    const limit = i === 3 ? 1 : 255;
    const n = part.endsWith("%") ? Number(part.slice(0, -1)) * limit / 100 : Number(part);
    if (n > limit) throw new RangeError("CSS color component out of range");
    return i === 3 ? n : Math.round(n);
  });
  if (result.length === 3) result.push(1);
  return result;
}

function parseRegions({ boxes, regions }) {
  if (boxes !== undefined) {
    if (regions.length) throw new TypeError("Specify --boxes or --region, not both");
    const data = JSON.parse(/^\s*[[{]/.test(boxes) ? boxes : fs.readFileSync(boxes, "utf8"));
    return Array.isArray(data) ? data : data?.boxes;
  }
  return regions.map(spec => {
    const parts = spec.split(":");
    if (parts.length !== 5) throw new TypeError("Expected --region label:color:fontSize:fontWeight:x,y,w,h");
    const [label, color, size, weight, coords] = parts;
    const values = coords.split(",");
    if (values.length !== 4 || values.some(s => !s.trim())) throw new TypeError("Invalid --region coordinates");
    const [x, y, w, h] = values.map(Number);
    return { label, color, fontSize: Number(size), fontWeight: Number(weight), x, y, w, h };
  });
}

function pixelBox(region, { width, height }) {
  const corners = "x0" in region;
  const coords = corners ? [region.x0, region.y0, region.x1, region.y1] : [region.x, region.y, region.w, region.h];
  if (!coords.every(Number.isFinite)) throw new TypeError("Box coordinates must be finite numbers");
  const normalized = width > 2 && height > 2 && coords.every(n => n >= 0 && n <= 1.05);
  const [x, y, a, b] = normalized ? coords.map((n, i) => n * (i % 2 ? height : width)) : coords;
  const right = corners ? a : x + a, bottom = corners ? b : y + b;
  if (right <= x || bottom <= y || x >= width || y >= height || right <= 0 || bottom <= 0) {
    throw new RangeError(`Non-positive or out-of-bounds box: ${region.label}`);
  }
  const x0 = Math.max(0, Math.min(width - 2, Math.floor(x)));
  const y0 = Math.max(0, Math.min(height - 2, Math.floor(y)));
  const w = Math.min(width - x0, Math.max(2, Math.ceil(right) - x0));
  const h = Math.min(height - y0, Math.max(2, Math.ceil(bottom) - y0));
  return { x: x0, y: y0, w, h };
}

const LINEAR = Float64Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const luminance = (r, g, b) => 0.2126 * LINEAR[r] + 0.7152 * LINEAR[g] + 0.0722 * LINEAR[b];
const over = (front, back, alpha) => Math.round(front * alpha + back * (1 - alpha));

function percentile(sorted, q) {
  const idx = (q / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  return sorted[lo] + (sorted[Math.ceil(idx)] - sorted[lo]) * (idx - lo);
}

function backgroundPixels({ width, rgba }, { x, y, w, h }, matte) {
  const rgb = Buffer.alloc(w * h * 3);
  let p = 0;
  for (let row = y; row < y + h; row++) {
    let i = (row * width + x) * 4;
    for (let col = 0; col < w; col++, i += 4) {
      const alpha = rgba[i + 3] / 255;
      for (let j = 0; j < 3; j++) rgb[p++] = over(rgba[i + j], matte[j], alpha);
    }
  }
  return rgb;
}

function glyphMask(rgb, fg) {
  const total = rgb.length / 3;
  const mask = new Uint8Array(total);
  if (!fg[3]) return mask;
  const target = fg.slice(0, 3);
  if (fg[3] < 1) {
    const channel = new Uint8Array(total);
    for (let c = 0; c < 3; c++) {
      for (let i = 0; i < total; i++) channel[i] = rgb[3 * i + c];
      target[c] = over(fg[c], percentile(channel.sort(), 50), fg[3]);
    }
  }
  let kept = 0;
  for (let i = 0; i < total; i++) {
    const p = 3 * i;
    const dr = rgb[p] - target[0], dg = rgb[p + 1] - target[1], db = rgb[p + 2] - target[2];
    if (dr * dr + dg * dg + db * db <= 1444) mask[i] = 1;
    else kept++;
  }
  if (kept < Math.max(20, Math.floor(0.45 * total))) mask.fill(0);
  return mask;
}

function contrastMetrics(rgb, fg, { w, h }) {
  const mask = glyphMask(rgb, fg);
  const grid = w >= 30 && h >= 16;
  const cols = w >= 90 ? 3 : 2;
  const cellSize = Math.ceil(w / cols) * Math.ceil(h / 2);
  const cells = grid ? Array.from({ length: 2 * cols }, () => new Float64Array(cellSize)) : [];
  const used = new Uint32Array(cells.length);
  const ratios = new Float64Array(w * h);
  let count = 0, lastStart = 0, mean = 0, sumSquares = 0;
  for (let y = 0; y < h; y++) {
    if (y === Math.floor(h * 0.7)) lastStart = count;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (mask[i]) continue;
      const p = 3 * i, r = rgb[p], g = rgb[p + 1], b = rgb[p + 2];
      const bg = luminance(r, g, b);
      const text = luminance(over(fg[0], r, fg[3]), over(fg[1], g, fg[3]), over(fg[2], b, fg[3]));
      const ratio = (Math.max(bg, text) + 0.05) / (Math.min(bg, text) + 0.05);
      ratios[count++] = ratio;
      const delta = bg - mean;
      mean += delta / count;
      sumSquares += delta * (bg - mean);
      if (grid) {
        const cell = Math.floor(y * 2 / h) * cols + Math.floor(x * cols / w);
        cells[cell][used[cell]++] = ratio;
      }
    }
  }
  // Sort the bottom slice first, while the buffer is still in scanline order.
  const last = count > lastStart ? percentile(ratios.subarray(lastStart, count).sort(), 20) : null;
  const sorted = ratios.subarray(0, count).sort();
  const medRatio = percentile(sorted, 50);
  const medians = cells.map((cell, i) => used[i] ? percentile(cell.subarray(0, used[i]).sort(), 50) : medRatio);
  return {
    sampledPixels: count, medRatio, worstP15: percentile(sorted, 15),
    worstCellMed: grid ? Math.min(...medians) : medRatio, lastLineP20: last ?? medRatio,
    bgStd: Math.sqrt(sumSquares / count),
  };
}

/** Analyze DPR=1 text boxes on a decoded RGBA image. */
export function checkPixelContrast(image, regions, options = {}) {
  checkRgba(image);
  if (!Array.isArray(regions) || regions.length === 0) throw new TypeError("Expected non-empty boxes array or --region");
  const matte = rgbTriplet(options.matte ?? [255, 255, 255], "--matte");
  const worstFactor = Number(options.worstFactor ?? 0.85), maxLumaStd = Number(options.maxLumaStd ?? 0.20);
  const minRatioOverride = options.minRatio === undefined ? undefined : Number(options.minRatio);
  if (![worstFactor, maxLumaStd].every(n => Number.isFinite(n) && n >= 0)) {
    throw new RangeError("--worst-factor and --max-luma-std must be finite and non-negative");
  }
  const results = regions.map(region => {
    if (typeof region?.label !== "string" || !region.label.trim()) throw new TypeError("Box requires a label");
    const { label, color, fontSize = 16, fontWeight = 400, allowBusyBg = false } = region;
    if (![fontSize, fontWeight].every(n => Number.isFinite(n) && n > 0) || typeof allowBusyBg !== "boolean") {
      throw new TypeError(`Invalid font or allowBusyBg for ${label}`);
    }
    const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
    const reqRatio = minRatioOverride ?? region.minRatio ?? (isLarge ? 3 : 4.5);
    if (!Number.isFinite(reqRatio) || reqRatio < 1) throw new RangeError("Minimum contrast ratio must be at least 1");
    const reqWorst = reqRatio * worstFactor;
    const box = pixelBox(region, image), fg = parseCssColor(color);
    const metrics = contrastMetrics(backgroundPixels(image, box, matte), fg, box);
    const gates = {
      median: fg[3] > 0 && metrics.medRatio >= reqRatio,
      "worst-15%": metrics.worstP15 >= reqWorst,
      "worst-cell": metrics.worstCellMed >= reqWorst,
      "last-line": metrics.lastLineP20 >= reqWorst,
      bg_std: Boolean(options.allowBusyBg || allowBusyBg || metrics.bgStd <= maxLumaStd),
    };
    const failures = Object.keys(gates).filter(name => !gates[name]);
    return { label, color, box, isLarge, reqRatio, reqWorst, ...metrics, gates, failures, pass: !failures.length };
  });
  const failedCount = results.filter(result => !result.pass).length;
  return { ok: !failedCount, pass: !failedCount, width: image.width, height: image.height, results, failedCount };
}

function readLocalPng(source) {
  if (!source) throw new TypeError("A local PNG path is required");
  return decodePngRgba(fs.readFileSync(path.resolve(source)));
}

// Integrate the original alpha mask before any removal, including the center in every window.
function boxSum2d({ width, height, rgba }, radius) {
  const stride = width + 1;
  const sums = new Int32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      if (rgba[4 * (y * width + x) + 3] > 10) row++;
      const i = y * stride + x + 1;
      sums[i + stride] = row + sums[i];
    }
  }
  return (x, y) => {
    const left = Math.max(0, x - radius), right = Math.min(width, x + radius + 1);
    const top = stride * Math.max(0, y - radius), bottom = stride * Math.min(height, y + radius + 1);
    return sums[bottom + right] - sums[top + right] - sums[bottom + left] + sums[top + left];
  };
}

export function cleanRgbaLayer(image, options = {}) {
  checkRgba(image);
  const { width, height } = image;
  const bleedRgb = rgbTriplet(options.bleedRgb ?? [8, 22, 32], "--bleed");
  const minNeighbors = Number(options.minNeighbors ?? 80), windowRadius = Number(options.windowRadius ?? 12);
  if (![minNeighbors, windowRadius].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new RangeError("--min-neighbors and --window-radius require non-negative integers");
  }
  const neighbors = boxSum2d(image, windowRadius);
  const rgba = Buffer.alloc(image.rgba.length);
  const blank = Buffer.from([...bleedRgb, 0]).readUInt32BE();
  let removedPixels = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = 4 * (y * width + x);
      const dst = 4 * (y * width + (options.flipX ? width - 1 - x : x));
      const alpha = image.rgba[src + 3];
      if (alpha && neighbors(x, y) >= minNeighbors) {
        rgba.writeUInt32BE(image.rgba.readUInt32BE(src), dst);
      } else {
        if (alpha) removedPixels++;
        rgba.writeUInt32BE(blank, dst);
      }
    }
  }
  return { width, height, rgba, removedPixels, bleedRgb, minNeighbors, windowRadius };
}

function writeLayerFiles(image, options) {
  const { width, height, rgba, bleedRgb } = image;
  const files = [options.outRaw, options.splitLeft, options.splitRight].filter(Boolean);
  const unique = new Set(files.map(file => {
    const full = path.resolve(file);
    return process.platform === "win32" ? full.toLowerCase() : full;
  }));
  if (unique.size !== files.length) throw new TypeError("Use distinct --out, --split-left and --split-right paths");
  const save = (file, pixels) => {
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    fs.writeFileSync(file, encodePngRgba(pixels, width, height));
  };
  save(options.outRaw, rgba);
  const mid = Math.floor(width / 2);
  const blank = Buffer.from([...bleedRgb, 0]);
  for (const [file, from, to] of [[options.splitLeft, mid, width], [options.splitRight, 0, mid]]) {
    if (!file) continue;
    const split = Buffer.from(rgba);
    for (let y = 0; y < height; y++) split.fill(blank, 4 * (y * width + from), 4 * (y * width + to));
    save(file, split);
  }
}

// Inclusive pixel endpoints, or null when no row/column meets the coverage floor.
function coverageSpan(counts, threshold) {
  const first = counts.findIndex(n => n > threshold);
  return first < 0 ? null : [first, counts.findLastIndex(n => n > threshold)];
}

export function inspectAlphaBounds(image) {
  checkRgba(image);
  const { width, height, rgba } = image;
  const upperRows = Math.max(1, Math.floor(height / 2));
  const stripX = Math.min(4, width), stripY = Math.min(4, height);
  const visibleX = new Uint32Array(width), visibleY = new Uint32Array(height);
  const solidX = new Uint32Array(width), solidY = new Uint32Array(height);
  let transparent = 0, upperOpen = 0, top = 0, bottom = 0, left = 0, right = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = rgba[(y * width + x) * 4 + 3];
      if (a === 0) {
        transparent++;
        if (y < upperRows) upperOpen++;
      }
      if (a > 20) {
        visibleX[x]++;
        visibleY[y]++;
      }
      if (a > 240) {
        solidX[x]++;
        solidY[y]++;
      }
      if (a > 200) {
        if (y < stripY) top++;
        if (y >= height - stripY) bottom++;
        if (x < stripX) left++;
        if (x >= width - stripX) right++;
      }
    }
  }
  const borderCoverage = {
    top: top / (width * stripY), bottom: bottom / (width * stripY),
    left: left / (height * stripX), right: right / (height * stripX),
  };
  const anchoredBorders = Object.keys(borderCoverage).filter(edge => borderCoverage[edge] > 0.06);
  const transparentRatio = transparent / (width * height);
  return {
    width, height, transparentRatio, transparentPct: 100 * transparentRatio,
    upperHalfOpenPct: 100 * upperOpen / (width * upperRows),
    borderCoverage, anchoredBorders, floatingIslandWarning: !anchoredBorders.length,
    visibleXSpan: coverageSpan(visibleX, height * 0.05), visibleYSpan: coverageSpan(visibleY, width * 0.05),
    solidXBand: coverageSpan(solidX, height * 0.85), solidYBand: coverageSpan(solidY, width * 0.85),
  };
}

// Synthetic PNG/JPEG fixtures used strictly by --self-test.
function makeTestPng({ width, height, colorType, pixels, palette = null, trns = null, filterType = 0 }) {
  const channels = PNG_TYPES[colorType].channels;
  const stride = width * channels;
  const raw = Buffer.alloc(height * (1 + stride));
  for (let y = 0; y < height; y++) {
    const rowOff = y * (1 + stride);
    raw[rowOff] = filterType;
    for (let i = 0; i < stride; i++) {
      const cur = pixels[y * stride + i];
      if (filterType === 0) {
        raw[rowOff + 1 + i] = cur;
      } else if (filterType === 1) {
        const left = i >= channels ? pixels[y * stride + i - channels] : 0;
        raw[rowOff + 1 + i] = (cur - left) & 0xff;
      } else {
        throw new Error(`Test encoder filter ${filterType} not supported`);
      }
    }
  }

  const chunks = [PNG_SIG, pngHeader({ width, height, colorType })];
  if (palette) chunks.push(pngChunk("PLTE", Buffer.from(palette)));
  if (trns) chunks.push(pngChunk("tRNS", Buffer.from(trns)));
  chunks.push(pngChunk("IDAT", zlib.deflateSync(raw)));
  chunks.push(pngChunk("IEND", Buffer.alloc(0)));
  return Buffer.concat(chunks);
}

function makeTestJpeg(width, height) {
  // Minimal valid JPEG SOI + SOF0 + EOI for dimension parsing tests
  const sof0 = Buffer.alloc(19);
  sof0[0] = 0xff;
  sof0[1] = 0xc0;
  sof0.writeUInt16BE(17, 2);
  sof0[4] = 8;
  sof0.writeUInt16BE(height, 5);
  sof0.writeUInt16BE(width, 7);
  sof0[9] = 3;
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof0, Buffer.from([0xff, 0xd9])]);
}

function assert(cond, msg) {
  if (!cond) throw new Error(`SELF-TEST ASSERTION FAILED: ${msg}`);
}

function testOfflineCommands(tmpDir, run, passed) {
  const file = name => path.join(tmpDir, name);
  const fixture = (name, image) => {
    const target = file(name);
    fs.writeFileSync(target, encodePngRgba(image.rgba, image.width, image.height));
    return target;
  };
  const white = { width: 64, height: 48, rgba: Buffer.alloc(64 * 48 * 4, 255) };
  const whitePath = fixture("white.png", white);
  const text = { label: "body", color: "#000", x: 0, y: 0, w: 1, h: 1 };
  const contrast = ["check-contrast", "--image", whitePath];
  const high = run([...contrast, "--region", "body:#000:16:400:0,0,1,1",
    "--region", "title:rgb(0,0,0):18.66:700:0,0,64,48"]);
  assert(high.status === 0, `high contrast: ${high.stderr}`);
  const highReport = JSON.parse(high.stdout);
  assert(highReport.pass && highReport.results.length === 2 && highReport.results[0].medRatio === 21 &&
    highReport.results[1].reqRatio === 3, "21:1 and large type threshold");
  passed.push("check-contrast-pass-high-contrast");

  const low = run([...contrast, "--boxes", JSON.stringify({ boxes: [
    { ...text, color: "#ccc" }, { ...text, color: "rgba(0,0,0,0)" },
  ] })]);
  assert(low.status === 1, "low contrast exit");
  const lowReport = JSON.parse(low.stdout);
  assert(lowReport.failedCount === 2 && lowReport.results[0].medRatio < 2 &&
    lowReport.results[1].medRatio === 1, "low contrast and invisible foreground");
  passed.push("check-contrast-fail-low-contrast");

  const stripe = Buffer.from(white.rgba);
  for (let i = 0; i < stripe.length; i += 8) stripe.fill(128, i, i + 3);
  const busy = ["check-contrast", "--image", fixture("stripe.png", { ...white, rgba: stripe }),
    "--boxes", JSON.stringify([text])];
  const blocked = run(busy), allowed = run([...busy, "--allow-busy-bg"]);
  assert(blocked.status === 1 && JSON.parse(blocked.stdout).results[0].failures.join() === "bg_std" &&
    allowed.status === 0 && JSON.parse(allowed.stdout).pass, "busy background is the only failure");
  passed.push("check-contrast-fail-busy-bg-std");

  const empty = run([...contrast, "--boxes", "[]"]);
  assert(empty.status === 1 && /non-empty boxes/.test(empty.stderr), "empty boxes cannot pass");
  passed.push("check-contrast-empty-boxes-rejected");

  const layer = Buffer.alloc(64 * 48 * 4);
  for (let y = 12; y < 36; y++) layer.fill(255, (64 * y + 4) * 4, (64 * y + 24) * 4);
  layer.writeUInt32BE(0xff0000ff, 63 * 4);
  const out = file("sub/clean.png");
  const cleaned = run(["clean-rgba", "--src", fixture("layer.png", { ...white, rgba: layer }), "--out", out, "--flip-x"]);
  assert(cleaned.status === 0 && JSON.parse(cleaned.stdout).removedPixels === 1, `default fringe: ${cleaned.stderr}`);
  const flipped = readLocalPng(out).rgba;
  assert(flipped.readUInt32BE(0) === 0x08162000 && flipped.readUInt32BE(4 * (64 * 12 + 59)) === 0xffffffff &&
    flipped.readUInt32BE(4 * (64 * 12 + 4)) === 0x08162000, "bleed and mirror by whole pixels");
  const odd = Buffer.alloc(80);
  for (let i = 0; i < 20; i++) odd.writeUInt32BE(0x11223301 + i, i * 4);
  const oddPath = fixture("odd.png", { width: 5, height: 4, rgba: odd });
  const left = file("left.png"), right = file("right.png"), full = file("full.png");
  const split = run(["clean-rgba", oddPath, "--out", full, "--bleed", "0,0,0", "--min-neighbors", "0",
    "--window-radius", "0", "--split-left", left, "--split-right", right]);
  assert(split.status === 0 && JSON.parse(split.stdout).windowRadius === 0 && readLocalPng(full).rgba.equals(odd),
    `zero overrides: ${split.stderr}`);
  const l = readLocalPng(left), r = readLocalPng(right);
  assert(l.width === 5 && l.height === 4 && r.width === 5 && r.height === 4, "split canvas dimensions");
  for (let i = 0; i < 20; i++) {
    const [keep, drop] = i % 5 < 2 ? [l, r] : [r, l];
    assert(keep.rgba.readUInt32BE(4 * i) === odd.readUInt32BE(4 * i) && drop.rgba.readUInt32BE(4 * i) === 0,
      `lossless odd split at pixel ${i}`);
  }
  passed.push("clean-rgba-bleed-flip-and-split");

  const edges = run(["inspect-alpha", "--src", whitePath]);
  const island = run(["inspect-alpha", out]);
  assert(edges.status === 0 && JSON.parse(edges.stdout).anchoredBorders.join() === "top,bottom,left,right", "anchored edges");
  const islandInfo = JSON.parse(island.stdout);
  assert(island.status === 0 && islandInfo.floatingIslandWarning && islandInfo.visibleXSpan.join() === "40,59" &&
    islandInfo.visibleYSpan.join() === "12,35", "floating island spans");
  const single = fixture("one.png", { width: 1, height: 1, rgba: Buffer.alloc(4) });
  const one = JSON.parse(run(["inspect-alpha", single]).stdout);
  assert(one.upperHalfOpenPct === 100 && one.transparentRatio === 1 &&
    Object.values(one.borderCoverage).every(n => n === 0), "1x1 valid percentages");
  const png = (header, raw, extra = []) => Buffer.concat([PNG_SIG, pngHeader(header), ...extra,
    pngChunk("IDAT", zlib.deflateSync(Buffer.from(raw))), pngChunk("IEND", Buffer.alloc(0))]);
  const interlaced = png({ width: 1, height: 1, interlace: 1 }, [0, 0, 0, 0, 0]);
  fs.writeFileSync(file("interlace.png"), interlaced);
  const interlaceResult = run(["inspect-alpha", file("interlace.png")]);
  const meta = inspectPngBuffer(interlaced);
  assert(interlaceResult.status === 1 && /interlaced/i.test(interlaceResult.stderr) &&
    meta.valid && meta.interlaced && !meta.alphaInspected, "interlaced metadata only");
  passed.push("inspect-alpha-borders-and-island");

  throws(() => decodePngRgba(png({ width: 1, height: 1 }, [0, 1, 2, 3])), /Truncated PNG IDAT/);
  throws(() => decodePngRgba(png({ width: 20000, height: 20000 }, [0])), /oversized PNG dimensions/);
  const gray = png({ width: 2, height: 1, bitDepth: 16, colorType: 0 }, [0, 18, 52, 18, 53],
    [pngChunk("tRNS", Buffer.from([18, 52]))]);
  assert(decodePngRgba(gray).rgba.equals(Buffer.from([18, 18, 18, 0, 18, 18, 18, 255])) &&
    inspectPngBuffer(gray).transparentPixelCount === 1, "native 16-bit transparency key");
  const indexed = png({ width: 3, height: 1, bitDepth: 1, colorType: 3 }, [0, 0x40],
    [pngChunk("PLTE", Buffer.from([0, 0, 0, 255, 255, 255])), pngChunk("tRNS", Buffer.from([0]))]);
  assert(inspectPngBuffer(indexed).fullyTransparentPixelCount === 2, "packed palette transparency");
  passed.push("png-codec-safety-guards");
}

function runSelfTest() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "super-stitch-selftest-"));
  const passed = [];
  try {
    // 1. Binary PNG RGB opaque
    const rgbPng = makeTestPng({
      width: 4,
      height: 2,
      colorType: 2,
      pixels: Buffer.alloc(4 * 2 * 3, 128),
    });
    const rgbMeta = inspectPngBuffer(rgbPng);
    assert(rgbMeta.valid && rgbMeta.width === 4 && rgbMeta.height === 2, "RGB PNG dims");
    assert(rgbMeta.colorType === 2 && !rgbMeta.hasAlphaChannel && !rgbMeta.hasTransparentPixels, "RGB PNG no alpha");
    passed.push("png-rgb-opaque");

    // 2. Binary PNG RGBA fully opaque (Sub filter type 1)
    const rgbaOpaquePixels = Buffer.alloc(4 * 2 * 4);
    for (let i = 0; i < 8; i++) {
      rgbaOpaquePixels[i * 4] = i * 20;
      rgbaOpaquePixels[i * 4 + 1] = 100;
      rgbaOpaquePixels[i * 4 + 2] = 200;
      rgbaOpaquePixels[i * 4 + 3] = 255;
    }
    const rgbaOpaquePng = makeTestPng({
      width: 4,
      height: 2,
      colorType: 6,
      pixels: rgbaOpaquePixels,
      filterType: 1,
    });
    const rgbaOpaqueMeta = inspectPngBuffer(rgbaOpaquePng);
    assert(
      rgbaOpaqueMeta.valid &&
        rgbaOpaqueMeta.hasAlphaChannel &&
        rgbaOpaqueMeta.alphaInspected &&
        !rgbaOpaqueMeta.hasTransparentPixels &&
        rgbaOpaqueMeta.minAlpha === 255,
      "RGBA opaque PNG"
    );
    passed.push("png-rgba-opaque-subfilter");

    // 3. Binary PNG RGBA with 3 transparent pixels (2 alpha=0, 1 alpha=128)
    const rgbaTransPixels = Buffer.from(rgbaOpaquePixels);
    rgbaTransPixels[0 * 4 + 3] = 0;
    rgbaTransPixels[1 * 4 + 3] = 0;
    rgbaTransPixels[2 * 4 + 3] = 128;
    const rgbaTransPng = makeTestPng({
      width: 4,
      height: 2,
      colorType: 6,
      pixels: rgbaTransPixels,
      filterType: 1,
    });
    const rgbaTransMeta = inspectPngBuffer(rgbaTransPng);
    assert(
      rgbaTransMeta.valid &&
        rgbaTransMeta.hasAlphaChannel &&
        rgbaTransMeta.hasTransparentPixels &&
        rgbaTransMeta.transparentPixelCount === 3 &&
        rgbaTransMeta.fullyTransparentPixelCount === 2 &&
        rgbaTransMeta.minAlpha === 0 &&
        rgbaTransMeta.maxAlpha === 255,
      `RGBA transparent PNG counts (got ${JSON.stringify(rgbaTransMeta)})`
    );
    passed.push("png-rgba-transparent-exact-count");

    // 4. Binary PNG Indexed + tRNS
    const idxPng = makeTestPng({
      width: 2,
      height: 2,
      colorType: 3,
      pixels: Buffer.from([0, 1, 1, 0]),
      palette: [0, 0, 0, 255, 255, 255],
      trns: [0, 255],
    });
    const idxMeta = inspectPngBuffer(idxPng);
    assert(
      idxMeta.valid && idxMeta.hasAlphaChannel && idxMeta.hasTransparentPixels && idxMeta.transparentPixelCount === 2,
      "Indexed tRNS PNG"
    );
    passed.push("png-indexed-trns");

    // 5. Binary JPEG dimension parser
    const jpgBuf = makeTestJpeg(1530, 2720);
    const jpgMeta = inspectJpegBuffer(jpgBuf);
    assert(jpgMeta.valid && jpgMeta.width === 1530 && jpgMeta.height === 2720, "JPEG dims");
    passed.push("jpeg-sof0-dims");

    // 6. SVG structural parser
    const svgSample = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1920"><g id="bg"><image href="bg.png" width="1080" height="1920"/></g><g id="hud"><path d="M0 0 L10 10"/><text x="50" y="90">EV EXHAUST</text><image href="data:image/png;base64,AAAA"/></g></svg>`;
    const svgMeta = inspectSvgText(svgSample);
    assert(
      svgMeta.valid &&
        svgMeta.width === 1080 &&
        svgMeta.height === 1920 &&
        svgMeta.groupCount === 2 &&
        svgMeta.textCount === 1 &&
        svgMeta.pathCount === 1 &&
        svgMeta.imageTagCount === 2 &&
        svgMeta.embeddedDataUriImages === 1 &&
        svgMeta.linkedImageHrefs.length === 1 &&
        svgMeta.linkedImageHrefs[0] === "bg.png",
      "SVG structure"
    );
    passed.push("svg-structure-parser");

    // 7. End-to-end mock CLI subprocess tests (layers, svg, t2i, upscale, credits, negative cases)
    const mockReauth = path.join(tmpDir, "mock-reauth.mjs");
    const fixtureBgPath = path.join(tmpDir, "fixture_bg.png");
    const fixtureLayerPath = path.join(tmpDir, "fixture_hud.png");
    const fixtureSrcJpg = path.join(tmpDir, "source.jpg");
    fs.writeFileSync(fixtureBgPath, rgbaOpaquePng);
    fs.writeFileSync(fixtureLayerPath, rgbaTransPng);
    fs.writeFileSync(fixtureSrcJpg, jpgBuf);

    fs.writeFileSync(
      mockReauth,
      `import fs from "node:fs";
import path from "node:path";
const args = process.argv.slice(2);
const providers = args.filter(a => a === "--provider" || a.startsWith("--provider="));
if (args[0] === "image" && args[1] === "t2i") {
  if (providers.length !== 1 || args[args.indexOf("--provider") + 1] !== "flow") process.exit(90);
} else if (providers.length) process.exit(91);
const outIdx = args.indexOf("--out-dir") !== -1 ? args.indexOf("--out-dir") : args.indexOf("--out");
const outDir = outIdx !== -1 ? args[outIdx + 1] : null;
if (args[0] === "credits") {
  console.log("Profile: test\\nGoogle account: test@example.com\\nCredits: 25050");
  process.exit(0);
}
if (outDir) fs.mkdirSync(outDir, { recursive: true });
if (args[0] === "image" && args[1] === "layers") {
  fs.copyFileSync(${JSON.stringify(fixtureBgPath)}, path.join(outDir, "layer_0_background.png"));
  fs.copyFileSync(${JSON.stringify(fixtureLayerPath)}, path.join(outDir, "layer_1_hud.png"));
  console.log(JSON.stringify({ ok: true, mode: "layers", receivedArgs: args }));
} else if (args[0] === "image" && args[1] === "svg") {
  fs.writeFileSync(path.join(outDir, "scene_layered.svg"), ${JSON.stringify(svgSample)});
  fs.copyFileSync(${JSON.stringify(fixtureLayerPath)}, path.join(outDir, "bg.png"));
  console.log(JSON.stringify({ ok: true, mode: "svg", receivedArgs: args }));
} else if (args[0] === "image" && args[1] === "t2i") {
  fs.copyFileSync(${JSON.stringify(fixtureBgPath)}, path.join(outDir, "concept_0.png"));
  console.log(JSON.stringify({ ok: true, mode: "t2i", receivedArgs: args }));
} else if (args[0] === "image" && args[1] === "upscale") {
  fs.copyFileSync(${JSON.stringify(fixtureBgPath)}, path.join(outDir, "upscaled_8k.png"));
  console.log(JSON.stringify({ ok: true, mode: "upscale", receivedArgs: args }));
} else {
  console.error("Unexpected args: " + args.join(" "));
  process.exit(2);
}
`
    );

    const runSelfCli = (cliArgs) =>
      spawnSync(process.execPath, [__filename, ...cliArgs], {
        cwd: tmpDir,
        env: { ...process.env, GFLOW_BIN: "", GEMINI_API_KEY: "", SUPER_STITCH_REAUTH_SCRIPT: mockReauth },
        encoding: "utf8",
        windowsHide: true,
        timeout: 30000,
      });

    // 7a. layers E2E
    const layersOut = path.join(tmpDir, "out_layers");
    const rLayers = runSelfCli([
      "layers",
      fixtureSrcJpg,
      "--out-dir",
      layersOut,
      "--prompt",
      "Split background and HUD",
      "--reauth-script",
      mockReauth,
    ]);
    assert(rLayers.status === 0, `layers CLI failed: ${rLayers.stderr}`);
    const layersManifestPath = path.join(layersOut, MANIFEST_NAME);
    assert(fs.existsSync(layersManifestPath), "layers manifest created");
    const layersManifest = JSON.parse(fs.readFileSync(layersManifestPath, "utf8"));
    assert(
      layersManifest.checks.layersPassed === true &&
        layersManifest.checks.allRastersAligned === true &&
        layersManifest.checks.pngCount === 2 &&
        layersManifest.checks.pngWithTransparentPixelsCount === 1 &&
        layersManifest.gflowResult.receivedArgs.includes("--prompt"),
      `layers manifest validation: ${JSON.stringify(layersManifest.checks)}`
    );
    passed.push("cli-layers-e2e-manifest");

    // 7b. svg E2E
    const svgOut = path.join(tmpDir, "out_svg");
    const rSvg = runSelfCli([
      "svg",
      "HUD vector cockpit",
      "--image",
      fixtureSrcJpg,
      "--aspect",
      "9:16",
      "--embed",
      "--out-dir",
      svgOut,
      "--reauth-script",
      mockReauth,
    ]);
    assert(rSvg.status === 0, `svg CLI failed: ${rSvg.stderr}`);
    const svgManifest = JSON.parse(fs.readFileSync(path.join(svgOut, MANIFEST_NAME), "utf8"));
    assert(
      svgManifest.checks.svgPassed === true &&
        svgManifest.checks.svgCount === 1 &&
        svgManifest.gflowResult.receivedArgs.includes("--embed") &&
        svgManifest.gflowResult.receivedArgs.includes("--image"),
      "svg manifest validation"
    );
    passed.push("cli-svg-e2e-manifest");

    // 7c. t2i E2E (nano3 defaults)
    const t2iOut = path.join(tmpDir, "out_t2i");
    const rT2i = runSelfCli([
      "t2i",
      "Cyber cockpit UI",
      "--resolution",
      "2k",
      "--thinking-level",
      "high",
      "--out-dir",
      t2iOut,
      "--reauth-script",
      mockReauth,
    ]);
    assert(rT2i.status === 0, `t2i CLI failed: ${rT2i.stderr}`);
    const t2iManifest = JSON.parse(fs.readFileSync(path.join(t2iOut, MANIFEST_NAME), "utf8"));
    assert(
      t2iManifest.checks.valid === true &&
        t2iManifest.gflowResult.receivedArgs.includes("nano3") &&
        t2iManifest.gflowResult.receivedArgs.includes("9:16") &&
        t2iManifest.gflowResult.receivedArgs.includes("2k"),
      "t2i nano3 defaults & manifest"
    );
    passed.push("cli-t2i-nano3-e2e");

    // 7d. upscale E2E (8k)
    const upOut = path.join(tmpDir, "out_upscale");
    const rUp = runSelfCli([
      "upscale",
      "11111111-2222-3333-4444-555555555555",
      "--scale",
      "8k",
      "--out-dir",
      upOut,
      "--reauth-script",
      mockReauth,
    ]);
    assert(rUp.status === 0, `upscale CLI failed: ${rUp.stderr}`);
    const upManifest = JSON.parse(fs.readFileSync(path.join(upOut, MANIFEST_NAME), "utf8"));
    assert(upManifest.checks.valid && upManifest.gflowResult.receivedArgs.includes("8k"), "upscale 8k manifest");
    passed.push("cli-upscale-8k-e2e");

    // 7e. credits E2E
    const rCred = runSelfCli(["credits", "--reauth-script", mockReauth]);
    assert(rCred.status === 0 && rCred.stdout.includes("25050"), "credits parsing");
    passed.push("cli-credits-e2e");

    // 7f. Offline inspect E2E
    const rInspect = runSelfCli(["inspect", layersOut, "--no-manifest"]);
    assert(rInspect.status === 0 && rInspect.stdout.includes("layer_1_hud.png"), "offline inspect");
    passed.push("cli-inspect-offline");

    // 7g. Negative edge cases: missing local file & unknown command
    const rMissing = runSelfCli(["layers", path.join(tmpDir, "does-not-exist.jpg"), "--reauth-script", mockReauth]);
    assert(rMissing.status !== 0 && /not found/i.test(rMissing.stderr), "missing source fails fast");
    const rBadCmd = runSelfCli(["nonexistent-subcmd"]);
    assert(rBadCmd.status !== 0, "unknown command exits non-zero");
    passed.push("edge-negative-guards");

    testOfflineCommands(tmpDir, runSelfCli, passed);
    for (const args of [["--provider", "flow"], ["--provider=flow"], ["--provider=FLOW", "--provider", "flow"]]) {
      const explicit = runSelfCli(["t2i", "test", ...args, "--out", t2iOut, "--reauth-script", mockReauth]);
      assert(explicit.status === 0, `explicit flow: ${explicit.stderr}`);
      const manifest = JSON.parse(explicit.stdout);
      assert(manifest.prompt === "test" && manifest.gflowResult.receivedArgs[2] === "test" &&
        manifest.outDir === t2iOut.replace(/\\/g, "/"), "prompt and --out preserved");
    }
    passed.push("provider-flow-explicit-accepted");

    const marker = path.join(tmpDir, "invoked");
    const rejectMock = path.join(tmpDir, "mock-marker.mjs");
    fs.writeFileSync(rejectMock, `import fs from "node:fs"; fs.writeFileSync(${JSON.stringify(marker)}, "called"); process.exit(99);`);
    for (const args of [["--provider", "gemini"], ["--provider=gemini"], ["--provider", "gemini", "--provider", "flow"],
      ["--help", "--provider="], ["--provider", "other", "--self-test"], ["--provider"]]) {
      const rejected = runSelfCli(["t2i", "test", "--reauth-script", rejectMock, ...args]);
      assert(rejected.status === 1 && /--provider flow/.test(rejected.stderr) && !fs.existsSync(marker),
        `provider guard before spawn: ${args.join(" ")}`);
    }
    passed.push("provider-gemini-blocked-guard");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  assert(!fs.existsSync(tmpDir), "self-test temp dir cleanup receipt failed");
  passed.push("selftest-cleanup-receipt");

  console.log(
    JSON.stringify(
      {
        status: "PASS",
        passedCount: passed.length,
        tests: passed,
        tempDirCleaned: !fs.existsSync(tmpDir),
      },
      null,
      2
    )
  );
}

function main() {
  const { positionals, opts } = parseCliArgs(process.argv.slice(2));
  if (opts.help || (positionals.length === 0 && !opts.selfTest)) {
    process.stdout.write(USAGE);
    process.exit(0);
  }
  if (opts.selfTest) {
    runSelfTest();
    process.exit(0);
  }

  const cmd = positionals[0];
  const reauthScript = opts.reauthScript || DEFAULT_REAUTH_SCRIPT;

  if (cmd === "help") {
    process.stdout.write(USAGE);
    process.exit(0);
  }

  if (cmd === "check-contrast") {
    if (!opts.image || positionals.length !== 1) throw new TypeError("check-contrast requires --image <png>");
    const report = checkPixelContrast(readLocalPng(opts.image), parseRegions(opts), opts);
    console.log(JSON.stringify({ command: cmd, image: opts.image, ...report }, null, 2));
    process.exitCode = report.pass ? 0 : 1;
    return;
  }

  if (cmd === "clean-rgba" || cmd === "inspect-alpha") {
    if (positionals.length !== (opts.src ? 1 : 2)) throw new TypeError(`${cmd} requires exactly one local PNG`);
    const source = opts.src ?? positionals[1];
    const image = readLocalPng(source);
    if (cmd === "inspect-alpha") {
      console.log(JSON.stringify({ ok: true, command: cmd, source, ...inspectAlphaBounds(image) }, null, 2));
      return;
    }
    if (!opts.outRaw) throw new TypeError("clean-rgba requires --out <file.png>");
    const cleaned = cleanRgbaLayer(image, { ...opts, bleedRgb: opts.bleed });
    writeLayerFiles(cleaned, opts);
    const { removedPixels, bleedRgb, minNeighbors, windowRadius } = cleaned;
    console.log(JSON.stringify({
      ok: true, command: cmd, source, out: opts.outRaw, splitLeft: opts.splitLeft, splitRight: opts.splitRight,
      removedPixels, bleedRgb, minNeighbors, windowRadius, flipX: Boolean(opts.flipX), ...inspectAlphaBounds(cleaned),
    }, null, 2));
    return;
  }

  if (cmd === "credits") {
    const gflowArgs = ["credits", "user"];
    if (opts.profile) gflowArgs.push("--profile", opts.profile);
    const res = runReauthGflow(reauthScript, gflowArgs, 120000);
    if (res.stderr) process.stderr.write(res.stderr);
    const creditsMatch = res.stdout.match(/Credits:\s*([0-9,]+)/i);
    const accountMatch = res.stdout.match(/Google account:\s*(\S+)/i);
    const profileMatch = res.stdout.match(/Profile:\s*(\S+)/i);
    console.log(
      JSON.stringify(
        {
          command: "credits",
          exitCode: res.status,
          profile: profileMatch ? profileMatch[1] : null,
          account: accountMatch ? accountMatch[1] : null,
          credits: creditsMatch ? Number(creditsMatch[1].replace(/,/g, "")) : null,
          raw: res.stdout.trim(),
        },
        null,
        2
      )
    );
    process.exit(res.status);
  }

  if (cmd === "inspect") {
    const target = ensureLocalSourceExists(positionals[1], "inspect target");
    const stat = fs.statSync(target);
    if (stat.isFile()) {
      const info = inspectAssetFile(target, path.dirname(target));
      console.log(JSON.stringify(info, null, 2));
      process.exit(info.valid ? 0 : 1);
    }
    const manifest = buildManifest({ command: "inspect", outDir: target, gflowExitCode: 0 });
    if (!opts.noManifest) {
      const manifestOut = opts.manifestPath ? path.resolve(opts.manifestPath) : path.join(target, MANIFEST_NAME);
      fs.writeFileSync(manifestOut, JSON.stringify(manifest, null, 2) + "\n", "utf8");
    }
    console.log(JSON.stringify(manifest, null, 2));
    process.exit(manifest.checks.valid ? 0 : 1);
  }

  if (cmd === "t2i") {
    const prompt = positionals.slice(1).join(" ").trim();
    if (!prompt) throw new Error("t2i requires a text <prompt>");
    const outDir = path.resolve(opts.outDir || path.join(process.cwd(), "super-stitch-t2i"));
    fs.mkdirSync(outDir, { recursive: true });
    const gflowArgs = [
      "image",
      "t2i",
      prompt,
      "--provider",
      "flow",
      "--model",
      opts.model || "nano3",
      "--aspect",
      opts.aspect || "9:16",
      "--out",
      outDir,
      "--json",
    ];
    if (opts.count) gflowArgs.push("-n", String(opts.count));
    if (opts.resolution) gflowArgs.push("--resolution", opts.resolution);
    if (opts.thinkingLevel) gflowArgs.push("--thinking-level", opts.thinkingLevel);
    appendCommonGflowOpts(gflowArgs, opts);

    const res = runReauthGflow(reauthScript, gflowArgs);
    if (res.stderr) process.stderr.write(res.stderr);
    const manifest = buildManifest({
      command: "t2i",
      outDir,
      prompt,
      gflowArgs,
      gflowExitCode: res.status,
      gflowParsedJson: tryParseJson(res.stdout),
    });
    if (!opts.noManifest) {
      fs.writeFileSync(path.join(outDir, MANIFEST_NAME), JSON.stringify(manifest, null, 2) + "\n", "utf8");
    }
    console.log(JSON.stringify(manifest, null, 2));
    process.exit(res.status === 0 && manifest.checks.valid ? 0 : res.status || 1);
  }

  if (cmd === "layers") {
    const source = ensureLocalSourceExists(positionals[1], "layers source");
    const outDir = path.resolve(opts.outDir || path.join(process.cwd(), "super-stitch-layers"));
    fs.mkdirSync(outDir, { recursive: true });
    const gflowArgs = ["image", "layers", source, "--out-dir", outDir, "--json"];
    if (opts.prompt) gflowArgs.push("--prompt", opts.prompt);
    appendCommonGflowOpts(gflowArgs, opts);

    const res = runReauthGflow(reauthScript, gflowArgs);
    if (res.stderr) process.stderr.write(res.stderr);
    const manifest = buildManifest({
      command: "layers",
      outDir,
      source,
      prompt: opts.prompt || null,
      gflowArgs,
      gflowExitCode: res.status,
      gflowParsedJson: tryParseJson(res.stdout),
    });
    if (!opts.noManifest) {
      fs.writeFileSync(path.join(outDir, MANIFEST_NAME), JSON.stringify(manifest, null, 2) + "\n", "utf8");
    }
    console.log(JSON.stringify(manifest, null, 2));
    process.exit(res.status === 0 && manifest.checks.valid ? 0 : res.status || 1);
  }

  if (cmd === "svg") {
    const prompt = positionals.slice(1).join(" ").trim();
    if (!prompt) throw new Error("svg requires a text <prompt>");
    const outDir = path.resolve(opts.outDir || path.join(process.cwd(), "super-stitch-svg"));
    fs.mkdirSync(outDir, { recursive: true });
    const gflowArgs = ["image", "svg", prompt, "--out-dir", outDir, "--json"];
    let baseImg = null;
    if (opts.image) {
      baseImg = ensureLocalSourceExists(opts.image, "--image");
      gflowArgs.push("--image", baseImg);
    }
    for (const r of opts.refs) {
      gflowArgs.push("--ref", ensureLocalSourceExists(r, "--ref"));
    }
    if (opts.aspect) gflowArgs.push("--aspect", opts.aspect);
    if (opts.embed === true) gflowArgs.push("--embed");
    if (opts.embed === false) gflowArgs.push("--no-embed");
    appendCommonGflowOpts(gflowArgs, opts);

    const res = runReauthGflow(reauthScript, gflowArgs);
    if (res.stderr) process.stderr.write(res.stderr);
    const manifest = buildManifest({
      command: "svg",
      outDir,
      source: baseImg,
      prompt,
      gflowArgs,
      gflowExitCode: res.status,
      gflowParsedJson: tryParseJson(res.stdout),
    });
    if (!opts.noManifest) {
      fs.writeFileSync(path.join(outDir, MANIFEST_NAME), JSON.stringify(manifest, null, 2) + "\n", "utf8");
    }
    console.log(JSON.stringify(manifest, null, 2));
    process.exit(res.status === 0 && manifest.checks.valid ? 0 : res.status || 1);
  }

  if (cmd === "upscale") {
    const mediaId = positionals[1];
    if (!mediaId) throw new Error("upscale requires <mediaId>");
    const scale = (opts.scale || "2k").toLowerCase();
    if (!["2k", "4k", "8k"].includes(scale)) {
      throw new Error(`Invalid --scale ${scale} (expected 2k, 4k, or 8k)`);
    }
    const outDir = path.resolve(opts.outDir || path.join(process.cwd(), "super-stitch-upscale"));
    fs.mkdirSync(outDir, { recursive: true });
    const gflowArgs = ["image", "upscale", mediaId, "--scale", scale, "--out", outDir, "--json"];
    appendCommonGflowOpts(gflowArgs, opts, { includeVisibility: false });

    const res = runReauthGflow(reauthScript, gflowArgs);
    if (res.stderr) process.stderr.write(res.stderr);
    const manifest = buildManifest({
      command: "upscale",
      outDir,
      source: mediaId,
      gflowArgs,
      gflowExitCode: res.status,
      gflowParsedJson: tryParseJson(res.stdout),
    });
    if (!opts.noManifest) {
      fs.writeFileSync(path.join(outDir, MANIFEST_NAME), JSON.stringify(manifest, null, 2) + "\n", "utf8");
    }
    console.log(JSON.stringify(manifest, null, 2));
    process.exit(res.status === 0 && manifest.checks.valid ? 0 : res.status || 1);
  }

  throw new Error(`Unknown command: ${cmd}. Run --help for usage.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`[super-stitch-assets] ERROR: ${err.message || err}\n`);
    process.exit(1);
  }
}
