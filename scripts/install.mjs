#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, "..");

const SKIP_DIRS = new Set([".git", "node_modules", "__pycache__", ".venv"]);

export function loadCatalog(repoRoot = REPO_ROOT) {
  const raw = fs.readFileSync(path.join(repoRoot, "modules.json"), "utf8");
  return JSON.parse(raw);
}

export function flattenBundledItems(catalog) {
  const groups = ["rules", "runtime", "templates", "skills"];
  const items = [];
  for (const group of groups) {
    const list = catalog.bundled?.[group] ?? [];
    for (const entry of list) {
      items.push({ ...entry, group });
    }
  }
  return items;
}

export function parseArgs(argv) {
  const opts = {
    list: false,
    preset: null,
    only: null,
    target: os.homedir(),
    dryRun: true,
    apply: false,
    check: false,
    json: false,
    help: false
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--list") {
      opts.list = true;
    } else if (arg === "--dry-run") {
      opts.dryRun = true;
      opts.apply = false;
    } else if (arg === "--apply") {
      opts.apply = true;
      opts.dryRun = false;
    } else if (arg === "--check") {
      opts.check = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--preset") {
      const val = argv[++i];
      if (!val || !["full", "lite"].includes(val)) {
        throw new Error(`Invalid --preset value: ${val ?? "(missing)"}. Expected "full" or "lite".`);
      }
      opts.preset = val;
    } else if (arg.startsWith("--preset=")) {
      const val = arg.slice("--preset=".length);
      if (!["full", "lite"].includes(val)) {
        throw new Error(`Invalid --preset value: ${val}. Expected "full" or "lite".`);
      }
      opts.preset = val;
    } else if (arg === "--only") {
      const val = argv[++i];
      if (!val) throw new Error("--only requires a comma-separated list.");
      opts.only = val.split(",").map((s) => s.trim()).filter(Boolean);
    } else if (arg.startsWith("--only=")) {
      opts.only = arg.slice("--only=".length).split(",").map((s) => s.trim()).filter(Boolean);
    } else if (arg === "--target") {
      const val = argv[++i];
      if (!val) throw new Error("--target requires a directory path.");
      opts.target = path.resolve(val);
    } else if (arg.startsWith("--target=")) {
      opts.target = path.resolve(arg.slice("--target=".length));
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return opts;
}

export function selectBundledItems(catalog, { preset, only }) {
  const all = flattenBundledItems(catalog);
  if (only && only.length > 0) {
    const selected = [];
    const seen = new Set();
    for (const token of only) {
      let matched = false;
      for (const item of all) {
        const shortName = item.id.includes(":") ? item.id.split(":")[1] : item.id;
        if (
          token === item.group ||
          token === item.id ||
          token === shortName ||
          (token === "py-headless" && item.id === "runtime:py-headless")
        ) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            selected.push(item);
          }
          matched = true;
        }
      }
      if (!matched) {
        throw new Error(`Unknown --only selector: "${token}". Run --list to view valid groups and IDs.`);
      }
    }
    return selected;
  }

  const effectivePreset = preset || "full";
  return all.filter((item) => Array.isArray(item.presets) && item.presets.includes(effectivePreset));
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function expandFiles(repoRoot, item, targetRoot) {
  const srcBase = path.join(repoRoot, item.path);
  const dstBase = path.join(targetRoot, item.targetRel);
  const stat = fs.statSync(srcBase);
  if (stat.isFile()) {
    return [{ itemId: item.id, src: srcBase, dst: dstBase, rel: item.targetRel }];
  }

  const pairs = [];
  function walk(curSrc) {
    const entries = fs.readdirSync(curSrc, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      if (ent.isDirectory()) {
        if (SKIP_DIRS.has(ent.name)) continue;
        walk(path.join(curSrc, ent.name));
      } else {
        if (/\.bak/i.test(ent.name)) continue;
        const fullSrc = path.join(curSrc, ent.name);
        const relInside = path.relative(srcBase, fullSrc);
        pairs.push({
          itemId: item.id,
          src: fullSrc,
          dst: path.join(dstBase, relInside),
          rel: path.join(item.targetRel, relInside).replace(/\\/g, "/")
        });
      }
    }
  }
  walk(srcBase);
  return pairs;
}

