#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const SKIP_DIRS = new Set(['.git', 'node_modules', 'build', '.gradle', 'dist', '.next', 'out', 'coverage', 'test', 'androidTest', 'test-harness', '__tests__', 'fixtures']);
const UI_EXTS = new Set(['.kt', '.tsx', '.jsx', '.html']);
const THEME_FILE_RE = /(?:^|\/)(?:ui)?(?:theme|tokens?|palette|colors?)\.(?:kt|ts|tsx|js|jsx|css)$/i;
const BRAND_FILE_RE = /(?:brand|credit|emblem|logo|introemblem)/i;
const TEST_FILE_RE = /(?:Test\.kt|\.(?:test|spec)\.[jt]sx?)$/i;
const SCREEN_FILE_RE = /(?:Screen\.kt|(?:Page|Screen|View|Tab)\.[jt]sx|\.html)$/i;
const NON_SEARCH_CTX_RE = /\b(?:KeyboardType\.Uri|KeyboardType\.Email|KeyboardType\.Password|PasswordVisualTransformation|ROOM_URL)\b|방송\s*링크|type\s*=\s*["'](?:email|password|url|tel|hidden|checkbox|radio)["']/i;
const SEARCH_CTX_RE = /\b(?:ImeAction\.Search|onSearch|SEARCH_INPUT|DISCOVERY_SEARCH|searchQuery)\b|(?:placeholder|aria-label|name|id)\s*=\s*["'][^"']*(?:search|검색|find|query|탐색)[^"']*["']|type\s*=\s*["']search["']|검색|UiIcons\.Search|Icons\.\w+\.Search/i;
const ALLOW_COLOR_COMMENT_RE = /hb8-allow-color:\s*\S+/i;
const ROLE_NAME_PATTERNS = [
  ['search-bar', /(?:Search|Discovery|Query|Find)(?:Bar|Input|Field|Box|Pill)$/i, true],
  ['filter-chip', /(?:Filter|Category|Platform|Tag|Shared)Chip$/i, true],
  ['content-card', /(?:Shared|App|Common|Broadcast|Item|Content|Feed|Product|Media)\w*Card$/, false],
];
const ROLE_SHARED_NAME = { 'search-bar': 'SharedSearchBar', 'filter-chip': 'SharedFilterChip', 'content-card': 'SharedContentCard' };
const toPosix = p => p.replace(/\\/g, '/');
const normHex = h => {
  const m = String(h).trim().match(/^(?:0x|#)?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (!m) return null;
  const r = m[1].toUpperCase();
  return r.length === 3 ? `#FF${r[0]}${r[0]}${r[1]}${r[1]}${r[2]}${r[2]}` : (r.length === 8 ? `#${r}` : `#FF${r}`);
};

function walkFiles(dir, root, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isDirectory()) { if (!SKIP_DIRS.has(ent.name)) walkFiles(path.join(dir, ent.name), root, out); continue; }
    const ext = path.extname(ent.name).toLowerCase();
    if (!UI_EXTS.has(ext) && !THEME_FILE_RE.test(ent.name)) continue;
    const full = path.join(dir, ent.name), rel = toPosix(path.relative(root, full));
    if (!TEST_FILE_RE.test(rel)) out.push({ full, rel, ext });
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

function readParenBlock(lines, startIdx, maxLines = 36) {
  let depth = 0, opened = false;
  const buf = [];
  for (let i = startIdx; i < Math.min(lines.length, startIdx + maxLines); i++) {
    buf.push(lines[i]);
    for (const ch of lines[i]) { if (ch === '(') { depth++; opened = true; } else if (ch === ')') depth--; }
    if (opened && depth <= 0) break;
  }
  return buf.join('\n');
}

function readOpenTag(lines, startIdx, startCol, maxLines = 12) {
  let quote = null, brace = 0, out = '';
  for (let li = startIdx; li < Math.min(lines.length, startIdx + maxLines); li++) {
    const seg = li === startIdx ? lines[li].slice(startCol) : lines[li];
    for (let ci = 0; ci < seg.length; ci++) {
      const ch = seg[ci];
      out += ch;
      if (quote) { if (ch === quote && seg[ci - 1] !== '\\') quote = null; }
      else if (ch === '"' || ch === "'" || ch === '`') quote = ch;
      else if (ch === '{') brace++;
      else if (ch === '}' && brace > 0) brace--;
      else if (ch === '>' && brace === 0) return out;
    }
    out += ' ';
  }
  return out;
}

const composeStyleSig = block => {
  const shape = block.match(/shape\s*=\s*([A-Za-z_]\w*(?:\([^)]*\))?)/)?.[1]?.replace(/\s+/g, '') || 'default-shape';
  const border = block.match(/border\s*=\s*([A-Za-z_]\w*(?:\([^)]*\))?)/)?.[1]?.replace(/\s+/g, '') || '';
  return border ? `${shape}|${border}` : shape;
};
const webStyleSig = tag => {
  const cls = tag.match(/class(?:Name)?\s*=\s*["']([^"']+)["']/)?.[1]?.trim().replace(/\s+/g, ' ') || '';
  const sty = tag.match(/style\s*=\s*(?:\{\{([^}]+)\}\}|["']([^"']+)["'])/);
  return [cls, (sty?.[1] || sty?.[2] || '').trim().replace(/\s+/g, ' ')].filter(Boolean).join('|') || 'unstyled';
};
const matchComponentRole = (name, visibility) => {
  for (const [role, re, allowPrivate] of ROLE_NAME_PATTERNS) if (re.test(name) && (allowPrivate || visibility !== 'private')) return role;
  return null;
};

