#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, "..");

const BLOCKED_SNOWFLAKE_SHA256 = new Set([
  "9b14cb90c0842d78f1c16fd6648f5b4b2b34f969a4b3a5eddb35219875220753",
  "2cf775bfcf4ed1df3ac0e4a290216f36093052c09af6349ba929e87c5fabfe14",
  "06946a1636ea0e959a4c0f71b23943da15eae158de09fa726664d581f60a8812",
  "0b4f8d27e460635817110ed8381f10971f50a5fe356ed65c549c3fc14f601e7a"
]);

const BLOCKED_HANDLE_SHA256 = new Set([
  "ea037824233638d48996c804858729fd75312ce9fad31122c0908184e9511975",
  "2d2e72d1fc6ebdcfd82a4f37b1dd72cd2ad423972139adf9fc0b993d9fe1b0a6"
]);

const BINARY_EXTS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp",
  ".woff", ".woff2", ".ttf", ".otf", ".zip", ".dll", ".exe", ".mp4", ".mov", ".pdf"
]);

const FORBIDDEN_FILE_PATTERNS = [
  { rule: "forbidden_auth_file", re: /(?:^|\/)auth\.json$/i },
  { rule: "forbidden_bridge_secret", re: /(?:^|\/)bridge\.secret$/i },
  { rule: "forbidden_env_file", re: /(?:^|\/)\.env(?:\.(?!example$|template$)[^/]+)?$/i },
  { rule: "forbidden_backup_file", re: /\.bak(?:[-.][^/]*)?$/i },
  { rule: "forbidden_binary_artifact", re: /\.(?:zip|dll|exe|woff2)$/i },
  { rule: "forbidden_runtime_dir", re: /(?:^|\/)(?:state|sessions|memory|node_modules)\//i }
];

const LINE_RULES = [
  {
    rule: "private_key_block",
    re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP |DSA )?PRIVATE KEY-----/
  },
  {
    rule: "openai_or_sk_token",
    re: /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{20,}\b/
  },
  {
    rule: "github_token",
    re: /\b(?:(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/
  },
  {
    rule: "google_api_key",
    re: /\bAIza[0-9A-Za-z_-]{30,}\b/
  },
  {
    rule: "slack_token",
    re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/
  },
  {
    rule: "discord_bot_token",
    re: /\b[MN][A-Za-z\d]{23,25}\.[A-Za-z\d-_]{6}\.[A-Za-z\d-_]{27,}\b/
  },
  {
    rule: "aws_access_key",
    re: /\bAKIA[0-9A-Z]{16}\b/
  },
  {
    rule: "mcp_secret_endpoint",
    re: /\/mcp-[a-zA-Z0-9_-]{12,}/
  },
  {
    rule: "windows_user_path",
    re: /(?:^|[^A-Za-z0-9_])([A-Za-z]:[/\\]{1,2}Users[/\\]{1,2}(?!<|%|PUBLIC\b|Default\b|All Users\b)[A-Za-z0-9._-]+)/i
  },
  {
    rule: "personal_email",
    re: /\b(?!example|user|test|you|demo|noreply|hello|support|contact|info|team|admin|press|sales|security|privacy|legal|jobs|careers|design|dev|hi|mail|name|firstname|john|jane|alex|alice|bob)[A-Za-z0-9._%+-]+@(?:gmail\.com|naver\.com|daum\.net|kakao\.com|hanmail\.net)\b/i
  }
];

function sha256Lower(value) {
  return crypto.createHash("sha256").update(value.toLowerCase()).digest("hex");
}

function collectFiles(rootDir, useGit) {
  const hasGit = useGit && fs.existsSync(path.join(rootDir, ".git"));
  if (hasGit) {
    const out = execFileSync(
      "git",
      ["-C", rootDir, "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      { encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 }
    );
    return out
      .split("\0")
      .filter(Boolean)
      .filter((rel) => fs.existsSync(path.join(rootDir, rel)))
      .sort();
  }

  const files = [];
  function walk(cur) {
    const entries = fs.readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      if (ent.isDirectory()) {
        if (ent.name === ".git") continue;
        walk(path.join(cur, ent.name));
      } else {
        const rel = path.relative(rootDir, path.join(cur, ent.name)).replace(/\\/g, "/");
        files.push(rel);
      }
    }
  }
  walk(rootDir);
  return files;
}

export function scanRepository(options = {}) {
  const rootDir = path.resolve(options.rootDir || REPO_ROOT);
  const useGit = options.useGit !== false;
  const extraSnowflakeHashes = new Set(options.extraSnowflakeHashes || []);
  const extraHandleHashes = new Set(options.extraHandleHashes || []);

  const files = collectFiles(rootDir, useGit);
  const findings = [];

  for (const rel of files) {
    const normRel = rel.replace(/\\/g, "/");
    for (const fp of FORBIDDEN_FILE_PATTERNS) {
      if (fp.re.test(normRel)) {
        findings.push({ file: normRel, line: 0, rule: fp.rule, detail: "forbidden file path" });
      }
    }

    const ext = path.extname(normRel).toLowerCase();
    if (BINARY_EXTS.has(ext)) continue;

    const fullPath = path.join(rootDir, rel);
    const buf = fs.readFileSync(fullPath);
    if (buf.includes(0)) continue;

    const lines = buf.toString("utf8").split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      const lineNo = idx + 1;

      for (const lr of LINE_RULES) {
        if (lr.re.test(line)) {
          findings.push({ file: normRel, line: lineNo, rule: lr.rule, detail: lr.rule });
        }
      }

      const snowflakes = line.match(/\b\d{17,20}\b/g);
      if (snowflakes) {
        for (const sf of snowflakes) {
          const digest = sha256Lower(sf);
          if (BLOCKED_SNOWFLAKE_SHA256.has(digest) || extraSnowflakeHashes.has(digest)) {
            findings.push({ file: normRel, line: lineNo, rule: "blocked_discord_snowflake", detail: "owner PII identifier" });
          }
        }
      }

      const tokens = line.match(/[A-Za-z0-9._%+-]{6,40}/g);
      if (tokens) {
        for (const tok of tokens) {
          const digest = sha256Lower(tok);
          if (BLOCKED_HANDLE_SHA256.has(digest) || extraHandleHashes.has(digest)) {
            findings.push({ file: normRel, line: lineNo, rule: "blocked_personal_handle", detail: "owner PII handle" });
          }
        }
      }
    }
  }

  return {
    rootDir,
    scannedFiles: files.length,
    hits: findings.length,
    findings
  };
}

function parseCliArgs(argv) {
  const opts = { rootDir: REPO_ROOT, useGit: true, json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--root") {
      const val = argv[++i];
      if (!val) throw new Error("--root requires a path.");
      opts.rootDir = path.resolve(val);
    } else if (arg.startsWith("--root=")) {
      opts.rootDir = path.resolve(arg.slice("--root=".length));
    } else if (arg === "--no-git") {
      opts.useGit = false;
    } else if (arg === "--json") {
      opts.json = true;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return opts;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    const report = scanRepository(opts);
    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else if (report.hits === 0) {
      console.log(`PASS: scanned ${report.scannedFiles} files — 0 secret/PII hits.`);
    } else {
      console.error(`FAIL: scanned ${report.scannedFiles} files — ${report.hits} secret/PII hit(s):`);
      for (const f of report.findings) {
        console.error(`  ${f.file}:${f.line} [${f.rule}] ${f.detail}`);
      }
    }
    process.exit(report.hits === 0 ? 0 : 1);
  } catch (err) {
    console.error(`secret-and-pii-scan error: ${err.message}`);
    process.exit(1);
  }
}