export function runInstaller(opts, repoRoot = REPO_ROOT) {
  const catalog = loadCatalog(repoRoot);

  if (opts.list) {
    return {
      mode: "list",
      presets: catalog.presets,
      bundled: flattenBundledItems(catalog).map((i) => ({
        id: i.id,
        group: i.group,
        presets: i.presets,
        targetRel: i.targetRel,
        summary: i.summary
      })),
      modules: catalog.modules.map((m) => ({
        id: m.id,
        displayName: m.displayName,
        repo: m.repo,
        plannedRename: m.plannedRename ?? null,
        presets: m.presets,
        status: m.status,
        summary: m.summary
      }))
    };
  }

  const items = selectBundledItems(catalog, opts);
  const filePairs = items.flatMap((item) => expandFiles(repoRoot, item, opts.target));

  if (opts.check) {
    let matched = 0;
    const missing = [];
    const drifted = [];
    for (const pair of filePairs) {
      if (!fs.existsSync(pair.dst)) {
        missing.push(pair.rel);
        continue;
      }
      if (sha256File(pair.src) === sha256File(pair.dst)) {
        matched++;
      } else {
        drifted.push(pair.rel);
      }
    }
    return {
      mode: "check",
      target: opts.target,
      selectedItems: items.map((i) => i.id),
      totalFiles: filePairs.length,
      matched,
      missing,
      drifted,
      ok: missing.length === 0 && drifted.length === 0
    };
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const actions = [];
  const backups = [];
  let created = 0;
  let updated = 0;
  let unchanged = 0;

  for (const pair of filePairs) {
    const srcHash = sha256File(pair.src);
    const exists = fs.existsSync(pair.dst);
    let action = "CREATE";
    if (exists) {
      const dstHash = sha256File(pair.dst);
      action = dstHash === srcHash ? "UNCHANGED" : "UPDATE";
    }

    if (action === "CREATE") created++;
    else if (action === "UPDATE") updated++;
    else unchanged++;

    let backupPath = null;
    if (opts.apply && action !== "UNCHANGED") {
      fs.mkdirSync(path.dirname(pair.dst), { recursive: true });
      if (action === "UPDATE") {
        backupPath = `${pair.dst}.bak-${timestamp}`;
        fs.copyFileSync(pair.dst, backupPath);
        backups.push(backupPath);
      }
      fs.copyFileSync(pair.src, pair.dst);
    }

    actions.push({ itemId: pair.itemId, rel: pair.rel, action, backupPath });
  }

  return {
    mode: opts.apply ? "apply" : "dry-run",
    target: opts.target,
    selectedItems: items.map((i) => i.id),
    totalFiles: filePairs.length,
    created,
    updated,
    unchanged,
    backups,
    actions
  };
}

function formatTextReport(result) {
  if (result.mode === "list") {
    const lines = ["=== Bundled Harness Components ==="];
    for (const item of result.bundled) {
      lines.push(`- ${item.id} [${item.presets.join(",")}] -> ${item.targetRel}`);
    }
    lines.push("", "=== Companion Extension Modules (modules.json) ===");
    for (const mod of result.modules) {
      const suffix = mod.plannedRename ? ` (planned rename: ${mod.plannedRename})` : "";
      const repoText = mod.repo ?? `(${mod.status})`;
      lines.push(`- ${mod.id} [${mod.presets.join(",")}] : ${repoText}${suffix}`);
    }
    return lines.join("\n");
  }

  if (result.mode === "check") {
    const lines = [
      `Drift check against ${result.target}: ${result.matched}/${result.totalFiles} matched, ${result.missing.length} missing, ${result.drifted.length} drifted.`
    ];
    for (const m of result.missing) lines.push(`  MISSING: ${m}`);
    for (const d of result.drifted) lines.push(`  DRIFTED: ${d}`);
    return lines.join("\n");
  }

  const header = result.mode === "apply" ? "Applied" : "Dry-run";
  const lines = [
    `${header} (${result.selectedItems.length} components, ${result.totalFiles} files) -> ${result.target}`,
    `Summary: ${result.created} create, ${result.updated} update, ${result.unchanged} unchanged, ${result.backups.length} backup(s).`
  ];
  if (result.mode === "dry-run") {
    lines.push("No files were written. Re-run with --apply to install.");
  }
  return lines.join("\n");
}

function printHelp() {
  console.log(`Usage: node scripts/install.mjs [options]

Options:
  --list               List bundled components and companion modules
  --preset full|lite   Select a preset bundle (default: full)
  --only <list>        Comma-separated groups or IDs (e.g. rules,py-headless,skill:super-stitch)
  --target <dir>       Installation root directory (default: user home)
  --dry-run            Preview actions without writing (default)
  --apply              Write selected files (auto-backs up modified files to .bak-<ts>)
  --check              Verify installed files against repo SHA-256 checksums
  --json               Emit machine-readable JSON output
  -h, --help           Show this help message`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      printHelp();
      process.exit(0);
    }
    const result = runInstaller(opts);
    if (opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(formatTextReport(result));
    }
    if (result.mode === "check" && !result.ok) {
      process.exit(1);
    }
  } catch (err) {
    console.error(`install.mjs error: ${err.message}`);
    process.exit(1);
  }
}