function scanCompose(file, lines, inventory, rawUses) {
  if (!/@Composable\b|androidx\.compose\b/.test(lines.join('\n'))) return;
  const isScreen = SCREEN_FILE_RE.test(file.rel);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fn = line.match(/\b(private\s+|internal\s+|public\s+)?fun\s+([A-Z][A-Za-z0-9_]*)\s*\(/);
    const hasAnn = /@Composable\b/.test(line) || (i > 0 && /@Composable\b/.test(lines[i - 1])) || (i > 1 && /@Composable\b/.test(lines[i - 2]));
    if (fn && hasAnn) {
      const visibility = (fn[1] || 'public').trim(), role = matchComponentRole(fn[2], visibility);
      if (role) {
        const body = lines.slice(i, Math.min(lines.length, i + 55)).join('\n');
        const shape = /CircleShape/.test(body) ? 'CircleShape/pill' : /RoundedCornerShape/.test(body) ? 'RoundedCornerShape' : 'custom';
        inventory.push({ role, platform: 'compose', name: fn[2], file: file.rel, line: i + 1, visibility, shape });
      }
    }
    if (!isScreen) continue;
    const rawTf = line.match(/\b(OutlinedTextField|TextField|BasicTextField)\s*\(/);
    if (rawTf) {
      const block = readParenBlock(lines, i);
      if (SEARCH_CTX_RE.test(block) && !NON_SEARCH_CTX_RE.test(block)) rawUses.push({ role: 'search-bar', platform: 'compose', primitive: rawTf[1], signature: composeStyleSig(block), file: file.rel, line: i + 1 });
    }
    const rawChip = line.match(/\b(FilterChip|AssistChip|InputChip|SuggestionChip)\s*\(/);
    if (rawChip) rawUses.push({ role: 'filter-chip', platform: 'compose', primitive: rawChip[1], signature: composeStyleSig(readParenBlock(lines, i)), file: file.rel, line: i + 1 });
    const rawCard = line.match(/\b(Card|ElevatedCard|OutlinedCard)\s*\(/);
    if (rawCard && !/\bShared\w*Card\b/.test(line)) rawUses.push({ role: 'content-card', platform: 'compose', primitive: rawCard[1], signature: composeStyleSig(readParenBlock(lines, i)), file: file.rel, line: i + 1 });
  }
}

function scanWeb(file, lines, inventory, rawUses) {
  const isShared = /(?:^|\/)(?:components?|ui|shared)\//i.test(file.rel) && !SCREEN_FILE_RE.test(file.rel);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], decl = line.match(/(?:export\s+(?:default\s+)?)?(?:function|const)\s+([A-Z][A-Za-z0-9_]*)\b/);
    if (decl) {
      const role = matchComponentRole(decl[1], isShared ? 'shared' : 'local');
      if (role) inventory.push({ role, platform: 'web', name: decl[1], file: file.rel, line: i + 1, visibility: isShared ? 'shared' : 'local', shape: 'component' });
    }
    if (isShared) continue;
    for (const m of line.matchAll(/<(input|button|div)\b/gi)) {
      const tag = readOpenTag(lines, i, m.index), kind = m[1].toLowerCase();
      if (kind === 'input' && SEARCH_CTX_RE.test(tag) && !NON_SEARCH_CTX_RE.test(tag)) rawUses.push({ role: 'search-bar', platform: 'web', primitive: '<input>', signature: webStyleSig(tag), file: file.rel, line: i + 1 });
      else if (kind === 'button' && /(?:class(?:Name)?\s*=\s*["'][^"']*\b(?:chip|filter-chip|pill-chip)\b|data-role\s*=\s*["']filter-chip["'])/i.test(tag)) rawUses.push({ role: 'filter-chip', platform: 'web', primitive: '<button>', signature: webStyleSig(tag), file: file.rel, line: i + 1 });
      else if (kind === 'div' && /(?:class(?:Name)?\s*=\s*["'][^"']*\b(?:content-card|item-card|broadcast-card|product-card)\b|data-role\s*=\s*["']content-card["'])/i.test(tag)) rawUses.push({ role: 'content-card', platform: 'web', primitive: '<div>', signature: webStyleSig(tag), file: file.rel, line: i + 1 });
    }
  }
}

function scanColors(file, lines, cfg, themeFiles, violations) {
  if (!cfg.checkColors || THEME_FILE_RE.test(file.rel) || BRAND_FILE_RE.test(file.rel) || cfg.allowColorFiles.some(re => re.test(file.rel))) return;
  const themeHint = themeFiles[0] || 'project theme/token file';
  const re = file.ext === '.kt' ? /Color\(\s*(0x[0-9A-Fa-f]{6,8})\s*\)/g : /(?:(?:color|background(?:-color)?|border(?:-color)?|fill|stroke|outline-color)\s*[:=]\s*['"]?|\b(?:bg|text|border|ring|fill|stroke)-\[)(#[0-9A-Fa-f]{3,8})\b/gi;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (ALLOW_COLOR_COMMENT_RE.test(line) || (i > 0 && ALLOW_COLOR_COMMENT_RE.test(lines[i - 1]))) continue;
    for (const m of line.matchAll(re)) {
      const lit = m[1], canon = normHex(lit);
      if (canon && cfg.allowHexes.has(canon)) continue;
      violations.push({
        rule: 'HARDCODED_COLOR_LITERAL', hb: 'HB8', severity: 'hard', role: 'theme-token',
        file: file.rel, line: i + 1, found: lit, referenceComponent: themeHint, referenceFile: themeFiles[0] || null, referenceLine: null,
        message: `Hardcoded color literal ${lit} outside theme/token file.`,
        remediation: `Replace ${lit} at ${file.rel}:${i + 1} with a semantic token from ${themeHint} (or add an explicit brand allowlist entry).`,
      });
    }
  }
}

function evaluateDivergence(inventory, rawUses, violations) {
  for (const role of ['search-bar', 'filter-chip', 'content-card']) {
    for (const platform of ['compose', 'web']) {
      const refs = inventory.filter(c => c.role === role && c.platform === platform);
      const raws = rawUses.filter(r => r.role === role && r.platform === platform);
      if (refs.length > 0) {
        const canonical = refs.find(r => r.visibility !== 'private') || refs[0];
        for (const raw of raws) {
          if (raw.file === canonical.file) continue;
          const remediation = canonical.visibility === 'private'
            ? `Extract/promote ${canonical.name} (${canonical.file}:${canonical.line}) into a shared component and replace raw ${raw.primitive} at ${raw.file}:${raw.line}.`
            : `Replace raw ${raw.primitive} at ${raw.file}:${raw.line} with shared component ${canonical.name} (${canonical.file}:${canonical.line}).`;
          violations.push({
            rule: 'CROSS_SCREEN_COMPONENT_DIVERGENCE', hb: 'HB8', severity: 'hard', role, file: raw.file, line: raw.line, found: raw.primitive,
            referenceComponent: canonical.name, referenceFile: canonical.file, referenceLine: canonical.line,
            message: `Sibling screen uses raw ${raw.primitive} for ${role} while ${canonical.file}:${canonical.line} defines ${canonical.name} (${canonical.shape}).`,
            remediation,
          });
        }
      } else if (new Set(raws.map(r => r.file)).size >= 2) {
        const anchor = raws[0], sharedTarget = ROLE_SHARED_NAME[role];
        for (const raw of raws.filter(r => r.file !== anchor.file)) {
          const styleDiff = raw.primitive !== anchor.primitive || raw.signature !== anchor.signature;
          const detail = styleDiff
            ? `${anchor.file}:${anchor.line} (${anchor.primitive}, ${anchor.signature}) vs ${raw.file}:${raw.line} (${raw.primitive}, ${raw.signature})`
            : `duplicated raw ${raw.primitive} across ${anchor.file}:${anchor.line} and ${raw.file}:${raw.line}`;
          violations.push({
            rule: 'CROSS_SCREEN_COMPONENT_DIVERGENCE', hb: 'HB8', severity: 'hard', role, file: raw.file, line: raw.line, found: `${raw.primitive} (${raw.signature})`,
            referenceComponent: sharedTarget, referenceFile: anchor.file, referenceLine: anchor.line,
            message: `Sibling screens duplicate/diverge on raw ${role}: ${detail}.`,
            remediation: `Extract a single shared ${sharedTarget} component and replace raw ${raw.primitive} at both ${anchor.file}:${anchor.line} and ${raw.file}:${raw.line}.`,
          });
        }
      }
    }
  }
}

export function analyzeProject(options) {
  const root = path.resolve(options.root);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error(`ROOT_NOT_FOUND:${root}`);
  const cfg = { checkColors: options.checkColors !== false, allowHexes: new Set((options.allowHexes || []).map(normHex).filter(Boolean)), allowColorFiles: (options.allowColorFiles || []).map(p => (p instanceof RegExp ? p : new RegExp(p, 'i'))) };
  const files = walkFiles(root, root), themeFiles = files.filter(f => THEME_FILE_RE.test(f.rel)).map(f => f.rel);
  const uiFiles = files.filter(f => UI_EXTS.has(f.ext)), inventory = [], rawUses = [], violations = [];
  for (const file of uiFiles) {
    const lines = fs.readFileSync(file.full, 'utf8').split(/\r?\n/);
    if (file.ext === '.kt') scanCompose(file, lines, inventory, rawUses);
    else scanWeb(file, lines, inventory, rawUses);
    scanColors(file, lines, cfg, themeFiles, violations);
  }
  evaluateDivergence(inventory, rawUses, violations);
  const byRule = { CROSS_SCREEN_COMPONENT_DIVERGENCE: 0, HARDCODED_COLOR_LITERAL: 0 };
  for (const v of violations) byRule[v.rule] = (byRule[v.rule] || 0) + 1;
  return {
    schema: 'visual-qa-component-consistency-v1', root: toPosix(root), status: violations.length === 0 ? 'PASS' : 'FAIL',
    summary: { scannedFiles: uiFiles.length, screenFiles: uiFiles.filter(f => SCREEN_FILE_RE.test(f.rel)).length, sharedComponentsDetected: inventory.length, themeFilesDetected: themeFiles.length, totalViolations: violations.length, byRule },
    themeFiles, sharedInventory: inventory, violations,
  };
}

if (import.meta.main) {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: { root: { type: 'string' }, 'allow-hex': { type: 'string', multiple: true }, 'allow-color-file': { type: 'string', multiple: true }, 'brand-allowlist': { type: 'string' }, 'no-colors': { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h', default: false } },
    });
    if (values.help) { console.log('Usage: node check-component-consistency.mjs --root <dir> [--allow-hex <hex>] [--allow-color-file <regex>] [--brand-allowlist <json>] [--no-colors]'); process.exit(0); }
    const root = values.root || positionals[0];
    if (!root) { console.error(JSON.stringify({ schema: 'visual-qa-component-consistency-v1', status: 'ERROR', error: 'MISSING_ROOT' })); process.exit(2); }
    const bl = values['brand-allowlist'] ? JSON.parse(fs.readFileSync(values['brand-allowlist'], 'utf8')) : {};
    const report = analyzeProject({ root, checkColors: !values['no-colors'], allowHexes: [...(values['allow-hex'] || []), ...(Array.isArray(bl.hex) ? bl.hex : [])], allowColorFiles: [...(values['allow-color-file'] || []), ...(Array.isArray(bl.files) ? bl.files : [])] });
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.status === 'PASS' ? 0 : 1;
  } catch (err) {
    console.error(JSON.stringify({ schema: 'visual-qa-component-consistency-v1', status: 'ERROR', error: err instanceof Error ? err.message : String(err) }));
    process.exitCode = 2;
  }
}
