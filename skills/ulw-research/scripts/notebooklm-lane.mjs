#!/usr/bin/env node
// NotebookLM secondary lane helper for the ulw-research overlay.
//
// allow: SIZE_OK - the plan (Todo 6) fixes this single file as the lane helper and the
// overlay manager copies exactly `scripts/notebooklm-lane.mjs` plus
// `scripts/overlay-lib.mjs` into the installed skill, so a sibling module would not
// ship. Sections below are the lane contract's sections in order.
//
//   node notebooklm-lane.mjs check-overlay [--launcher <omo.cmd>] [--json]
//   node notebooklm-lane.mjs probe         --session-dir <d> [--notebook <id>] [--profile-dir <d>] [--reauth-timeout-ms <n>] [--json]
//   node notebooklm-lane.mjs scan          --session-dir <d> (--paths <a,b>|--manifest <f>) [--allow-root <d>] [--allow-huge] [--allow-pii <reason>] [--json]
//   node notebooklm-lane.mjs ingest        --session-dir <d> [--notebook <id>] --paths <a,b> [--allow-root <d>] [--allow-huge] [--allow-pii <reason>] [--json]
//   node notebooklm-lane.mjs query         --session-dir <d> [--notebook <id>] --question <q> [--source-id S<n>] [--timeout-sec <n>] [--json]
//   node notebooklm-lane.mjs research start --session-dir <d> (--notebook <id>|--create-title <t>) --query <q> [--mode fast|deep] [--auto-import] [--json]
//   node notebooklm-lane.mjs research status --session-dir <d> [--task-id <id>] [--json]
//   node notebooklm-lane.mjs research import --session-dir <d> [--task-id <id>] [--indices <csv>] [--cited-only] [--json]
//   node notebooklm-lane.mjs studio generate --session-dir <d> [--notebook <id>] --type <t> --synthesis-source-id <id> --synthesis-sha256 <h> [--format <f>] [--description <d>] [--poll-max <n>] [--poll-interval-ms <n>] [--json]
//   node notebooklm-lane.mjs mark-verified --session-dir <d> --synthesis-sha256 <h> [--json]
//   node notebooklm-lane.mjs artifacts list --session-dir <d> [--json]
//
// Every `nlm` child is spawned with an argv array (never a shell string), under a
// fresh os.tmpdir() sandbox that holds only a copy of the owner profile, with its own
// deadline and a process-tree kill. Child stderr is never forwarded verbatim: the lane
// ledger keeps a redacted 200-character tail and command snapshots keep only its hash.
//
// Exit codes: 0 ok, 1 deny/pre-check refusal, 2 usage, 3 partial ingest, 4 lane refusal
// (no notebook id, unauthenticated, URL, unbound source), 5 invalid output / timeout /
// call failure, 6 malformed ledger or artifact record. check-overlay uses the contract's
// own 0 ok / 2 upstream drift / 3 overlay drift / 4 not-installed mapping.
//
// node: builtins only, plus the sibling overlay library.

import { spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  chmodSync,
  closeSync,
  cpSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { homedir, tmpdir } from "node:os"
import { basename, dirname, extname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { isDeepStrictEqual } from "node:util"
import {
  manifestOf,
  manifestSha256,
  readMarker,
  resolveNlmExecutable,
  resolveSkillDir,
  resolveUpstream,
  sha256File,
  toPosix,
  verifyTarget,
} from "./overlay-lib.mjs"
import {
  REATTACHMENT, approvedCorpus, confirmedCorpusArchive, corpusArchiveSeal, corpusAttempt, corpusClaimPath,
  corpusQuerySeal, corpusScope, importedResearch, noUploadActivity, readCorpusInputs, verifyReport,
} from "./notebooklm-run-gates.mjs"

const VERSION_PIN = "0.5.26"
const MAX_FILE_BYTES = 100 * 1024 * 1024
const PROBE_TIMEOUT_MS = 30_000
// One bounded `nlm login` refresh per run when the saved profile has expired. The
// working measured path reuses the real CLI store and its saved browser profile, so
// the refresh runs outside the per-call profile sandbox and writes the selected
// profile (recorded as auth_refresh.profile_changed, not as contamination).
const REAUTH_TIMEOUT_MS = 30_000
const QUERY_TIMEOUT_MS = 180_000
const UPLOAD_TIMEOUT_MS = 180_000
const RESEARCH_TIMEOUT_MS = 900_000
const RESEARCH_POLL_INTERVAL_SEC = 10
const RESEARCH_IMPORT_TIMEOUT_SEC = 300
const RESEARCH_MODES = new Set(["fast", "deep"])
const RESEARCH_SOURCES = new Set(["web", "drive"])
const WAIT_TIMEOUT_SEC = 120
const ACL_TIMEOUT_MS = 5000
const STAGE_DIR_NAME = ".notebooklm-stage"
const LEDGER_NAME = "notebooklm-lane.json"
const ARTIFACTS_NAME = "notebooklm-artifacts.json"
const VERIFY_NAME = "notebooklm-synthesis-verify.json"
const MAX_CHILD_BYTES = 16 * 1024 * 1024

const ARTIFACT_TYPES = {
  audio: { download: "audio", status: "audio", ext: "mp3" },
  video: { download: "video", status: "video", ext: "mp4" },
  slides: { download: "slide-deck", status: "slide_deck", ext: "pdf", formats: ["pdf", "pptx"] },
  report: { download: "report", status: "report", ext: "pdf" },
  infographic: { download: "infographic", status: "infographic", ext: "png" },
  quiz: { download: "quiz", status: "quiz", ext: "json", formats: ["json", "markdown", "html"] },
  flashcards: { download: "flashcards", status: "flashcards", ext: "json", formats: ["json", "markdown", "html"] },
  "data-table": { download: "data-table", status: "data_table", ext: "csv" },
  // Mind maps are note-backed: no studio status poll, download the printed `ID:`.
  mindmap: { download: "mind-map", status: null, ext: "md" },
}

const USAGE = `usage:
  notebooklm-lane.mjs check-overlay [--launcher <omo.cmd>] [--json]
  notebooklm-lane.mjs probe         --session-dir <d> [--notebook <id>] [--profile-dir <d>] [--reauth-timeout-ms <n>] [--json]
  notebooklm-lane.mjs scan          --session-dir <d> (--paths <a,b>|--manifest <f>) [--allow-root <d>] [--allow-huge] [--allow-pii <reason>] [--json]
  notebooklm-lane.mjs ingest        --session-dir <d> [--notebook <id>] --paths <a,b> [--allow-root <d>] [--allow-huge] [--allow-pii <reason>] [--json]
  notebooklm-lane.mjs archive-report --session-dir <d> --report <file.md> [--workspace-root <d>] [--title <text>]
                                     [--notebook <id>|--notebook-id <id>] [--wait-timeout-sec <n>] [--json]
  notebooklm-lane.mjs query         --session-dir <d> [--notebook <id>] --question <q> [--source-id S<n>] [--timeout-sec <n>] [--json]
  notebooklm-lane.mjs query         --session-dir <d> --notebook <id> --task-id <uuid> --reattach-from <evidence-dir> --question <q> [--json]
  notebooklm-lane.mjs research      --session-dir <d> [--notebook <id>|--notebook-id <id>|--create-title <t>]
                                   [--query <q>] [--mode fast|deep] [--research-source web|drive]
                                   [--auto-import] [--max-wait-sec <n>] [--poll-interval-sec <n>]
                                   [--status] [--import] [--task-id <id>] [--indices <csv>] [--cited-only] [--json]
  notebooklm-lane.mjs research      --session-dir <d> --status --notebook <id> --task-id <uuid> --resume-query <q>
                                   --resume-start <receipt> --start-sha256 <hex> --resume-pair <attestation> --pair-sha256 <hex>
  notebooklm-lane.mjs studio generate --session-dir <d> [--notebook <id>] --type <t> --synthesis-source-id <id> --synthesis-sha256 <h> [--format <f>] [--description <d> (required for data-table)] [--poll-max <n>] [--poll-interval-ms <n>] [--json]
  notebooklm-lane.mjs mark-verified --session-dir <d> --synthesis-sha256 <h> [--json]
  notebooklm-lane.mjs artifacts list --session-dir <d> [--json]

  --nlm <path>                 executable override; a .mjs file runs as process.execPath <path>
  --nlm-args-prefix '<json>'   JSON array of strings inserted after the executable
  --timeout-ms <n>             per-child deadline (probe 30000, query 180000, upload 180000)
  --reauth-timeout-ms <n>      probe refresh deadline (default 30000; 0 disables the one refresh)
  --profile-dir <d>            explicit profile directory (overrides stable-500's pinned default)
`

const EXIT_CODES = {
  USAGE: 2,
  research_identity_invalid: 4,
  reattachment_invalid: 4,
  LedgerMalformed: 6,
  RecordMalformed: 6,
}

const COMMANDS = new Set(["check-overlay", "probe", "scan", "ingest", "archive-report", "query", "research", "studio", "mark-verified", "artifacts"])
const ARCHIVE_FLAGS = new Set(["session-dir", "report", "workspace-root", "title", "notebook", "notebook-id",
  "nlm", "nlm-args-prefix", "profile-dir", "timeout-ms", "reauth-timeout-ms", "wait-timeout-sec", "json"])
const BOOL_FLAGS = new Set(["json", "help", "allow-huge", "auto-import", "status", "import", "cited-only", "force"])
const LIST_FLAGS = new Set(["paths", "allow-root"])
const RESUME_FLAGS = ["resume-start", "start-sha256", "resume-pair", "pair-sha256", "resume-query"]
const VALUE_FLAGS = new Set([
  ...RESUME_FLAGS,
  "reattach-from",
  "report",
  "workspace-root",
  "title",
  "session-dir",
  "notebook",
  "timeout-ms",
  "timeout-sec",
  "reauth-timeout-ms",
  "nlm",
  "nlm-args-prefix",
  "profile-dir",
  "launcher",
  "manifest",
  "allow-pii",
  "url",
  "wait-timeout-sec",
  "question",
  "source-id",
  "type",
  "format",
  "description",
  "synthesis-source-id",
  "synthesis-sha256",
  "poll-max",
  "poll-interval-ms",
  "notebook-id",
  "create-title",
  "query",
  "mode",
  "research-source",
  "max-wait-sec",
  "poll-interval-sec",
  "task-id",
  "indices",
])

// ---------------------------------------------------------------------------
// small utilities
// ---------------------------------------------------------------------------

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function usage(message) {
  return fail("USAGE", message)
}

function nowIso() {
  return new Date().toISOString()
}

function sha256Bytes(bytes) {
  return createHash("sha256").update(bytes).digest("hex")
}

function sha256Text(text) {
  return sha256Bytes(Buffer.from(String(text), "utf8"))
}

function readOptionalJson(path) {
  if (!existsSync(path)) return null
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"))
    return parsed && typeof parsed === "object" ? parsed : null
  } catch {
    return null
  }
}

function writeJsonAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`
  try {
    writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8")
    renameSync(temporary, path)
  } catch (error) {
    try {
      rmSync(temporary, { force: true })
    } catch {
      // already gone
    }
    throw error
  }
}

function writeTextAtomic(path, text) {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`
  try {
    writeFileSync(temporary, text, "utf8")
    renameSync(temporary, path)
  } catch (error) {
    try {
      rmSync(temporary, { force: true })
    } catch {
      // already gone
    }
    throw error
  }
}

function printJson(payload, pretty) {
  process.stdout.write(`${JSON.stringify(payload, null, pretty ? 2 : 0)}\n`)
}

function emitFailure(flags, command, code, detail, exitCode) {
  printJson({ ok: false, command, code, detail }, flags.json)
  process.stderr.write(`${code} ${detail}\n`)
  return exitCode
}

function intFlag(flags, name, fallback, allowZero = false) {
  const raw = flags[name]
  if (raw === undefined) return fallback
  const value = Number.parseInt(raw, 10)
  if (!Number.isFinite(value) || value < 0 || (value === 0 && !allowZero)) {
    throw usage(`--${name} must be a ${allowZero ? "non-negative" : "positive"} integer`)
  }
  return value
}

function requireSessionDir(flags) {
  const dir = flags["session-dir"]
  if (!dir) throw usage("--session-dir is required")
  return resolve(dir)
}

function parsePrefix(value) {
  if (value === undefined) return []
  let parsed
  try {
    parsed = JSON.parse(value)
  } catch {
    throw usage("--nlm-args-prefix must be a JSON array of strings")
  }
  if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === "string")) {
    throw usage("--nlm-args-prefix must be a JSON array of strings")
  }
  return parsed
}

function redactTail(value, max) {
  let text = Buffer.isBuffer(value) ? value.toString("utf8") : String(value ?? "")
  text = text.normalize("NFKC").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`), "[redacted]")
  }
  return text.trim().slice(-max)
}

function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms))
}

// ---------------------------------------------------------------------------
// arguments
// ---------------------------------------------------------------------------

function requireValue(argv, index, flag) {
  const value = argv[index]
  if (value === undefined || value.startsWith("--")) throw usage(`${flag} requires a value`)
  return value
}

function parseArgs(argv) {
  const flags = {}
  const positionals = []
  let duplicate = false
  let command = null
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === "--help" || arg === "-h") {
      flags.help = true
      continue
    }
    if (arg.startsWith("--")) {
      const name = arg.slice(2)
      if (Object.hasOwn(flags, name)) duplicate = true
      if (BOOL_FLAGS.has(name)) {
        flags[name] = true
        continue
      }
      if (LIST_FLAGS.has(name)) {
        const value = requireValue(argv, ++index, arg)
        if (!flags[name]) flags[name] = []
        flags[name].push(value)
        continue
      }
      if (VALUE_FLAGS.has(name)) {
        flags[name] = requireValue(argv, ++index, arg)
        continue
      }
      throw usage(`unknown argument: ${arg}`)
    }
    if (!command) command = arg
    else positionals.push(arg)
  }
  if (flags.help) return { command, flags, positionals }
  if (!command) throw usage("a subcommand is required")
  if (!COMMANDS.has(command)) throw usage(`unknown subcommand: ${command}`)
  if (flags["reattach-from"] !== undefined) {
    const required = ["reattach-from", "session-dir", "notebook", "task-id", "question"]
    const allowed = [...required, "json", "profile-dir", "timeout-sec", "timeout-ms", "reauth-timeout-ms"]
    if (command !== "query" || duplicate || positionals.length || required.some((key) => !flags[key]?.trim()) ||
        Object.keys(flags).some((key) => !allowed.includes(key))) throw usage("invalid post-import reattachment")
  }
  if (RESUME_FLAGS.some((name) => Object.hasOwn(flags, name))) {
    const required = [...RESUME_FLAGS, "session-dir", "status", "notebook", "task-id"]
    const allowed = [...required, "json", "nlm", "profile-dir", "timeout-ms", "reauth-timeout-ms"]
    if (command !== "research" || duplicate || positionals.length || required.some((name) => !flags[name]) ||
        Object.keys(flags).some((name) => !allowed.includes(name))) throw usage("invalid research recovery arguments")
  }
  if (command === "research" && (duplicate || (flags.notebook !== undefined && flags["notebook-id"] !== undefined))) {
    throw usage("duplicate research selector")
  }
  if (command === "archive-report") {
    if (duplicate || positionals.length || Object.keys(flags).some((name) => !ARCHIVE_FLAGS.has(name)) ||
        !flags.report || !flags["session-dir"] || (flags.notebook !== undefined && flags["notebook-id"] !== undefined)) {
      throw usage("invalid archive-report arguments")
    }
    for (const [name, value] of Object.entries(flags)) {
      if (name !== "title" && !value) throw usage(`empty --${name}`)
      if (name.includes("timeout") && (!/^\d+$/.test(value) || Number(value) > 2147483647 ||
          (Number(value) === 0 && name !== "reauth-timeout-ms"))) throw usage(`invalid --${name}`)
    }
  } else if (["report", "workspace-root", "title"].some((name) => Object.hasOwn(flags, name))) {
    throw usage("archive-report flag on another command")
  }
  return { command, flags, positionals }
}

// ---------------------------------------------------------------------------
// ledger (atomic; a malformed ledger is never reset)
// ---------------------------------------------------------------------------

function emptyLedger() {
  return {
    schemaVersion: 1,
    nlm_version: null,
    auth: { state: "unknown", checked_at: null },
    auth_refresh_budget: {},
    notebook: null,
    sources: [],
    queries: [],
    research: [],
    claim_candidates: [],
    artifacts: [],
    events: [],
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

// The contract's ledger schema is authoritative. A parseable object with a wrong-shaped
// required field is corruption, not something to repair: the action stops (exit 6) and
// the file is left byte-for-byte unchanged. `nlm_version` and `notebook` accept the
// documented pre-probe `null`; everything else must already have its final type.
function validateLedger(parsed, path) {
  const checks = [
    ["schemaVersion", (value) => value === 1],
    ["nlm_version", (value) => value === null || typeof value === "string"],
    ["auth", isPlainObject],
    ["notebook", (value) => value === null || isPlainObject(value)],
    ["sources", Array.isArray],
    ["queries", Array.isArray],
    ["claim_candidates", Array.isArray],
    ["artifacts", Array.isArray],
    ["events", Array.isArray],
  ]
  for (const [key, valid] of checks) {
    if (!Object.prototype.hasOwnProperty.call(parsed, key)) {
      throw fail("LedgerMalformed", `${toPosix(path)} is missing required field "${key}"`)
    }
    if (!valid(parsed[key])) {
      throw fail("LedgerMalformed", `${toPosix(path)} has a wrong-typed required field "${key}"`)
    }
  }
  for (const [key, valid] of [["research", Array.isArray], ["auth_refresh_budget", isPlainObject]]) {
    if (Object.hasOwn(parsed, key) && !valid(parsed[key])) {
      throw fail("LedgerMalformed", `${toPosix(path)} has a wrong-typed optional field "${key}"`)
    }
  }
}

function readLedger(sessionDir) {
  const path = join(sessionDir, LEDGER_NAME)
  if (!existsSync(path)) return emptyLedger()
  let parsed
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"))
  } catch (error) {
    throw fail("LedgerMalformed", `cannot parse ${toPosix(path)}: ${error.message}`)
  }
  if (!isPlainObject(parsed)) {
    throw fail("LedgerMalformed", `${toPosix(path)} is not a JSON object`)
  }
  validateLedger(parsed, path)
  if (parsed.research === undefined) parsed.research = []
  if (parsed.auth_refresh_budget === undefined) {
    const prior = parsed.probe?.auth_refresh
    parsed.auth_refresh_budget = prior?.attempted ? refreshBudget(prior, parsed.probe.checked_at ?? nowIso()) : {}
  }
  return parsed
}

function writeLedger(sessionDir, ledger) {
  writeJsonAtomic(join(sessionDir, LEDGER_NAME), ledger)
}

function appendEvent(ledger, op, state, code, ref) {
  ledger.events.push({ at: nowIso(), op, state, code: code ?? null, reason: code ?? null, ref: ref ?? null })
}

// A probe record, when present, is the authority on whether remote work is allowed.
// A skipped probe (unauthenticated, unknown, invalid_notebook, side effects) makes
// every later remote action zero-call even if an auth value was left behind.
function remoteRefusal(ledger) {
  if (ledger.probe?.remote_disabled === true) return "nlm_unauthenticated"
  if (ledger.probe && ledger.probe.state !== "authenticated") {
    return ledger.probe.skip_reason === "invalid_notebook" ? "invalid_notebook" : "nlm_unauthenticated"
  }
  if ((ledger.auth?.state ?? "unknown") !== "authenticated") return "nlm_unauthenticated"
  return null
}

// ---------------------------------------------------------------------------
// Gate 0 - overlay integrity (contract section 1)
// ---------------------------------------------------------------------------

function describeVerify(result) {
  const parts = [
    result.drift.length > 0 ? `drift=${result.drift.join(",")}` : null,
    result.missing.length > 0 ? `missing=${result.missing.join(",")}` : null,
    result.extra.length > 0 ? `extra=${result.extra.join(",")}` : null,
  ].filter(Boolean)
  return parts.join(" ") || result.reason
}

function overlayCheck({ launcher, env }) {
  const skillDir = resolveSkillDir(import.meta.url)
  const target = toPosix(skillDir)
  let marker
  try {
    marker = readMarker(skillDir)
  } catch {
    marker = null
  }
  const ours =
    marker &&
    typeof marker.schema === "number" &&
    marker.kind === "overlay" &&
    marker.slug === "ulw-research" &&
    Array.isArray(marker.files)
  if (!ours) {
    return { exit: 4, ok: false, reason: "overlay_not_installed", target, upstream: null, detail: "no valid overlay marker" }
  }
  const local = verifyTarget(skillDir, marker)
  if (!local.ok) {
    return { exit: 3, ok: false, reason: "overlay_drift", target, upstream: null, detail: describeVerify(local) }
  }
  let upstream
  try {
    const omoRoot = env.OMO_STABLE_ROOT || `${(env.USERPROFILE || env.HOME || "").replace(/\\/g, "/")}/.omo-stable-500`
    const omoCmdPath = launcher ? resolve(launcher) : env.OMO_CMD || join(omoRoot, "omo.cmd")
    upstream = resolveUpstream({ flag: null, env, omoCmdPath, stagingRoot: join(omoRoot, "staging") })
  } catch (error) {
    return { exit: 2, ok: false, reason: "upstream_drift", target, upstream: null, detail: error.message }
  }
  const hash = manifestSha256(manifestOf(upstream.path))
  if (hash !== marker.upstream_manifest_sha256) {
    return {
      exit: 2,
      ok: false,
      reason: "upstream_drift",
      target,
      upstream: upstream.path,
      detail: `installed upstream ${marker.upstream_manifest_sha256} != resolved ${hash}`,
    }
  }
  return { exit: 0, ok: true, reason: null, target, upstream: upstream.path, detail: null }
}

async function cmdCheckOverlay(flags) {
  const overlay = overlayCheck({ launcher: flags.launcher, env: process.env })
  printJson({ ok: overlay.ok, command: "check-overlay", ...overlay }, flags.json)
  if (!overlay.ok) process.stderr.write(`${overlay.reason} ${overlay.detail}\n`)
  return overlay.exit
}

// ---------------------------------------------------------------------------
// nlm resolution, version, sandbox and child runner (contract section 2)
// ---------------------------------------------------------------------------

function kindOfExecutable(path) {
  const extension = extname(path).toLowerCase()
  if (extension === ".mjs") return "mjs"
  if (extension === ".cmd" || extension === ".bat") return "cmd"
  return "exe"
}

function resolveNlm({ flag, env }) {
  if (flag) {
    const path = resolve(flag)
    if (!existsSync(path)) return { missing: "nlm_missing", detail: `--nlm not found: ${toPosix(path)}` }
    return { path: toPosix(path), kind: kindOfExecutable(path) }
  }
  const envPath = env.NOTEBOOKLM_LANE_NLM
  if (envPath) {
    const path = resolve(envPath)
    // A bad test-only selection never falls back to the real CLI.
    if (!existsSync(path)) return { missing: "nlm_missing", detail: "NOTEBOOKLM_LANE_NLM is not a file" }
    return { path: toPosix(path), kind: kindOfExecutable(path) }
  }
  try {
    const found = resolveNlmExecutable({ pathEnv: env.PATH || env.Path || "" })
    return { path: found.path, kind: found.kind }
  } catch {
    return { missing: "nlm_missing", detail: "nlm not found on PATH" }
  }
}

function readNlmVersion({ exePath, env }) {
  const roots = []
  if (exePath) {
    const dir = dirname(exePath)
    roots.push(join(dir, "..", "Lib", "site-packages"))
    roots.push(join(dir, "..", "..", "Lib", "site-packages"))
  }
  if (env.APPDATA) roots.push(join(env.APPDATA, "uv", "tools", "notebooklm-mcp-cli", "Lib", "site-packages"))
  if (env.LOCALAPPDATA) roots.push(join(env.LOCALAPPDATA, "uv", "tools", "notebooklm-mcp-cli", "Lib", "site-packages"))
  for (const root of roots) {
    try {
      const dist = readdirSync(root)
        .filter((name) => /^notebooklm_mcp_cli-.*\.dist-info$/.test(name))
        .sort()
        .pop()
      if (!dist) continue
      const metadata = readFileSync(join(root, dist, "METADATA"), "utf8")
      const match = /^Version:\s*(\S+)\s*$/m.exec(metadata)
      if (match) return { version: match[1], source: toPosix(join(root, dist)) }
    } catch {
      // not an install root; try the next one
    }
  }
  return { version: null, source: null }
}

function ownerHomeOf(env) {
  const home = toPosix(env.USERPROFILE || env.HOME || homedir())
  const lane = /^(.*)\/\.omo-stable-500\/home$/i.exec(home)
  return lane ? lane[1] : home
}

function laneHomeOf(env) {
  const home = toPosix(env.USERPROFILE || env.HOME || homedir())
  return /\/\.omo-stable-500\/home$/i.test(home) ? home : join(ownerHomeOf(env), ".omo-stable-500", "home")
}

function readDefaultProfile(configPath) {
  let text
  try {
    text = readFileSync(configPath, "utf8")
  } catch {
    return null
  }
  let section = null
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim()
    const heading = /^\[([^\]]+)\]$/.exec(line)
    if (heading) {
      section = heading[1].trim().toLowerCase()
      continue
    }
    if (section !== "auth") continue
    const match = /^default_profile\s*=\s*["']([^"']+)["']/.exec(line)
    if (match) return match[1]
  }
  return null
}

function profileSourceOf({ flag, env }) {
  if (flag) {
    const dir = resolve(flag)
    return { dir, kind: "flag", name: basename(dir) }
  }
  // Locate the canonical home from the managed overlay, not the caller's HOME.
  const stable = /^(.*\/\.omo-stable-500\/home)\/\.omo\/agent\/skills\/ulw-research$/i.exec(toPosix(resolveSkillDir(import.meta.url)))
  if (stable) {
    return { dir: join(stable[1], ".notebooklm-mcp-cli", "profiles", "default"), kind: "stable-500-home", name: "default" }
  }
  const storage = join(ownerHomeOf(env), ".notebooklm-mcp-cli")
  const name = readDefaultProfile(join(storage, "config.toml")) || "default"
  return { dir: join(storage, "profiles", name), kind: "owner-home", name }
}

function hashDirOrNull(dir) {
  if (!dir) return null
  try {
    if (!statSync(dir).isDirectory()) return null
    return manifestSha256(manifestOf(dir))
  } catch {
    return null
  }
}

function childEnvFor(cliDir, homeDir, baseEnv) {
  const env = { ...baseEnv }
  for (const key of Object.keys(env)) {
    if (/^(?:HOME|USERPROFILE|APPDATA|LOCALAPPDATA|NOTEBOOKLM_MCP_CLI_PATH)$/i.test(key) ||
        /^NOTEBOOKLM_(COOKIE|COOKIES|AUTH|PROFILE|SESSION|TOKEN|CSRF|EMAIL)/i.test(key)) delete env[key]
  }
  env.NOTEBOOKLM_MCP_CLI_PATH = cliDir
  env.HOME = homeDir
  env.USERPROFILE = homeDir
  env.APPDATA = homeDir
  env.LOCALAPPDATA = homeDir
  return env
}

async function withSandbox(profileDir, fn) {
  const root = mkdtempSync(join(tmpdir(), "ulw-nlm-"))
  const cliDir = join(root, "cli")
  const homeDir = join(root, "home")
  const profileTarget = join(cliDir, "profiles", "default")
  try {
    mkdirSync(profileTarget, { recursive: true })
    mkdirSync(homeDir, { recursive: true })
    let profileCopy = "copied"
    try {
      if (statSync(profileDir).isDirectory()) cpSync(profileDir, profileTarget, { recursive: true })
      else profileCopy = "profile_not_directory"
    } catch (error) {
      profileCopy = error.code === "ENOENT" && !existsSync(profileDir) ? "profile_missing" : "profile_copy_failed"
      rmSync(profileTarget, { recursive: true, force: true })
      mkdirSync(profileTarget, { recursive: true })
    }
    const before = hashDirOrNull(profileDir)
    return await fn({ env: childEnvFor(cliDir, homeDir, process.env), cliDir, homeDir, before, profileCopy })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

function killTree(child) {
  if (!child || !child.pid) return
  if (process.platform === "win32") {
    // Sweep the tree first: a direct kill of the launcher would orphan its real
    // child and keep the stdio pipes open until the fallback. taskkill is bounded
    // by its own short run (about 130 ms here), then the direct kill is a backstop.
    try {
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" })
    } catch {
      // fall through to the direct kill
    }
    try {
      child.kill("SIGKILL")
    } catch {
      // already gone
    }
    return
  }
  try {
    process.kill(-child.pid, "SIGKILL")
  } catch {
    try {
      child.kill("SIGKILL")
    } catch {
      // already gone
    }
  }
}

function childArgv(target, prefix, args) {
  if (target.kind === "mjs") return [process.execPath, target.path, ...prefix, ...args]
  return [target.path, ...prefix, ...args]
}

function runChild({ target, prefix, args, env, cwd, timeoutMs }) {
  return new Promise((done) => {
    const argv = childArgv(target, prefix, args)
    const startedAt = Date.now()
    const stdout = []
    const stderr = []
    let stdoutBytes = 0
    let stderrBytes = 0
    let timedOut = false
    let spawnError = null
    let settled = false
    let child
    const finish = (code) => {
      if (settled) return
      settled = true
      done({
        argv,
        exit: code,
        stdout: Buffer.concat(stdout),
        stderr: Buffer.concat(stderr),
        timedOut,
        spawnError,
        latencyMs: Date.now() - startedAt,
      })
    }
    try {
      child = spawn(argv[0], argv.slice(1), {
        cwd,
        env,
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      })
    } catch (error) {
      spawnError = error.code || error.message
      finish(null)
      return
    }
    let fallback = null
    const timer = setTimeout(() => {
      timedOut = true
      killTree(child)
      // The tree kill already ran; resolve within a short grace even if a stray
      // grandchild keeps the stdio pipes open. The deadline must bound the call.
      fallback = setTimeout(() => {
        try {
          child.stdout.destroy()
        } catch {
          // already closed
        }
        try {
          child.stderr.destroy()
        } catch {
          // already closed
        }
        finish(null)
      }, 250)
    }, timeoutMs)
    child.stdout.on("data", (chunk) => {
      if (stdoutBytes >= MAX_CHILD_BYTES) return
      stdout.push(chunk)
      stdoutBytes += chunk.length
    })
    child.stderr.on("data", (chunk) => {
      if (stderrBytes >= MAX_CHILD_BYTES) return
      stderr.push(chunk)
      stderrBytes += chunk.length
    })
    child.on("error", (error) => {
      spawnError = error.code || error.message
      finish(null)
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      if (fallback) clearTimeout(fallback)
      finish(code)
    })
  })
}

function makeRunner({ target, prefix, profileDir }) {
  return async (args, options = {}) =>
    withSandbox(profileDir, async (box) => {
      const result = await runChild({
        target,
        prefix,
        args,
        env: box.env,
        cwd: options.cwd,
        timeoutMs: options.timeoutMs,
      })
      return {
        ...result,
        profileBefore: box.before,
        profileAfter: hashDirOrNull(profileDir),
        profileCopy: box.profileCopy,
        profileDir: toPosix(profileDir),
        cliDir: toPosix(box.cliDir),
        childHome: toPosix(box.homeDir),
      }
    })
}

function looksAuthError(value) {
  const text = Buffer.isBuffer(value) ? value.toString("utf8") : String(value ?? "")
  return /authenticat|login required|not logged in|401|403|expired|cookie|csrf/i.test(text)
}

// The documented expiry shape: an nlm login --check that does not use exit 2 but
// reports ClientAuthenticationError (google-auth class) or the auth-expiry wording.
// Timeouts (no output, kill code) and 429/5xx text never match this shape.
function clientAuthExpired(result) {
  if (!result || result.spawnError || result.timedOut) return false
  if (result.exit === 0 || result.exit === 2 || result.exit === 124) return false
  const asText = (value) => (Buffer.isBuffer(value) ? value.toString("utf8") : String(value ?? ""))
  const text = `${asText(result.stdout)}\n${asText(result.stderr)}`
  if (/ClientAuthenticationError/i.test(text)) return true
  return /\b(authentication|auth|session|token|credentials?)\b[^\n]{0,40}\bexpired\b/i.test(text) || /\bexpired\b[^\n]{0,80}\bnlm login\b/i.test(text)
}

// Only fixed classifications and known paths leave the child boundary.
// CLI stdout/stderr and exception messages may contain credentials.
function recordAuthCheck(probe, check) {
  const expired = clientAuthExpired(check)
  const timeout = check.timedOut || check.exit === 124
  const auth = timeout || check.spawnError ? "unknown"
    : check.exit === 0 ? "authenticated"
    : check.exit === 2 || expired ? "unauthenticated"
    : "unknown"
  const code = timeout ? "timeout"
    : check.spawnError ? "nlm_spawn_failed"
    : expired ? "owner_auth_required"
    : auth === "unauthenticated" ? "nlm_unauthenticated"
    : auth === "unknown" ? "nlm_auth_check_failed"
    : "authenticated"
  probe.auth = auth
  probe.auth_exit = check.exit
  probe.profile_sha256_before = check.profileBefore
  probe.profile_sha256_after = check.profileAfter
  probe.auth_attempt = {
    code,
    profile_dir: check.profileDir,
    profile_copy: check.profileCopy,
    cli_path: check.cliDir,
    child_home: check.childHome,
    exit: check.exit,
  }
  return { auth, expired }
}

// ---------------------------------------------------------------------------
// bounded auth refresh (contract section 2.3)
// ---------------------------------------------------------------------------

// The selected profile must live at <cli-root>/profiles/<name>; that root is the
// real store the refresh writes to. Anything else stays read-only and asks the owner.
function realCliRootOf(profileDir) {
  const profilesDir = dirname(profileDir)
  if (basename(profilesDir).toLowerCase() !== "profiles") return null
  const root = dirname(profilesDir)
  try {
    return statSync(root).isDirectory() ? root : null
  } catch {
    return null
  }
}

// The refresh is the one lane child that is allowed to see the real owner
// environment: `nlm auth refresh` reuses the saved localized browser profile
// headlessly and extracts fresh cookies without opening an interactive browser
// window (unlike `nlm login`, which waits for interactive sign-in). Only
// NOTEBOOKLM_* auth overrides are dropped so the probe and the refresh cannot
// disagree about which credential is in play.
function ownerEnvFor(baseEnv) {
  const env = { ...baseEnv }
  for (const key of Object.keys(env)) {
    if (/^NOTEBOOKLM_(COOKIE|COOKIES|AUTH|PROFILE|SESSION|TOKEN|CSRF|EMAIL)/i.test(key)) delete env[key]
  }
  // Only the managed stable-500 home needs the owner's Windows home restored for
  // chrome profile lookup; every other layout keeps its inherited environment.
  const lane = [baseEnv.USERPROFILE, baseEnv.HOME]
    .map((value) => toPosix(value || ""))
    .map((value) => /^(.*)\/\.omo-stable-500\/home$/i.exec(value))
    .find(Boolean)
  if (process.platform === "win32" && lane && lane[1]) {
    const owner = lane[1]
    env.HOME = owner
    env.USERPROFILE = owner
    env.APPDATA = join(owner, "AppData", "Roaming")
    env.LOCALAPPDATA = join(owner, "AppData", "Local")
  }
  return env
}

// One refresh attempt, bounded by timeoutMs and killed as a tree. Raw child output
// never leaves this function: only a fixed classification and a coarse hint.
async function refreshAuthOnce({ target, prefix, profile, env, cwd, timeoutMs }) {
  const record = {
    attempted: timeoutMs > 0,
    state: "disabled",
    code: null,
    hint: null,
    exit: null,
    timed_out: false,
    spawn_failed: false,
    profile_changed: false,
    latency_ms: 0,
    timeout_ms: timeoutMs,
  }
  if (timeoutMs <= 0) return record
  const cliRoot = realCliRootOf(profile.dir)
  if (!cliRoot) return { ...record, state: "unsupported", code: "nlm_reauth_required", hint: "profile_not_in_cli_store" }
  const childEnv = ownerEnvFor(env)
  childEnv.NOTEBOOKLM_MCP_CLI_PATH = cliRoot
  const before = hashDirOrNull(profile.dir)
  const result = await runChild({
    target,
    prefix,
    args: ["auth", "refresh", "--profile", profile.name],
    env: childEnv,
    cwd,
    timeoutMs,
  })
  const after = hashDirOrNull(profile.dir)
  const finished = !result.timedOut && !result.spawnError && result.exit === 0
  const state = result.timedOut || result.exit === 124 ? "timeout"
    : result.spawnError ? "spawn_failed"
    : finished ? "refreshed"
    : "failed"
  const text = redactTail(`${Buffer.isBuffer(result.stdout) ? result.stdout.toString("utf8") : ""}\n${
    Buffer.isBuffer(result.stderr) ? result.stderr.toString("utf8") : ""}`, 2000)
  const hint = state === "refreshed" ? null
    : /press\s+(enter|any key)|sign[\s-]*in|log[\s-]*in|verify you are|browser (?:window|is open)|waiting for/i.test(text)
      ? "interactive_or_browser"
      : null
  return {
    ...record,
    state,
    code: state === "refreshed" ? null : "nlm_reauth_required",
    hint,
    exit: result.exit,
    timed_out: Boolean(result.timedOut),
    spawn_failed: Boolean(result.spawnError),
    profile_changed: before !== after,
    latency_ms: result.latencyMs,
  }
}

function refreshBudget({ state, code, profile_changed }, at) {
  return { attempted: true, state, code, at, profile_changed }
}

function makeAuthRefresher({ target, prefix, profile, env, timeoutMs, ledger, probe }) {
  return async (cwd) => {
    const current = probe ?? ledger.probe
    if (ledger.auth_refresh_budget.attempted || current.auth_refresh?.state === "disabled") return null
    const at = nowIso()
    if (timeoutMs > 0) {
      // Reserve before spawning so interruption cannot grant another refresh.
      ledger.auth_refresh_budget = refreshBudget({ state: "pending", code: "nlm_reauth_required", profile_changed: false }, at)
      writeLedger(cwd, { ...ledger, probe: { ...current, remote_disabled: true } })
    }
    const result = await refreshAuthOnce({ target, prefix, profile, env, cwd, timeoutMs })
    if (result.attempted) ledger.auth_refresh_budget = refreshBudget(result, at)
    current.auth_refresh = result
    return result
  }
}

// ---------------------------------------------------------------------------
// notebook id and JSON shapes
// ---------------------------------------------------------------------------

function notebookFlagOf(flags) {
  return flags.notebook ?? flags["notebook-id"]
}

function resolveNotebookId({ flag, env, sessionDir }) {
  if (flag) return { id: flag, source: "--notebook" }
  if (env.NOTEBOOKLM_NOTEBOOK_ID) return { id: env.NOTEBOOKLM_NOTEBOOK_ID, source: "NOTEBOOKLM_NOTEBOOK_ID" }
  const path = join(sessionDir, "notebooklm-notebook.json")
  if (existsSync(path)) {
    const parsed = readOptionalJson(path)
    if (parsed && typeof parsed.id === "string" && parsed.id) return { id: parsed.id, source: "session-file" }
  }
  return null
}

function walkJson(value, visit) {
  if (Array.isArray(value)) {
    for (const item of value) walkJson(item, visit)
    return
  }
  if (!value || typeof value !== "object") return
  visit(value)
  for (const child of Object.values(value)) walkJson(child, visit)
}

function jsonContainsId(text, id) {
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    return false
  }
  let found = false
  walkJson(parsed, (node) => {
    for (const key of ["id", "notebook_id", "notebookId", "source_id", "artifact_id"]) {
      if (node[key] === id) found = true
    }
  })
  return found
}

function confirmNotebookJson(stdout, id) {
  return jsonContainsId(stdout, id)
}

function notebookAlias(stdout) {
  let parsed
  try {
    parsed = JSON.parse(stdout)
  } catch {
    return null
  }
  const candidates = [parsed, parsed?.data, parsed?.notebook]
  for (const node of candidates) {
    if (!node || typeof node !== "object") continue
    for (const key of ["title", "name", "alias"]) {
      if (typeof node[key] === "string" && node[key]) return node[key]
    }
  }
  return null
}

function parsePrintedSourceId(stdout) {
  const match = /^\s*Source\s+ID\s*:\s*(\S+)\s*$/im.exec(stdout)
  return match ? match[1] : null
}

function parseArtifactId(stdout, type) {
  const pattern = type === "mindmap" ? /^\s*ID\s*:\s*(\S+)\s*$/im : /^\s*Artifact\s+ID\s*:\s*(\S+)\s*$/im
  const match = pattern.exec(stdout)
  return match ? match[1] : null
}

function collectAnswers(value) {
  const answers = []
  const push = (candidate) => {
    if (typeof candidate === "string" && candidate.trim() !== "") answers.push(candidate)
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return answers
  push(value.answer)
  for (const key of ["value", "result", "data"]) {
    const container = value[key]
    if (container && typeof container === "object" && !Array.isArray(container)) push(container.answer)
    else push(container)
  }
  return answers
}

function collectConversationId(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const nodes = [value, value.value, value.result, value.data]
  for (const node of nodes) {
    if (!node || typeof node !== "object" || Array.isArray(node)) continue
    for (const key of ["conversation_id", "conversationId"]) {
      if (typeof node[key] === "string" && node[key]) return node[key]
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// scan policy (contract section 4)
// ---------------------------------------------------------------------------

const DENY_GLOBS = [
  ".env*",
  "*cookie*",
  "*credential*",
  "auth.json*",
  "*.key",
  "*.pem",
  "*.pfx",
  "*.p12",
  "id_rsa*",
  "id_ed25519*",
  "*.kdbx",
  "*secret*",
  "*token*",
  ".git-credentials",
  "*.npmrc",
  "*.pypirc",
  "*.ovpn",
]

function globToRegex(glob) {
  let source = "^"
  for (const char of glob) {
    if (char === "*") source += ".*"
    else if (char === "?") source += "."
    else source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&")
  }
  return new RegExp(`${source}$`, "i")
}

const DENY_GLOB_PATTERNS = DENY_GLOBS.map(globToRegex)
const DENY_DIR_SEGMENTS = [/^\.git$/i, /browser_profile/i, /^user data$/i, /chrome-profile/i, /^agent-browser-chrome-/i, /^youtube-analysis-/i]

const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9_-]{20,}/,
  /ghp_[A-Za-z0-9]{30,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /xox[baprs]-[A-Za-z0-9-]{10,}/,
  /AKIA[0-9A-Z]{16}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(api[_-]?key|secret|password|passwd|access[_-]?token|client[_-]?secret)\b["']?\s*[:=]\s*["']?\S{8,}/i,
  /\bbearer\s+[A-Za-z0-9._-]{20,}/i,
  /\/mcp-[A-Za-z0-9]{8,}/,
]

const PII_PATTERN = /\b\d{6}-?[1-8]\d{6}\b/
const COOKIE_NAME = /^(sid|hsid|ssid|apisid|sapisid|nid)$/i

function denyPrefixes(env) {
  const owner = ownerHomeOf(env)
  const laneHome = laneHomeOf(env)
  const agentDir = env.OMO_STABLE_AGENT || join(laneHome, ".omo", "agent")
  return {
    dirPrefixes: [
      join(owner, ".ssh"),
      join(owner, ".aws"),
      join(owner, ".gnupg"),
      join(agentDir, "sessions"),
      join(laneHome, ".omo", "memory"),
      join(owner, "orca", "projects", "memento"),
      join(owner, ".notebooklm-mcp-cli"),
    ].map((path) => toPosix(path).toLowerCase().replace(/\/+$/, "")),
    filePrefixes: [join(agentDir, "auth.json").toLowerCase()],
  }
}

function insideRoots(absPath, roots) {
  const normalized = toPosix(absPath).toLowerCase()
  return roots.some((root) => {
    const base = toPosix(resolve(root)).toLowerCase().replace(/\/+$/, "")
    return normalized === base || normalized.startsWith(`${base}/`)
  })
}

function isBrowserProfileTree(dir) {
  try {
    return existsSync(join(dir, "Local State")) && statSync(join(dir, "Default")).isDirectory()
  } catch {
    return false
  }
}

function pathDenial(absPath, env) {
  const normalized = toPosix(absPath).toLowerCase()
  const { dirPrefixes, filePrefixes } = denyPrefixes(env)
  for (const prefix of dirPrefixes) {
    if (normalized === prefix || normalized.startsWith(`${prefix}/`)) return "deny_prefix"
  }
  for (const prefix of filePrefixes) {
    if (normalized.startsWith(prefix)) return "deny_prefix"
  }
  let dir = dirname(absPath)
  for (let depth = 0; depth < 64; depth += 1) {
    if (isBrowserProfileTree(dir)) return "profile_tree"
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  const segments = normalized.split("/")
  for (let index = 0; index < segments.length - 1; index += 1) {
    if (DENY_DIR_SEGMENTS.some((pattern) => pattern.test(segments[index]))) return "deny_prefix"
  }
  return null
}

function isCookieName(name) {
  return COOKIE_NAME.test(name) || /^__secure-/i.test(name)
}

function hasCookieString(text) {
  for (const line of text.split(/\r?\n/)) {
    const parts = line
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
    if (parts.length === 0) continue
    const names = []
    for (const part of parts) {
      const match = /^([A-Za-z0-9_.-]+)=/.exec(part)
      if (match) names.push(match[1])
    }
    if (names.length === 0) continue
    if (parts.length === 1 && isCookieName(names[0])) return true
    if (parts.length >= 2 && names.length === parts.length && names.every(isCookieName)) return true
  }
  return false
}

function extractUrls(text) {
  const urls = []
  for (const match of text.matchAll(/https?:\/\/[^\s<>"'`)\]]+/gi)) {
    urls.push(match[0].replace(/[.,;:]+$/, ""))
  }
  return urls
}

function urlCarriesCredentials(url) {
  let parsed = null
  try {
    parsed = new URL(url)
  } catch {
    parsed = null
  }
  if (parsed) {
    if (parsed.username || parsed.password) return true
    for (const key of parsed.searchParams.keys()) {
      const name = key.toLowerCase()
      if (name === "x-amz-signature" || name === "sig" || name === "token" || name === "expires") return true
    }
    return false
  }
  return /\/\/[^/@\s]+@/.test(url) || /[?&](x-amz-signature|sig|token|expires)=/i.test(url)
}

function fencedBlocks(text) {
  const blocks = []
  for (const match of text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)) blocks.push(match[1])
  return blocks
}

function isCookieMap(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const entries = Object.entries(value)
  if (entries.length === 0) return false
  if (!entries.every(([, item]) => typeof item === "string")) return false
  return entries.some(([name]) => isCookieName(name))
}

function isAuthStorage(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const entries = Object.values(value)
  if (entries.length === 0) return false
  if (!entries.every((item) => item && typeof item === "object" && !Array.isArray(item))) return false
  return entries.some(
    (item) =>
      typeof item.key === "string" ||
      (Array.isArray(item.accounts) && item.accounts.some((account) => account && typeof account.key === "string")),
  )
}

function jsonDenial(value) {
  if (Array.isArray(value)) {
    if (value.length > 0 && value.every((item) => item && typeof item === "object" && typeof item.name === "string" && "value" in item)) {
      return "cookie_export"
    }
    for (const item of value) {
      const code = jsonDenial(item)
      if (code) return code
    }
    return null
  }
  if (!value || typeof value !== "object") return null
  if (
    value.type === "oauth" &&
    value.access !== undefined &&
    value.refresh !== undefined &&
    value.expires !== undefined &&
    value.key === undefined
  ) {
    return "oauth_credentials"
  }
  if (value.csrf_token !== undefined && value.session_id !== undefined) return "auth_metadata"
  if (isAuthStorage(value)) return "auth_storage"
  if (isCookieMap(value)) return "cookie_export"
  if (value.cookies && isCookieMap(value.cookies)) return "cookie_export"
  for (const child of Object.values(value)) {
    const code = jsonDenial(child)
    if (code) return code
  }
  return null
}

function hasConversationLog(text) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length < 2) return false
  const objects = []
  for (const line of lines) {
    let parsed
    try {
      parsed = JSON.parse(line)
    } catch {
      return false
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false
    objects.push(parsed)
  }
  const types = new Set(objects.map((object) => String(object.type ?? "").toLowerCase()))
  const sessionRecord = types.has("session") || types.has("message") || objects.some((object) => "session" in object || "sessionId" in object)
  const everyRecord = objects.every((object) => "type" in object || "message" in object || "session" in object)
  return sessionRecord && everyRecord
}

function contentDenials(text, { allowPii }) {
  const normalized = text.normalize("NFKC")
  for (const url of extractUrls(normalized)) {
    if (urlCarriesCredentials(url)) return { code: "signed_url" }
  }
  if (/^\s*cookie\s*:/im.test(normalized) || /curl[^\n]*\s(?:-H|--header)\s+["']?cookie\s*:/i.test(normalized)) {
    return { code: "cookie_header" }
  }
  if (/^\s*authorization\s*:\s*basic\s+\S+/im.test(normalized)) return { code: "basic_auth_header" }
  if (hasCookieString(normalized)) return { code: "cookie_string" }
  for (const candidate of [normalized, ...fencedBlocks(normalized)]) {
    let parsed
    try {
      parsed = JSON.parse(candidate)
    } catch {
      continue
    }
    const code = jsonDenial(parsed)
    if (code) return { code }
  }
  if (hasConversationLog(normalized)) return { code: "conversation_log" }
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(normalized)) return { code: "content_secret" }
  }
  if (!allowPii && PII_PATTERN.test(normalized)) return { code: "pii_detected" }
  return null
}

async function extractPdf(absPath, timeoutMs) {
  return runChild({
    target: { path: "pdftotext", kind: "exe" },
    prefix: [],
    args: ["-layout", "-enc", "UTF-8", absPath, "-"],
    env: process.env,
    cwd: tmpdir(),
    timeoutMs,
  })
}

function scanDeny(reason, extra = {}) {
  return {
    row: {
      path: extra.path ?? null,
      origin_path: extra.path ?? null,
      bytes: extra.bytes ?? null,
      sha256: extra.sha256 ?? null,
      origin_sha256: extra.origin_sha256 ?? null,
      scan_verdict: "deny",
      content_scan: extra.content_scan ?? "unscannable",
      reason,
      extractor: extra.extractor ?? null,
      allow_pii_reason: null,
    },
    uploadedBytes: null,
  }
}

async function scanOne(inputPath, opts) {
  const { sessionDir, allowRoots, allowHuge, allowPii, piiReason, timeoutMs, env } = opts
  const abs = resolve(inputPath)
  const relPath = toPosix(relative(sessionDir, abs)) || "."
  let stat
  try {
    stat = lstatSync(abs)
  } catch {
    return scanDeny("unreadable", { path: relPath })
  }
  if (stat.isSymbolicLink()) return scanDeny("symlink", { path: relPath })
  let real
  try {
    real = realpathSync(abs)
  } catch {
    return scanDeny("unreadable", { path: relPath })
  }
  if (toPosix(real).toLowerCase() !== toPosix(abs).toLowerCase()) return scanDeny("symlink", { path: relPath })
  if (!stat.isFile()) return scanDeny("not_regular", { path: relPath })
  if (stat.nlink > 1) return scanDeny("hardlink", { path: relPath })
  if (!insideRoots(real, [sessionDir, ...allowRoots])) return scanDeny("outside_allow_root", { path: relPath })
  const pathCode = pathDenial(real, env)
  if (pathCode) return scanDeny(pathCode, { path: relPath })
  const name = basename(real)
  if (DENY_GLOB_PATTERNS.some((pattern) => pattern.test(name))) return scanDeny("deny_glob", { path: relPath })
  if (stat.size > MAX_FILE_BYTES && !allowHuge) return scanDeny("too_large", { path: relPath })
  let raw
  try {
    raw = readFileSync(real)
  } catch {
    return scanDeny("unreadable", { path: relPath })
  }
  const originSha = sha256Bytes(raw)
  const isPdf = extname(name).toLowerCase() === ".pdf" || raw.subarray(0, 5).toString("latin1") === "%PDF-"
  if (isPdf) {
    const extracted = await extractPdf(real, timeoutMs)
    if (extracted.spawnError) {
      return scanDeny("extractor_missing", { path: relPath, bytes: raw.length, origin_sha256: originSha })
    }
    if (extracted.timedOut || extracted.exit === 124) {
      return scanDeny("extractor_timeout", { path: relPath, bytes: raw.length, origin_sha256: originSha })
    }
    if (extracted.exit !== 0) {
      return scanDeny("extractor_failed", { path: relPath, bytes: raw.length, origin_sha256: originSha })
    }
    const text = extracted.stdout.toString("utf8")
    if (text.trim() === "") {
      return scanDeny("empty_extraction", {
        path: relPath,
        bytes: raw.length,
        origin_sha256: originSha,
        extractor: "pdftotext@4.00",
        content_scan: "extracted",
      })
    }
    const uploaded = extracted.stdout
    const row = {
      path: relPath,
      origin_path: relPath,
      bytes: uploaded.length,
      sha256: sha256Bytes(uploaded),
      origin_sha256: originSha,
      content_scan: "extracted",
      extractor: "pdftotext@4.00",
      allow_pii_reason: allowPii ? piiReason : null,
    }
    const denial = contentDenials(text, { allowPii })
    if (denial) return { row: { ...row, scan_verdict: "deny", reason: denial.code }, uploadedBytes: null }
    return { row: { ...row, scan_verdict: "allow", reason: null }, uploadedBytes: uploaded }
  }
  if (raw.includes(0)) return scanDeny("binary", { path: relPath, bytes: raw.length, origin_sha256: originSha })
  let text
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(raw)
  } catch {
    return scanDeny("not_utf8", { path: relPath, bytes: raw.length, origin_sha256: originSha })
  }
  const row = {
    path: relPath,
    origin_path: relPath,
    bytes: raw.length,
    sha256: originSha,
    origin_sha256: originSha,
    content_scan: "full",
    extractor: null,
    allow_pii_reason: allowPii ? piiReason : null,
  }
  const denial = contentDenials(text, { allowPii })
  if (denial) return { row: { ...row, scan_verdict: "deny", reason: denial.code }, uploadedBytes: null }
  return { row: { ...row, scan_verdict: "allow", reason: null }, uploadedBytes: raw }
}

function collectInputPaths(flags) {
  const paths = []
  for (const value of flags.paths ?? []) {
    for (const part of value.split(",")) {
      const trimmed = part.trim()
      if (trimmed) paths.push(trimmed)
    }
  }
  if (flags.manifest) {
    const manifestPath = resolve(flags.manifest)
    let text
    try {
      text = readFileSync(manifestPath, "utf8")
    } catch {
      throw usage(`cannot read --manifest ${toPosix(manifestPath)}`)
    }
    let parsed = null
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = null
    }
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (typeof entry === "string") paths.push(entry)
        else if (entry && typeof entry === "object" && typeof (entry.origin_path ?? entry.path) === "string") {
          paths.push(entry.origin_path ?? entry.path)
        }
      }
    } else if (parsed && Array.isArray(parsed.files)) {
      for (const entry of parsed.files) {
        if (typeof entry === "string") paths.push(entry)
        else if (entry && typeof entry === "object" && typeof (entry.origin_path ?? entry.path) === "string") {
          paths.push(entry.origin_path ?? entry.path)
        }
      }
    } else {
      for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim()
        if (trimmed) paths.push(trimmed)
      }
    }
  }
  return paths
}

function isUrlLike(value) {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(value)
}

async function scanInputs(inputs, opts) {
  const entries = []
  for (const input of inputs) entries.push(await scanOne(input, opts))
  return entries
}

function allowPiiOf(flags) {
  const reason = flags["allow-pii"]
  if (reason === undefined) return { allowPii: false, reason: null }
  if (reason.trim() === "") throw usage("--allow-pii needs a recorded reason")
  return { allowPii: true, reason }
}

async function cmdScan(flags) {
  const sessionDir = requireSessionDir(flags)
  const inputs = collectInputPaths(flags)
  if (inputs.length === 0) throw usage("scan needs --paths or --manifest")
  const allowRoots = (flags["allow-root"] ?? []).map((root) => resolve(root))
  const pii = allowPiiOf(flags)
  const entries = await scanInputs(inputs, {
    sessionDir,
    allowRoots,
    allowHuge: flags["allow-huge"] === true,
    allowPii: pii.allowPii,
    piiReason: pii.reason,
    timeoutMs: intFlag(flags, "timeout-ms", PROBE_TIMEOUT_MS),
    env: process.env,
  })
  const rows = entries.map((entry) => entry.row)
  const allowed = rows.filter((row) => row.scan_verdict === "allow").length
  printJson({ ok: allowed === rows.length, command: "scan", allowed, denied: rows.length - allowed, files: rows }, flags.json)
  return allowed === rows.length ? 0 : 1
}

// ---------------------------------------------------------------------------
// probe (contract section 2)
// ---------------------------------------------------------------------------

async function cmdProbe(flags) {
  const sessionDir = requireSessionDir(flags)
  const env = process.env
  const overlay = overlayCheck({ launcher: null, env })
  const ledger = readLedger(sessionDir)
  ledger.overlay = { ok: overlay.ok, exit: overlay.exit, reason: overlay.reason, target: overlay.target, upstream: overlay.upstream }
  appendEvent(ledger, "check-overlay", overlay.ok ? "ok" : "skipped", overlay.reason, null)
  const target = resolveNlm({ flag: flags.nlm, env })
  const version = readNlmVersion({ exePath: target.path, env })
  const resolved = resolveNotebookId({ flag: notebookFlagOf(flags), env, sessionDir })
  const probe = {
    version: version.version,
    version_source: version.source,
    version_pinned: version.version === VERSION_PIN,
    auth: "unknown",
    auth_exit: null,
    state: "skipped",
    skip_reason: null,
    cli_path_env: "NOTEBOOKLM_MCP_CLI_PATH",
    chrome_guard: "no_chrome_profile_in_sandbox",
    profile_sha256_before: null,
    profile_sha256_after: null,
    profile_side_effects: false,
    profile_source: null,
    nlm_path: target.path ?? null,
    nlm_kind: target.kind ?? null,
    checked_at: nowIso(),
    auth_rechecks: 0,
    remote_disabled: false,
  }
  const finish = (authState) => {
    if (probe.state === "skipped" && ["nlm_reauth_required", "nlm_unauthenticated"].includes(probe.skip_reason)) {
      probe.remote_disabled = true
      probe.warning = {
        severity: "warning", code: probe.skip_reason, owner_action: "nlm login",
        rerun_required: true, fallback: "direct_verification", remote_enabled: false,
      }
      process.stderr.write(`WARNING NotebookLM ${probe.skip_reason}: run nlm login and rerun; using direct verification.\n`)
    }
    ledger.auth = { state: authState, checked_at: nowIso() }
    ledger.probe = probe
    writeLedger(sessionDir, ledger)
    printJson({ ok: true, command: "probe", overlay, probe, notebook: ledger.notebook, auth: ledger.auth }, flags.json)
    return 0
  }
  if (!overlay.ok) {
    probe.skip_reason = overlay.reason === "overlay_not_installed" ? "overlay_not_installed" : "overlay_drift"
    return finish("unknown")
  }
  if (target.missing) {
    probe.skip_reason = target.missing
    appendEvent(ledger, "probe", "skipped", target.missing, null)
    return finish("unknown")
  }
  if (target.kind === "cmd") {
    probe.skip_reason = "nlm_not_executable"
    appendEvent(ledger, "probe", "skipped", "nlm_not_executable", null)
    return finish("unknown")
  }
  const profile = profileSourceOf({ flag: flags["profile-dir"], env })
  const prefix = parsePrefix(flags["nlm-args-prefix"])
  const runner = makeRunner({ target, prefix, profileDir: profile.dir })
  const timeoutMs = intFlag(flags, "timeout-ms", PROBE_TIMEOUT_MS)
  const check = await runner(["login", "--check"], { timeoutMs, cwd: sessionDir })
  const firstCheck = recordAuthCheck(probe, check)
  let auth = firstCheck.auth
  const clientAuth = firstCheck.expired
  probe.profile_source = profile.kind
  probe.profile_side_effects = check.profileBefore !== check.profileAfter
  if (check.timedOut || check.exit === 124) appendEvent(ledger, "probe", "degraded", "timeout", null)
  if (probe.profile_side_effects) {
    appendEvent(ledger, "probe", "degraded", "auth_probe_side_effects", null)
    probe.remote_disabled = true
  }
  if (version.version !== VERSION_PIN) appendEvent(ledger, "probe", "degraded", "version_unpinned", version.version)
  if (auth === "unauthenticated" && !probe.profile_side_effects) {
    const refreshTimeoutMs = intFlag(flags, "reauth-timeout-ms", REAUTH_TIMEOUT_MS, true)
    const refresher = makeAuthRefresher({ target, prefix, profile, env, ledger, probe, timeoutMs: refreshTimeoutMs })
    const refresh = await refresher(sessionDir)
    if (refresh?.state === "refreshed") {
      const recheck = await runner(["login", "--check"], { timeoutMs, cwd: sessionDir })
      const secondCheck = recordAuthCheck(probe, recheck)
      auth = secondCheck.auth
      if (recheck.profileBefore !== recheck.profileAfter) {
        probe.profile_side_effects = true
        probe.remote_disabled = true
        appendEvent(ledger, "probe", "degraded", "auth_probe_side_effects", null)
      }
      if (auth === "authenticated") appendEvent(ledger, "auth", "ok", "reauth_refreshed", null)
    }
    if (auth !== "authenticated") probe.remote_disabled = true
  }
  const refreshedAttempt = ledger.auth_refresh_budget.attempted === true
  if (auth === "authenticated" && !probe.remote_disabled && resolved) {
    const get = await runner(["notebook", "get", resolved.id, "--json"], { timeoutMs, cwd: sessionDir })
    probe.profile_sha256_after = get.profileAfter
    if (get.profileBefore !== get.profileAfter) {
      probe.profile_side_effects = true
      probe.remote_disabled = true
      appendEvent(ledger, "probe", "degraded", "auth_probe_side_effects", null)
    }
    if (!probe.remote_disabled && get.exit === 0 && !get.timedOut && confirmNotebookJson(get.stdout, resolved.id)) {
      ledger.notebook = { id: resolved.id, alias: notebookAlias(get.stdout), source: resolved.source }
      const details = childJson(get)
      if (matchesNotebook(details, resolved.id)) {
        probe.notebook_id = resolved.id
        if (!prefix.length && details.source_count === 42 && version.version === "0.16.9") {
          probe.corpus_ids_sha256 = corpusIds(details.sources, resolved.id)
        }
      }
      probe.state = "authenticated"
    } else if (!probe.remote_disabled) {
      ledger.notebook = null
      probe.skip_reason = "invalid_notebook"
      probe.state = "skipped"
      appendEvent(ledger, "probe", "skipped", "invalid_notebook", resolved.id)
    }
  } else if (auth === "authenticated") {
    if (probe.remote_disabled) {
      probe.state = "skipped"
      probe.skip_reason = "auth_probe_side_effects"
    } else {
      probe.state = "authenticated"
    }
    if (resolved) ledger.notebook = { id: resolved.id, alias: null, source: resolved.source }
  } else if (auth === "unauthenticated" && clientAuth && !refreshedAttempt) {
    appendEvent(ledger, "probe", "skipped", "owner_auth_required", "nlm login")
  }
  if (probe.state === "skipped" && !probe.skip_reason) {
    probe.skip_reason = refreshedAttempt ? "nlm_reauth_required" : "nlm_unauthenticated"
  }
  ledger.nlm_version = version.version
  // One skip line per probe: the clientauth branch already wrote owner_auth_required;
  // the exit-2 branch relies on this single final event (the old duplicate is gone).
  if (!(clientAuth && !refreshedAttempt)) {
    appendEvent(ledger, "probe", probe.state === "authenticated" ? "ok" : "skipped", probe.skip_reason, resolved?.id ?? null)
  }
  return finish(auth)
}

// ---------------------------------------------------------------------------
// ingest (contract sections 3-4)
// ---------------------------------------------------------------------------

function nextSnapshotId(sessionDir) {
  const sourcesDir = join(sessionDir, "sources")
  let max = 0
  try {
    for (const name of readdirSync(sourcesDir)) {
      const match = /^S(\d+)$/.exec(name)
      if (match) max = Math.max(max, Number.parseInt(match[1], 10))
    }
  } catch {
    return "S1"
  }
  return `S${max + 1}`
}

function writeIngestSnapshot(sessionDir, snapshotId, row, bytes) {
  const dir = join(sessionDir, "sources", snapshotId)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "raw.bin"), bytes)
  writeFileSync(join(dir, "text.txt"), bytes)
  const hash = sha256Bytes(bytes)
  writeJsonAtomic(join(dir, "meta.json"), {
    source_id: snapshotId,
    url: row.origin_path,
    observed_at: nowIso(),
    sha256: hash,
    extractor: row.extractor ? `extractor:${row.extractor}` : "extractor:notebooklm-lane@1",
    revision: null,
    kind: "document",
    provenance: "secondary",
    text_source: "declared",
    charset: "utf-8",
    text_sha256: hash,
  })
}

function aclFailure(message, timedOut) {
  const error = fail("stage_protected_failed", message)
  error.aclTimedOut = timedOut === true
  return error
}

// Apply is PATH-resolved so a test can inject a wrapper; release never is: every
// /remove:d runs the absolute system binary so a PATH wrapper cannot block cleanup.
function systemIcaclsPath(env = process.env) {
  const root = env.SystemRoot || env.SYSTEMROOT || "C:\\Windows"
  const candidate = join(root, "System32", "icacls.exe")
  if (existsSync(candidate)) return candidate
  return "C:\\Windows\\System32\\icacls.exe"
}

// icacls runs through the same bounded child path as nlm: a deadline and a
// process-tree kill on expiry. Staging protection must never hang the run.
async function runAclStep(args, timeoutMs) {
  return runChild({ target: { path: "icacls", kind: "exe" }, prefix: [], args, env: process.env, cwd: tmpdir(), timeoutMs })
}

async function runSystemAclStep(args, timeoutMs) {
  return runChild({ target: { path: systemIcaclsPath(), kind: "exe" }, prefix: [], args, env: process.env, cwd: tmpdir(), timeoutMs })
}

function aclStepOk(result) {
  return Boolean(result) && !result.timedOut && !result.spawnError && result.exit === 0
}

// One release command with one retry at double the deadline.
async function releaseAclCommand(args, timeoutMs) {
  const first = await runSystemAclStep(args, timeoutMs)
  if (aclStepOk(first)) return { ok: true, attempts: 1 }
  const second = await runSystemAclStep(args, timeoutMs * 2)
  return { ok: aclStepOk(second), attempts: 2 }
}

// Releases both the file deny and the directory ACEs, then the read-only bit.
async function releaseProtections({ stagedPath, stageDir, user, timeoutMs }) {
  if (process.platform !== "win32") {
    try {
      chmodSync(stagedPath, 0o666)
    } catch {
      // best effort
    }
    try {
      chmodSync(stageDir, 0o777)
    } catch {
      // best effort
    }
    return []
  }
  const failures = []
  if (user) {
    const file = await releaseAclCommand([stagedPath, "/remove:d", user], timeoutMs)
    if (!file.ok) failures.push("file")
    const dir = await releaseAclCommand([stageDir, "/remove:d", user], timeoutMs)
    if (!dir.ok) failures.push("directory")
  }
  try {
    chmodSync(stagedPath, 0o666)
  } catch {
    // best effort; the deny ACE may still hold the write-attribute bit
  }
  return failures
}

async function protectStage(stagedPath, stageDir, expectedSha, timeoutMs) {
  const user = process.env.USERNAME
  try {
    if (process.platform === "win32") {
      chmodSync(stagedPath, 0o444)
      if (!user) throw aclFailure("no USERNAME for the deny ACL", false)
      const fileDeny = await runAclStep([stagedPath, "/deny", `${user}:(WD,AD,WEA,WA)`], timeoutMs)
      if (fileDeny.timedOut || fileDeny.exit === 124) throw aclFailure("file deny ACL timed out", true)
      if (fileDeny.spawnError || fileDeny.exit !== 0) throw aclFailure("file deny ACL failed", false)
      const dirDeny = await runAclStep([stageDir, "/deny", `${user}:(D,DC)`], timeoutMs)
      if (dirDeny.timedOut || dirDeny.exit === 124) throw aclFailure("directory deny ACL timed out", true)
      if (dirDeny.spawnError || dirDeny.exit !== 0) throw aclFailure("directory deny ACL failed", false)
    } else {
      chmodSync(stagedPath, 0o444)
      chmodSync(stageDir, 0o555)
    }
    if (sha256File(stagedPath) !== expectedSha) throw aclFailure("protected copy hash changed", false)
    return {
      release: async () => releaseProtections({ stagedPath, stageDir, user, timeoutMs }),
    }
  } catch (error) {
    let failures = []
    try {
      failures = await releaseProtections({ stagedPath, stageDir, user, timeoutMs })
    } catch {
      failures = ["release"]
    }
    if (failures.length > 0) {
      error.releaseFailed = true
      error.releaseFailures = failures
    }
    throw error
  }
}

// Only an exclusive creator owns cleanup. The ACL spans every remote read of
// the file, including exceptional exits from receipt persistence or the runner.
async function withUploadStage(entry, policy, send) {
  const { stageDir, aclTimeout, exclusive, removeOnRelease, title } = policy
  const staged = join(stageDir, `${entry.row.sha256}.txt`)
  let owned
  let guard
  let releaseFailures = []
  let result
  try {
    try {
      if (exclusive && !canonicalPath(stageDir)) return { code: "stage_write_failed" }
      const fd = exclusive ? openSync(staged, "wx", 0o600) : openSync(staged, "w")
      try {
        if (exclusive) owned = fstatSync(fd, { bigint: true })
        writeFileSync(fd, entry.uploadedBytes)
      } finally {
        closeSync(fd)
      }
    } catch (error) {
      if (!(error instanceof Error)) throw error
      return { code: "stage_write_failed" }
    }
    try {
      guard = await protectStage(staged, stageDir, entry.row.sha256, aclTimeout)
    } catch (error) {
      if (!(error instanceof Error)) throw error
      return { code: error.code ?? "stage_protected_failed", releaseFailures: error.releaseFailures, aclTimedOut: error.aclTimedOut }
    }
    const fileArgs = ["--file", staged]
    if (title !== null) fileArgs.push("--title", title)
    const add = await send(staged, fileArgs)
    let afterHash = null
    try {
      afterHash = sha256File(staged)
    } catch (error) {
      if (!(error instanceof Error)) throw error
    }
    result = { add, afterHash }
  } finally {
    try {
      if (guard) releaseFailures = await guard.release()
    } finally {
      if (removeOnRelease && owned) {
        const current = lstatSync(staged, { bigint: true, throwIfNoEntry: false })
        if (current?.dev === owned.dev && current.ino === owned.ino) unlinkSync(staged)
      }
    }
  }
  return { ...result, releaseFailures }
}

function noteSideEffects(ledger, result) {
  if (!result || result.profileBefore === undefined || result.profileBefore === result.profileAfter) return false
  if (!ledger.probe) ledger.probe = {}
  ledger.probe.profile_sha256_before = result.profileBefore
  ledger.probe.profile_sha256_after = result.profileAfter
  ledger.probe.profile_side_effects = true
  ledger.probe.remote_disabled = true
  appendEvent(ledger, "auth", "degraded", "auth_probe_side_effects", null)
  return true
}

async function handleAuthFailure(ledger, runner, timeoutMs, cwd, refresh = null) {
  if (ledger.probe?.remote_disabled === true) return { disabled: true }
  const rechecks = Number(ledger.probe?.auth_rechecks ?? 0)
  if (rechecks >= 1) {
    ledger.probe.remote_disabled = true
    appendEvent(ledger, "auth", "degraded", "auth_expired", null)
    return { disabled: true }
  }
  const check = await runner(["login", "--check"], { timeoutMs, cwd })
  if (!ledger.probe) ledger.probe = {}
  const { auth } = recordAuthCheck(ledger.probe, check)
  ledger.probe.auth_rechecks = rechecks + 1
  ledger.auth = { state: auth, checked_at: nowIso() }
  if (check.profileBefore !== check.profileAfter) {
    ledger.probe.profile_side_effects = true
    ledger.probe.remote_disabled = true
    appendEvent(ledger, "auth", "degraded", "auth_probe_side_effects", null)
  }
  if (auth !== "authenticated") {
    if (auth === "unauthenticated" && !ledger.probe.remote_disabled && typeof refresh === "function") {
      const attempt = await refresh(cwd)
      if (attempt?.state === "refreshed") {
        const final = await runner(["login", "--check"], { timeoutMs, cwd })
        const confirmed = recordAuthCheck(ledger.probe, final)
        ledger.auth = { state: confirmed.auth, checked_at: nowIso() }
        if (final.profileBefore !== final.profileAfter) {
          ledger.probe.profile_side_effects = true
          ledger.probe.remote_disabled = true
          appendEvent(ledger, "auth", "degraded", "auth_probe_side_effects", null)
        }
        if (confirmed.auth === "authenticated" && !ledger.probe.remote_disabled) {
          appendEvent(ledger, "auth", "ok", "reauth_refreshed", null)
          return { disabled: false }
        }
      }
    }
    ledger.probe.remote_disabled = true
    appendEvent(ledger, "auth", "degraded", "auth_expired", null)
    return { disabled: true }
  }
  appendEvent(ledger, "auth", "ok", "rechecked", null)
  return { disabled: false }
}

function ledgerRowFor(row, overrides = {}) {
  return {
    ...row,
    upload_state: "unsent",
    source_id: null,
    snapshot_id: null,
    notebook_id: null,
    remote_source_id: null,
    uploaded_snapshot_sha256: null,
    upload_exit: null,
    upload_latency_ms: null,
    stderr_tail: null,
    ...overrides,
  }
}

async function cmdIngest(flags) {
  const sessionDir = requireSessionDir(flags)
  const env = process.env
  const ledger = readLedger(sessionDir)
  const resolved = resolveNotebookId({ flag: notebookFlagOf(flags), env, sessionDir })
  if (!resolved) {
    appendEvent(ledger, "ingest", "skipped", "no_notebook_id", null)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "ingest", "no_notebook_id", "no notebook id (--notebook, NOTEBOOKLM_NOTEBOOK_ID, session file)", 4)
  }
  if (flags.url !== undefined) {
    appendEvent(ledger, "ingest", "skipped", "url_disabled", sha256Text(flags.url))
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "ingest", "url_disabled", "URL ingestion is disabled", 4)
  }
  const inputs = collectInputPaths(flags)
  if (inputs.length === 0) throw usage("ingest needs --paths")
  const urlInput = inputs.find(isUrlLike)
  if (urlInput) {
    appendEvent(ledger, "ingest", "skipped", "url_disabled", sha256Text(urlInput))
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "ingest", "url_disabled", "URL ingestion is disabled", 4)
  }
  const corpus = readCorpusInputs(sessionDir)
  if (corpus && inputs.some((path) =>
    resolve(path) !== resolve(sessionDir, "SYNTHESIS.verified.md") && !corpus.has(resolve(path)))) {
    appendEvent(ledger, "ingest", "skipped", "corpus_input_required", null)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "ingest", "corpus_input_required", "Use only unchanged original files listed in the session corpus inventory", 4)
  }
  const refusal = remoteRefusal(ledger)
  if (refusal) {
    appendEvent(ledger, "ingest", "skipped", refusal, null)
    writeLedger(sessionDir, ledger)
    return emitFailure(
      flags,
      "ingest",
      refusal,
      refusal === "invalid_notebook" ? "the probe rejected the notebook id" : "the probe is not authenticated",
      4,
    )
  }
  if (!ledger.notebook?.id) {
    appendEvent(ledger, "ingest", "skipped", "notebook_unvalidated", null)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "ingest", "notebook_unvalidated", "the probe never confirmed a notebook id", 4)
  }
  if (ledger.notebook.id !== resolved.id) {
    appendEvent(ledger, "ingest", "skipped", "notebook_mismatch", null)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "ingest", "notebook_mismatch", "the resolved notebook differs from the probe's", 4)
  }
  const target = resolveNlm({ flag: flags.nlm, env })
  if (target.missing || target.kind === "cmd") {
    const code = target.missing ?? "nlm_not_executable"
    appendEvent(ledger, "ingest", "skipped", code, null)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "ingest", code, "no executable nlm", 4)
  }
  const profile = profileSourceOf({ flag: flags["profile-dir"], env })
  const prefix = parsePrefix(flags["nlm-args-prefix"])
  const runner = makeRunner({ target, prefix, profileDir: profile.dir })
  const probeTimeout = intFlag(flags, "timeout-ms", PROBE_TIMEOUT_MS)
  const uploadTimeout = intFlag(flags, "timeout-ms", UPLOAD_TIMEOUT_MS)
  const aclTimeout = flags["timeout-ms"] !== undefined ? uploadTimeout : ACL_TIMEOUT_MS
  const refresher = makeAuthRefresher({
    target, prefix, profile, env, ledger,
    timeoutMs: intFlag(flags, "reauth-timeout-ms", REAUTH_TIMEOUT_MS, true),
  })
  const get = await runner(["notebook", "get", resolved.id, "--json"], { timeoutMs: probeTimeout, cwd: sessionDir })
  if (noteSideEffects(ledger, get)) {
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "ingest", "auth_probe_side_effects", "the child changed the owner profile", 4)
  }
  if (get.exit !== 0 || get.timedOut || !confirmNotebookJson(get.stdout, resolved.id)) {
    const code = get.timedOut ? "timeout" : looksAuthError(get.stderr) ? "nlm_unauthenticated" : "invalid_notebook"
    if (code === "nlm_unauthenticated") await handleAuthFailure(ledger, runner, probeTimeout, sessionDir, refresher)
    appendEvent(ledger, "ingest", "skipped", code, null)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "ingest", code, "notebook validation failed", 4)
  }
  const allowRoots = (flags["allow-root"] ?? []).map((root) => resolve(root))
  const pii = allowPiiOf(flags)
  const entries = await scanInputs(inputs, {
    sessionDir,
    allowRoots,
    allowHuge: flags["allow-huge"] === true,
    allowPii: pii.allowPii,
    piiReason: pii.reason,
    timeoutMs: probeTimeout,
    env,
  })
  const stageDir = join(sessionDir, STAGE_DIR_NAME)
  mkdirSync(stageDir, { recursive: true })
  const verifyRecord = readOptionalJson(join(sessionDir, VERIFY_NAME))
  const waitTimeout = intFlag(flags, "wait-timeout-sec", WAIT_TIMEOUT_SEC)
  let uploaded = 0
  let denied = 0
  const recordDenied = (row, overrides, code, ref = null) => {
    ledger.sources.push(ledgerRowFor(row, overrides))
    appendEvent(ledger, "ingest", "skipped", code, ref)
    denied += 1
    writeLedger(sessionDir, ledger)
  }
  for (const entry of entries) {
    const row = entry.row
    if (row.scan_verdict === "deny") {
      recordDenied(row, {}, row.reason)
      continue
    }
    if (ledger.probe?.remote_disabled === true) {
      recordDenied(row, { reason: "auth_expired" }, "auth_expired")
      continue
    }
    if (basename(row.origin_path) === "SYNTHESIS.verified.md") {
      const expected = verifyRecord?.upload_copy_sha256
      if (typeof expected !== "string" || expected !== row.sha256) {
        recordDenied(row, { reason: "synthesis_unverified" }, "synthesis_unverified")
        continue
      }
    }
    let ledgerRow
    const stage = await withUploadStage(entry, {
      stageDir, aclTimeout, exclusive: false, removeOnRelease: false, title: null,
    }, async (staged, fileArgs) => {
      ledgerRow = ledgerRowFor(row, { path: toPosix(relative(sessionDir, staged)), upload_state: "unknown" })
      ledger.sources.push(ledgerRow)
      writeLedger(sessionDir, ledger)
      try {
        return await runner(
          ["source", "add", resolved.id, ...fileArgs, "--wait", "--wait-timeout", String(waitTimeout)],
          { timeoutMs: uploadTimeout, cwd: sessionDir },
        )
      } catch (error) {
        if (!(error instanceof Error)) throw error
        return { exit: null, stdout: Buffer.alloc(0), stderr: Buffer.from(error.message), timedOut: false, latencyMs: 0 }
      }
    })
    if (stage.releaseFailures?.length) {
      appendEvent(ledger, "ingest", "degraded", "stage_release_failed", stage.releaseFailures.join(","))
    }
    if (stage.code) {
      recordDenied(row, { reason: stage.code }, stage.code, stage.aclTimedOut ? "timeout" : null)
      continue
    }
    const { add, afterHash } = stage
    noteSideEffects(ledger, add)
    ledgerRow.upload_exit = add.exit
    ledgerRow.upload_latency_ms = add.latencyMs
    ledgerRow.stderr_tail = redactTail(add.stderr, 200)
    if (add.timedOut || add.exit === 124) {
      ledgerRow.upload_state = "unknown"
      ledgerRow.reason = "timeout"
      appendEvent(ledger, "ingest", "degraded", "timeout", null)
      denied += 1
    } else if (add.exit !== 0) {
      ledgerRow.upload_state = "unknown"
      ledgerRow.reason = "upload_failed"
      appendEvent(ledger, "ingest", "degraded", "upload_failed", null)
      denied += 1
      await handleAuthFailure(ledger, runner, probeTimeout, sessionDir, refresher)
    } else if (afterHash !== row.sha256) {
      ledgerRow.upload_state = "unknown"
      ledgerRow.reason = "upload_hash_mismatch"
      appendEvent(ledger, "ingest", "degraded", "upload_hash_mismatch", null)
      denied += 1
    } else {
      const printed = parsePrintedSourceId(add.stdout.toString("utf8"))
      if (!printed) {
        ledgerRow.upload_state = "uploaded_unbound"
        ledgerRow.reason = "source_id_unbound"
        appendEvent(ledger, "ingest", "degraded", "uploaded_unbound", null)
        denied += 1
      } else {
        const list = await runner(["source", "list", resolved.id, "--json"], { timeoutMs: probeTimeout, cwd: sessionDir })
        noteSideEffects(ledger, list)
        if (list.exit === 0 && !list.timedOut && jsonContainsId(list.stdout.toString("utf8"), printed)) {
          const snapshotId = nextSnapshotId(sessionDir)
          writeIngestSnapshot(sessionDir, snapshotId, ledgerRow, entry.uploadedBytes)
          ledgerRow.upload_state = "uploaded"
          ledgerRow.source_id = printed
          ledgerRow.snapshot_id = snapshotId
          ledgerRow.notebook_id = resolved.id
          ledgerRow.remote_source_id = printed
          ledgerRow.uploaded_snapshot_sha256 = row.sha256
          appendEvent(ledger, "ingest", "ok", "uploaded", printed)
          uploaded += 1
        } else {
          ledgerRow.upload_state = "uploaded_unbound"
          ledgerRow.reason = "source_id_unbound"
          appendEvent(ledger, "ingest", "degraded", "uploaded_unbound", null)
          denied += 1
          if (looksAuthError(list.stderr)) await handleAuthFailure(ledger, runner, probeTimeout, sessionDir, refresher)
        }
      }
    }
    writeLedger(sessionDir, ledger)
  }
  writeLedger(sessionDir, ledger)
  const exitCode = uploaded > 0 && denied === 0 ? 0 : uploaded > 0 ? 3 : 1
  printJson(
    {
      ok: exitCode === 0,
      command: "ingest",
      uploaded,
      denied,
      exit: exitCode,
      sources: ledger.sources.map((source) => ({
        path: source.path,
        origin_path: source.origin_path,
        sha256: source.sha256,
        upload_state: source.upload_state,
        source_id: source.source_id,
        snapshot_id: source.snapshot_id,
        reason: source.reason,
      })),
    },
    flags.json,
  )
  return exitCode
}

// ---------------------------------------------------------------------------
// Verified reports are never corpus inputs or query evidence.
// ---------------------------------------------------------------------------

function archiveError(code) {
  return Object.assign(fail(code, "archive-report refused"), { archive: true })
}

function canonicalPath(raw) {
  // Reject aliases before resolve() erases traversal, trailing separators or
  // drive-relative syntax. Compare the native path too (Windows short names).
  const path = raw.replaceAll("\\", "/")
  const local = process.platform === "win32" ? path.replace(/^[a-z]:(?=\/)/i, "") : path
  if (!local || path.startsWith("//") || local.includes("//") || /[:\x00-\x1f<>"|?*]/.test(local) ||
      (process.platform !== "win32" && raw.includes("\\")) ||
      local.split("/").some((part) => part !== "." && (/[. ]$/.test(part) ||
        /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³]) *(?:\.|$)/i.test(part)))) return null
  const abs = resolve(raw)
  const components = []
  for (let current = abs; ; current = dirname(current)) {
    components.push(current)
    if (dirname(current) === current) break
  }
  for (const current of components.reverse()) {
    const stat = lstatSync(current, { throwIfNoEntry: false })
    if (!stat || stat.isSymbolicLink()) return null
  }
  return realpathSync.native(abs) === abs ? abs : null
}

function archivePath(sessionDir, flags) {
  let root = flags["workspace-root"]
  if (root === undefined) {
    let current = sessionDir
    while (basename(current) !== ".omo") {
      if (dirname(current) === current) throw archiveError("workspace_root_unresolved")
      current = dirname(current)
    }
    root = dirname(current)
  }
  const workspace = canonicalPath(root)
  const report = canonicalPath(flags.report)
  if (!workspace || !report || !lstatSync(workspace).isDirectory() ||
      dirname(report) !== join(workspace, ".omo", "reports") || !flags.report.endsWith(".md") ||
      extname(report) !== ".md" || pathDenial(workspace, process.env) || pathDenial(report, process.env) ||
      DENY_GLOB_PATTERNS.some((pattern) => pattern.test(basename(report)))) throw archiveError("archive_path_denied")
  const stat = lstatSync(report)
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > MAX_FILE_BYTES) throw archiveError("archive_path_denied")
  return report
}

function screenReport(bytes) {
  const denied = archiveError("archive_content_denied")
  if (bytes.length > MAX_FILE_BYTES || bytes.includes(0)) throw denied
  let text
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch (error) {
    if (!(error instanceof TypeError)) throw error
    throw denied
  }
  const markers = /^[ \t]*(?:(?:>|[-*+](?=[ \t]))[ \t]*)+/gm
  const markdown = text.normalize("NFKC").replace(markers, "")
  if (text.startsWith("%PDF-") || contentDenials(text, { allowPii: false }) ||
      (markdown.includes("```") && contentDenials(markdown, { allowPii: false })) ||
      contentDenials(markdown.replaceAll("`", "").replace(markers, ""), { allowPii: false })) throw denied
}

function archiveTitle(raw, hash) {
  const title = (raw ?? `verified-report-${hash.slice(0, 12)}`).normalize("NFKC").trim()
  if (!/^[\p{L}\p{M}\p{N} _().-]{1,96}$/u.test(title) || title.startsWith("-") ||
      title.includes("..") || contentDenials(title, { allowPii: false })) throw archiveError("archive_title_denied")
  return title
}

function verifiedReport(sessionDir, report, notebook) {
  const invalid = archiveError("report_unverified")
  const receipt = (name) => {
    const path = join(sessionDir, name)
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat?.isFile() || stat.nlink !== 1) throw invalid
    return readOptionalJson(path)
  }
  const ready = receipt("notebooklm-report-ready.json")
  const pass = receipt("notebooklm-check-report.json")
  if (ready?.notebook !== notebook || ready.state === "skipped" || ready.report !== toPosix(report) ||
      pass?.ok !== true || pass.verdict !== "PASS" || pass.notebook_id !== notebook ||
      lstatSync(join(sessionDir, "notebooklm-skip.json"), { throwIfNoEntry: false })) throw invalid
  const uploadedBytes = readFileSync(report)
  const sha256 = sha256Bytes(uploadedBytes)
  if (sha256 !== pass.report_sha256) throw archiveError("report_hash_mismatch")
  let live
  try {
    live = verifyReport(sessionDir, report, { policy: pass.policy ?? undefined })
  } catch (error) {
    if (!(error instanceof Error)) throw error
    throw invalid
  }
  if (!isDeepStrictEqual(pass, live)) throw invalid
  screenReport(uploadedBytes)
  return { row: { sha256 }, uploadedBytes }
}

const ARCHIVES = "notebooklm-archives.json"
const ARCHIVE_LOCK = "notebooklm-archives.lock"

function archiveKey(notebook, hash) {
  return sha256Text(JSON.stringify([notebook, hash]))
}

function validSourceId(id) {
  return typeof id === "string" && /^[a-z0-9_-]{1,128}$/i.test(id) && !contentDenials(id, { allowPii: false })
}

function readArchives(sessionDir) {
  const path = join(sessionDir, ARCHIVES)
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return { schema: 1, archives: {}, post_archive_health: {
    remote_disabled: false, profile_side_effects: false, code: null, at: null,
  } }
  const malformed = fail("RecordMalformed", "invalid archive record")
  if (!stat.isFile() || stat.nlink !== 1) throw malformed
  const store = readOptionalJson(path)
  const health = store?.post_archive_health
  if (store?.schema !== 1 || !isPlainObject(store.archives) || !isPlainObject(health) ||
      typeof health.remote_disabled !== "boolean" || typeof health.profile_side_effects !== "boolean" ||
      (health.profile_side_effects && !health.remote_disabled) ||
      (health.remote_disabled ? typeof health.code !== "string" || typeof health.at !== "string" :
        health.code !== null || health.at !== null)) throw malformed
  for (const [key, row] of Object.entries(store.archives)) {
    if (!isPlainObject(row) || typeof row.notebook_id !== "string" || !row.notebook_id ||
        typeof row.report !== "string" || typeof row.title !== "string" || !row.title ||
        typeof row.report_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(row.report_sha256) ||
        key !== archiveKey(row.notebook_id, row.report_sha256) || row.evidence_role !== "archive_only" ||
        !["unknown", "uploaded", "uploaded_unbound"].includes(row.upload_state) ||
        (row.reason !== null && typeof row.reason !== "string") ||
        (row.upload_exit !== null && !Number.isInteger(row.upload_exit)) ||
        (row.stderr_tail !== null && typeof row.stderr_tail !== "string") ||
        (row.upload_state === "uploaded" ?
          !validSourceId(row.remote_source_id) || row.upload_exit !== 0 ||
          typeof row.archived_at !== "string" || row.reason !== null :
          row.remote_source_id !== null || row.archived_at !== null)) throw malformed
  }
  return store
}

function archiveRefusal(sessionDir) {
  const store = readArchives(sessionDir)
  if (Object.values(store.archives).some((row) => row.upload_state !== "unknown")) return "archive_sealed"
  if (store.post_archive_health.remote_disabled) return "archive_remote_disabled"
  if (lstatSync(join(sessionDir, ARCHIVE_LOCK), { throwIfNoEntry: false })) return "archive_in_progress"
  return null
}

function childJson(run) {
  if (run.exit !== 0 || run.timedOut || run.spawnError) return null
  try {
    return JSON.parse(run.stdout.toString("utf8"))
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    return null
  }
}

function matchesNotebook(parsed, notebook) {
  const ids = [parsed, parsed?.value, parsed?.result, parsed?.data, parsed?.notebook]
    .filter(isPlainObject).flatMap((node) => ["id", "notebook_id", "notebookId"]
      .filter((key) => Object.hasOwn(node, key)).map((key) => node[key]))
  return ids.length > 0 && ids.every((id) => id === notebook)
}

function corpusIds(rows, notebook) {
  if (!Array.isArray(rows) || rows.length !== 42 || !rows.every((row) => isPlainObject(row) &&
      typeof row.id === "string" && /^[a-z0-9_-]{1,128}$/i.test(row.id) &&
      ["source_id", "sourceId"].every((key) => !Object.hasOwn(row, key) || row[key] === row.id) &&
      ["notebook", "notebook_id", "notebookId"].every((key) => !Object.hasOwn(row, key) || row[key] === notebook))) return null
  const ids = rows.map((row) => row.id)
  return new Set(ids).size === ids.length ? sha256Text(JSON.stringify(ids.sort())) : null
}

function matchingCorpusList(run, corpus, probe) {
  return run.profileCopy === "copied" && run.profileBefore === probe.profile_sha256_after &&
    run.profileAfter === run.profileBefore && !run.stderr.length && sha256Bytes(run.stdout) === corpus.pins.list &&
    !!probe.corpus_ids_sha256 && corpusIds(childJson(run), corpus.notebook) === probe.corpus_ids_sha256
}

function claimCorpusStep(step, value) {
  try {
    writeFileSync(corpusClaimPath(step), JSON.stringify(value), { flag: "wx", mode: 0o600, flush: true })
  } catch (error) {
    if (error.code !== "EEXIST") throw error
    throw fail("reattachment_invalid", "post-import step already claimed")
  }
}

function corpusToolMatches(ledger, corpus, tool) {
  const { target, profile, prefix } = tool
  const version = readNlmVersion({ exePath: target.path, env: process.env })
  return target.kind === "exe" && basename(target.path).toLowerCase() === "nlm.exe" &&
    ledger.nlm_version === "0.16.9" && ledger.notebook?.id === corpus.notebook &&
    (!process.env.NOTEBOOKLM_NOTEBOOK_ID || process.env.NOTEBOOKLM_NOTEBOOK_ID === corpus.notebook) &&
    !!ledger.probe?.corpus_ids_sha256 && freshRecoveryProbe(ledger.probe, corpus.notebook, corpus.finished_at) &&
    !!pairedInterpreter({ target, profile, prefix, version, probe: ledger.probe })
}

function beginReattachment(sessionDir, ledger, request) {
  const { flags } = request
  const invalid = fail("reattachment_invalid", "post-import provenance, probe or session invalid")
  const directory = canonicalPath(flags["reattach-from"])
  const state = lstatSync(join(sessionDir, LEDGER_NAME), { throwIfNoEntry: false })
  if (!directory || !canonicalPath(sessionDir) || !overlayCheck({ launcher: null, env: process.env }).ok ||
      insideRoots(corpusClaimPath("query"), [sessionDir]) || insideRoots(directory, [sessionDir]) ||
      readdirSync(sessionDir).some((name) => name !== LEDGER_NAME) || !state?.isFile() || state.nlink !== 1 ||
      !noUploadActivity(ledger) || ledger.research.length || ledger.queries.length || ledger.artifacts.length ||
      ledger.events.some((event) => !["probe", "auth", "check-overlay"].includes(event.op)) ||
      ["query", "queried", "archive", "archived"].some((step) => lstatSync(corpusClaimPath(step), { throwIfNoEntry: false }))) throw invalid
  const corpus = approvedCorpus(directory)
  if (flags.notebook !== corpus.notebook || flags["task-id"] !== corpus.task_id ||
      !verifiedRecovery(corpus.proof, { notebook_id: corpus.notebook, task_id: corpus.task_id, query: corpus.query }) ||
      !corpusToolMatches(ledger, corpus, request)) throw invalid
  claimCorpusStep("query", corpusAttempt(sessionDir, ledger, corpus))
  const path = join(sessionDir, REATTACHMENT)
  writeFileSync(path, `${JSON.stringify(corpus, null, 2)}\n`, { flag: "wx" })
  ledger.reattachment_sha256 = sha256File(path)
  writeFileSync(join(sessionDir, "notebooklm-notebook.json"),
    JSON.stringify({ id: corpus.notebook, source: "post-import-reattachment" }), { flag: "wx" })
  writeLedger(sessionDir, ledger)
  return corpus
}

async function uploadArchive(entry, row, context) {
  const { sessionDir, flags, persist, corpus, ledger } = context
  const target = resolveNlm({ flag: flags.nlm, env: process.env })
  if (target.missing || target.kind === "cmd") throw archiveError(target.missing ?? "nlm_not_executable")
  const profile = profileSourceOf({ flag: flags["profile-dir"], env: process.env })
  if (corpus && !corpusToolMatches(ledger, corpus, { target, profile, prefix: context.prefix })) {
    throw archiveError("reattachment_invalid")
  }
  const sandbox = makeRunner({ target, prefix: context.prefix, profileDir: profile.dir })
  const reauthTimeoutMs = intFlag(flags, "reauth-timeout-ms", REAUTH_TIMEOUT_MS, true)
  let archiveRefreshed = false
  const confirmArchiveAuth = async () => {
    const attempt = await refreshAuthOnce({
      target,
      prefix: context.prefix,
      profile,
      env: process.env,
      cwd: sessionDir,
      timeoutMs: reauthTimeoutMs,
    })
    if (attempt?.state !== "refreshed") return false
    const check = await sandbox(["login", "--check"], { timeoutMs: intFlag(flags, "timeout-ms", PROBE_TIMEOUT_MS), cwd: sessionDir })
    if (check.profileBefore !== check.profileAfter) {
      context.store.post_archive_health = { remote_disabled: true, profile_side_effects: true, code: "auth_probe_side_effects", at: nowIso() }
      persist()
      throw archiveError("auth_probe_side_effects")
    }
    const { auth } = recordAuthCheck({}, check)
    return auth === "authenticated"
  }
  const run = async (args, fallback = PROBE_TIMEOUT_MS, { allowRefresh = false } = {}) => {
    const result = await sandbox(args, { timeoutMs: intFlag(flags, "timeout-ms", fallback), cwd: sessionDir })
    const changed = result.profileBefore !== result.profileAfter
    const expired = result.exit === 2 || clientAuthExpired(result) || looksAuthError(result.stderr)
    if (changed || expired) {
      if (expired && !changed && allowRefresh && !archiveRefreshed && reauthTimeoutMs > 0) {
        archiveRefreshed = true
        if (await confirmArchiveAuth()) return run(args, fallback, { allowRefresh: false })
      }
      const code = changed ? "auth_probe_side_effects" : "nlm_unauthenticated"
      context.store.post_archive_health = { remote_disabled: true, profile_side_effects: changed, code, at: nowIso() }
      persist()
      throw archiveError(code)
    }
    return result
  }
  const notebook = row.notebook_id
  const stageDir = join(sessionDir, STAGE_DIR_NAME)
  mkdirSync(stageDir, { recursive: true })
  const stage = await withUploadStage(entry, {
    stageDir, aclTimeout: intFlag(flags, "timeout-ms", ACL_TIMEOUT_MS),
    exclusive: true, removeOnRelease: true, title: row.title,
  }, async (staged, fileArgs) => {
    screenReport(readFileSync(staged))
    const get = await run(["notebook", "get", notebook, "--json"], PROBE_TIMEOUT_MS, { allowRefresh: true })
    if (!matchesNotebook(childJson(get), notebook)) throw archiveError("invalid_notebook")
    if (corpus) {
      const details = childJson(get)
      if (details.source_count !== corpus.imported || corpusIds(details.sources, notebook) !== ledger.probe.corpus_ids_sha256 ||
          !matchingCorpusList(await run(["source", "list", notebook, "--json"], PROBE_TIMEOUT_MS, { allowRefresh: true }), corpus, ledger.probe)) {
        throw archiveError("reattachment_invalid")
      }
    }
    // The sandbox call may have taken time. Re-pin live evidence and the
    // protected copy before crossing the irreversible source-add boundary.
    if (archivePath(sessionDir, flags) !== context.report ||
        verifiedReport(sessionDir, context.report, notebook).row.sha256 !== row.report_sha256 ||
        !canonicalPath(staged) || lstatSync(staged).nlink !== 1 || sha256File(staged) !== row.report_sha256) {
      throw archiveError("report_hash_mismatch")
    }
    context.store.archives[context.key] = row
    persist()
    return run(["source", "add", notebook, ...fileArgs, "--wait", "--wait-timeout",
      String(intFlag(flags, "wait-timeout-sec", WAIT_TIMEOUT_SEC))], UPLOAD_TIMEOUT_MS, { allowRefresh: false })
  })
  if (stage.code) throw archiveError(stage.code)
  const { add } = stage
  row.upload_exit = add.exit
  if (stage.releaseFailures.length) throw archiveError("stage_release_failed")
  if (add.timedOut || add.exit === 124) throw archiveError("timeout")
  if (add.exit !== 0 || add.spawnError) throw archiveError("upload_failed")
  if (stage.afterHash !== row.report_sha256) throw archiveError("upload_hash_mismatch")
  row.upload_state = "uploaded_unbound"
  const ids = add.stdout.toString("utf8").split(/\r?\n/).map(parsePrintedSourceId).filter(Boolean)
  const [printed] = ids
  if (ids.length !== 1 || !validSourceId(printed)) throw archiveError("source_id_unbound")
  const parsed = childJson(await run(["source", "list", notebook, "--json"], PROBE_TIMEOUT_MS, { allowRefresh: true }))
  const sources = Array.isArray(parsed) ? parsed : parsed?.sources ?? parsed?.value ?? parsed?.data
  if (!Array.isArray(sources) || !sources.some((source) => source?.id === printed)) throw archiveError("source_id_unbound")
  if (corpus && (!Array.isArray(parsed) || parsed.length !== corpus.imported + 1 ||
      corpusIds(parsed.filter((source) => source?.id !== printed), notebook) !== ledger.probe.corpus_ids_sha256 ||
      !["notebook", "notebook_id", "notebookId"].every((field) => {
        const added = parsed.find((source) => source?.id === printed)
        return !Object.hasOwn(added, field) || added[field] === notebook
      }))) throw archiveError("source_id_unbound")
  row.upload_state = "uploaded"
  row.remote_source_id = printed
  row.archived_at = nowIso()
}

async function archiveLocked(sessionDir, flags, prefix) {
  const store = readArchives(sessionDir)
  const overlay = overlayCheck({ launcher: null, env: process.env })
  if (!overlay.ok) throw archiveError(overlay.reason)
  const report = archivePath(sessionDir, flags)
  const ledger = readLedger(sessionDir)
  if (remoteRefusal(ledger) || ledger.probe?.state !== "authenticated" || ledger.probe.auth !== "authenticated" ||
      ledger.probe.remote_disabled !== false || ledger.probe.profile_side_effects !== false) throw archiveError("nlm_unauthenticated")
  const notebook = resolveNotebookId({ flag: notebookFlagOf(flags), env: process.env, sessionDir })?.id
  const binding = join(sessionDir, "notebooklm-notebook.json")
  if (!notebook || notebook !== ledger.notebook?.id || !/^[a-z0-9_][a-z0-9_-]*$/i.test(notebook) ||
      (lstatSync(binding, { throwIfNoEntry: false }) && readOptionalJson(binding)?.id !== notebook)) {
    throw archiveError("notebook_mismatch")
  }
  const entry = verifiedReport(sessionDir, report, notebook)
  const hash = entry.row.sha256
  const title = archiveTitle(flags.title, hash)
  const key = archiveKey(notebook, hash)
  const prior = store.archives[key]
  const attached = corpusScope(sessionDir, ledger)
  if (prior) {
    switch (prior.upload_state) {
      case "uploaded":
        if (attached && !confirmedCorpusArchive(sessionDir)) throw archiveError("reattachment_invalid")
        return { already_archived: true, remote_source_id: prior.remote_source_id }
      case "uploaded_unbound": throw archiveError("archive_state_unbound")
      case "unknown": throw archiveError("archive_state_unknown")
      default: throw fail("RecordMalformed", "invalid archive state")
    }
  }
  if (store.post_archive_health.remote_disabled) {
    const canRecoverCleanAuth = !attached &&
      store.post_archive_health.code === "nlm_unauthenticated" &&
      store.post_archive_health.profile_side_effects === false &&
      Object.keys(store.archives).length === 0 &&
      intFlag(flags, "reauth-timeout-ms", REAUTH_TIMEOUT_MS, true) > 0
    if (!canRecoverCleanAuth) throw archiveError("archive_remote_disabled")
    const target = resolveNlm({ flag: flags.nlm, env: process.env })
    if (target.missing || target.kind === "cmd") throw archiveError(target.missing ?? "nlm_not_executable")
    const profile = profileSourceOf({ flag: flags["profile-dir"], env: process.env })
    const sandbox = makeRunner({ target, prefix, profileDir: profile.dir })
    const checkTimeout = intFlag(flags, "timeout-ms", PROBE_TIMEOUT_MS)
    let check = await sandbox(["login", "--check"], { timeoutMs: checkTimeout, cwd: sessionDir })
    if (check.profileBefore !== check.profileAfter) {
      store.post_archive_health = { remote_disabled: true, profile_side_effects: true, code: "auth_probe_side_effects", at: nowIso() }
      writeJsonAtomic(join(sessionDir, ARCHIVES), store)
      throw archiveError("auth_probe_side_effects")
    }
    let { auth } = recordAuthCheck({}, check)
    if (auth !== "authenticated") {
      const attempt = await refreshAuthOnce({
        target,
        prefix,
        profile,
        env: process.env,
        cwd: sessionDir,
        timeoutMs: intFlag(flags, "reauth-timeout-ms", REAUTH_TIMEOUT_MS, true),
      })
      if (attempt?.state === "refreshed") {
        check = await sandbox(["login", "--check"], { timeoutMs: checkTimeout, cwd: sessionDir })
        if (check.profileBefore !== check.profileAfter) {
          store.post_archive_health = { remote_disabled: true, profile_side_effects: true, code: "auth_probe_side_effects", at: nowIso() }
          writeJsonAtomic(join(sessionDir, ARCHIVES), store)
          throw archiveError("auth_probe_side_effects")
        }
        auth = recordAuthCheck({}, check).auth
      }
    }
    if (auth !== "authenticated") throw archiveError("archive_remote_disabled")
    store.post_archive_health = { remote_disabled: false, profile_side_effects: false, code: null, at: null }
    writeJsonAtomic(join(sessionDir, ARCHIVES), store)
  }
  const corpus = attached ? approvedCorpus(readOptionalJson(join(sessionDir, REATTACHMENT))?.directory) : null
  if (attached) {
    if (!corpus || existsSync(join(sessionDir, ARCHIVES)) || ledger.events.some((event) => event.op === "archive-report") ||
        existsSync(corpusClaimPath("archive")) || existsSync(corpusClaimPath("archived"))) throw archiveError("reattachment_invalid")
    claimCorpusStep("archive", corpusArchiveSeal(sessionDir))
  }
  const row = {
    notebook_id: notebook, report: toPosix(report), report_sha256: hash, title, evidence_role: "archive_only",
    upload_state: "unknown", remote_source_id: null, archived_at: null, reason: null, upload_exit: null, stderr_tail: null,
  }
  const persist = () => writeJsonAtomic(join(sessionDir, ARCHIVES), store)
  try {
    await uploadArchive(entry, row, { sessionDir, flags, store, key, persist, prefix, report, corpus, ledger })
  } catch (error) {
    row.reason = error.archive ? error.code : "archive_failed"
    throw error
  } finally {
    if (store.archives[key] || store.post_archive_health.remote_disabled) {
      persist()
      const latest = readLedger(sessionDir)
      appendEvent(latest, "archive-report", row.reason ? "degraded" : "ok", row.reason ?? "uploaded", key)
      writeLedger(sessionDir, latest)
    }
  }
  if (attached) claimCorpusStep("archived", corpusArchiveSeal(sessionDir, true))
  return { already_archived: false, remote_source_id: row.remote_source_id }
}

async function cmdArchiveReport(flags) {
  const prefix = parsePrefix(flags["nlm-args-prefix"])
  try {
    const sessionDir = canonicalPath(flags["session-dir"])
    if (!sessionDir || !lstatSync(sessionDir).isDirectory()) throw archiveError("archive_path_denied")
    const lock = join(sessionDir, ARCHIVE_LOCK)
    try {
      writeFileSync(lock, "", { flag: "wx" })
    } catch (error) {
      if (error.code === "EEXIST") throw archiveError("archive_in_progress")
      throw error
    }
    let result
    try {
      result = await archiveLocked(sessionDir, flags, prefix)
    } finally {
      unlinkSync(lock)
    }
    printJson({ ok: true, command: "archive-report", ...result }, flags.json)
    return 0
  } catch (error) {
    if (error.code === "RecordMalformed") throw error
    const code = error.archive ? error.code : "archive_failed"
    return emitFailure(flags, "archive-report", code, "archive-report refused", 4)
  }
}

// ---------------------------------------------------------------------------
// query (contract section 5)
// ---------------------------------------------------------------------------

function currentSnapshotHash(sessionDir, snapshotId) {
  const dir = join(sessionDir, "sources", snapshotId)
  for (const name of ["text.txt", "raw.bin"]) {
    const path = join(dir, name)
    if (existsSync(path)) return sha256File(path)
  }
  return null
}

function writeCommandSnapshot(sessionDir, snapshotId, { argv, cwd, exit, stdout, stderr }) {
  const dir = join(sessionDir, "sources", snapshotId)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "raw.bin"), stdout)
  writeFileSync(join(dir, "text.txt"), stdout)
  const stdoutSha = sha256Bytes(stdout)
  writeJsonAtomic(join(dir, "meta.json"), {
    source_id: snapshotId,
    url: `command:${argv.join(" ")}`,
    observed_at: nowIso(),
    sha256: stdoutSha,
    extractor: "tool:source-snapshot@1",
    revision: null,
    kind: "command",
    provenance: "secondary",
    text_source: "decoded",
    charset: "utf-8",
  })
  writeJsonAtomic(join(dir, "command.json"), {
    argv,
    cwd,
    exit_status: exit,
    stdout_sha256: stdoutSha,
    stderr_sha256: sha256Bytes(stderr),
  })
  return { dir, sha256: stdoutSha }
}

function normalizeSnapshotId(value) {
  const match = /^S?(\d+)$/.exec(String(value ?? "").trim())
  if (!match) throw usage("--source-id must be S<n>")
  return `S${match[1]}`
}

async function existingSourcesReceipt(ledger, runner, request) {
  const { notebook, timeoutMs, cwd } = request
  const args = ["source", "list", notebook, "--json"]
  const run = await runner(args, { timeoutMs, cwd })
  noteSideEffects(ledger, run)
  if (ledger.probe?.remote_disabled) return { code: "auth_probe_side_effects" }
  const failed = { code: "source_list_failed" }
  if (run.timedOut || run.exit !== 0 || run.spawnError) {
    if (looksAuthError(run.stderr)) await handleAuthFailure(ledger, runner, timeoutMs, cwd, request.refresher)
    return run.timedOut || run.exit === 124 ? { code: "timeout" } : failed
  }
  if (request.corpus && !matchingCorpusList(run, request.corpus, ledger.probe)) return { code: "reattachment_invalid" }
  const raw = run.stdout.toString("utf8")
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    if (error instanceof SyntaxError) return failed
    throw error
  }
  const entries = Array.isArray(parsed) ? parsed : parsed?.sources
  if (!Array.isArray(entries) || parsed.error || parsed.ok === false || parsed.success === false ||
      !entries.every((entry) => typeof entry?.id === "string" && entry.id.trim() &&
        (entry.notebook_id ?? entry.notebook ?? notebook) === notebook)) return failed
  if (!entries.length) return { code: "no_existing_sources" }
  const sourceCount = new Set(entries.map((entry) => entry.id)).size
  return { argv: run.argv, exit_status: run.exit, stdout_sha256: sha256Bytes(run.stdout), source_count: sourceCount }
}

async function cmdQuery(flags) {
  const sessionDir = requireSessionDir(flags)
  const sealed = archiveRefusal(sessionDir)
  if (sealed) return emitFailure(flags, "query", sealed, "archive prevents further queries", 4)
  const env = process.env
  if (flags.question === undefined) throw usage("query needs --question")
  const ledger = readLedger(sessionDir)
  const resolved = resolveNotebookId({ flag: notebookFlagOf(flags), env, sessionDir })
  if (!resolved) {
    appendEvent(ledger, "query", "skipped", "no_notebook_id", null)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "query", "no_notebook_id", "no notebook id (--notebook, NOTEBOOKLM_NOTEBOOK_ID, session file)", 4)
  }
  const refusal = remoteRefusal(ledger)
  if (refusal) {
    appendEvent(ledger, "query", "skipped", refusal, null)
    writeLedger(sessionDir, ledger)
    return emitFailure(
      flags,
      "query",
      refusal,
      refusal === "invalid_notebook" ? "the probe rejected the notebook id" : "the probe is not authenticated",
      4,
    )
  }
  if (!ledger.notebook?.id) {
    appendEvent(ledger, "query", "skipped", "notebook_unvalidated", null)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "query", "notebook_unvalidated", "the probe never confirmed a notebook id", 4)
  }
  if (ledger.notebook.id !== resolved.id) {
    appendEvent(ledger, "query", "skipped", "notebook_mismatch", null)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "query", "notebook_mismatch", "the resolved notebook differs from the probe's", 4)
  }
  const remoteIds = []
  if (flags["source-id"] === undefined) {
    for (const source of ledger.sources) {
      if (source.upload_state !== "uploaded") continue
      if (typeof source.snapshot_id !== "string" || typeof source.uploaded_snapshot_sha256 !== "string") continue
      if (currentSnapshotHash(sessionDir, source.snapshot_id) !== source.uploaded_snapshot_sha256) {
        appendEvent(ledger, "query", "skipped", "source_changed", source.snapshot_id)
        writeLedger(sessionDir, ledger)
        return emitFailure(
          flags,
          "query",
          "source_changed",
          `${source.snapshot_id} changed since the upload; re-upload it`,
          4,
        )
      }
    }
  }
  if (flags["source-id"] !== undefined) {
    const snapshotId = normalizeSnapshotId(flags["source-id"])
    const binding = ledger.sources.find(
      (source) =>
        source.snapshot_id === snapshotId &&
        source.upload_state === "uploaded" &&
        typeof source.remote_source_id === "string" &&
        source.notebook_id === resolved.id,
    )
    if (!binding) {
      appendEvent(ledger, "query", "skipped", "source_unbound", snapshotId)
      writeLedger(sessionDir, ledger)
      return emitFailure(flags, "query", "source_unbound", `${snapshotId} has no recorded upload binding`, 4)
    }
    if (currentSnapshotHash(sessionDir, snapshotId) !== binding.uploaded_snapshot_sha256) {
      appendEvent(ledger, "query", "skipped", "source_changed", snapshotId)
      writeLedger(sessionDir, ledger)
      return emitFailure(flags, "query", "source_changed", `${snapshotId} changed since the upload; re-upload it`, 4)
    }
    remoteIds.push(binding.remote_source_id)
  }
  const questionDenial = contentDenials(flags.question, { allowPii: false })
  if (questionDenial) {
    appendEvent(ledger, "query", "skipped", questionDenial.code, null)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "query", questionDenial.code, "the question was denied by the content policy", 4)
  }
  const target = resolveNlm({ flag: flags.nlm, env })
  if (target.missing || target.kind === "cmd") {
    const code = target.missing ?? "nlm_not_executable"
    appendEvent(ledger, "query", "skipped", code, null)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "query", code, "no executable nlm", 4)
  }
  const profile = profileSourceOf({ flag: flags["profile-dir"], env })
  const prefix = parsePrefix(flags["nlm-args-prefix"])
  const runner = makeRunner({ target, prefix, profileDir: profile.dir })
  const timeoutSec = flags["timeout-sec"] === undefined ? null : intFlag(flags, "timeout-sec", null)
  const timeoutMs = timeoutSec === null ? intFlag(flags, "timeout-ms", QUERY_TIMEOUT_MS) : timeoutSec * 1000
  const refresher = makeAuthRefresher({
    target, prefix, profile, env, ledger,
    timeoutMs: intFlag(flags, "reauth-timeout-ms", REAUTH_TIMEOUT_MS, true),
  })
  const corpus = flags["reattach-from"] === undefined ? null :
    beginReattachment(sessionDir, ledger, { flags, target, profile, prefix })
  const existing = remoteIds.length === 0 && noUploadActivity(ledger) ?
    await existingSourcesReceipt(ledger, runner, { notebook: resolved.id, timeoutMs, cwd: sessionDir, refresher, corpus }) : null
  if (existing?.code) {
    const skipped = ["auth_probe_side_effects", "no_existing_sources", "reattachment_invalid"].includes(existing.code)
    appendEvent(ledger, "query", skipped ? "skipped" : "degraded", existing.code, null)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "query", existing.code, "cannot confirm existing notebook sources", skipped ? 4 : 5)
  }
  if (corpus && (!existing || !isDeepStrictEqual(ledger, readLedger(sessionDir)) ||
      !isDeepStrictEqual(corpus, approvedCorpus(corpus.directory)) || archiveRefusal(sessionDir) ||
      existsSync(join(sessionDir, ARCHIVES)) || existsSync(join(sessionDir, "notebooklm-skip.json")) ||
      sha256File(join(sessionDir, REATTACHMENT)) !== ledger.reattachment_sha256 ||
      readOptionalJson(join(sessionDir, "notebooklm-notebook.json"))?.id !== corpus.notebook)) {
    throw fail("reattachment_invalid", "reattachment changed before query")
  }
  const research = corpus ?? (existing ? importedResearch(sessionDir, ledger) : null)
  const args = ["notebook", "query", resolved.id, flags.question, "--json"]
  if (remoteIds.length > 0) args.push("--source-ids", remoteIds.join(","))
  const run = await runner(args, { timeoutMs, cwd: sessionDir })
  const changedProfile = noteSideEffects(ledger, run)
  let state = "ok"
  let answer = null
  let conversationId = null
  if (run.timedOut || run.exit === 124) {
    state = "timeout"
  } else if (run.spawnError || run.exit !== 0 || (existing && changedProfile)) {
    state = "error"
  } else {
    let parsed = null
    try {
      parsed = JSON.parse(run.stdout.toString("utf8"))
    } catch {
      parsed = null
    }
    if (parsed === null) {
      state = "parse_error"
    } else {
      const answers = collectAnswers(parsed)
      if (answers.length !== 1) {
        state = "invalid_output"
      } else {
        answer = answers[0]
        conversationId = collectConversationId(parsed)
        if (!conversationId) state = "no_conversation_id"
        if (corpus) {
          const ids = [parsed, parsed.value, parsed.result, parsed.data].filter(isPlainObject)
            .flatMap((item) => ["conversation_id", "conversationId"].filter((key) => Object.hasOwn(item, key)))
          if (ids.length !== 1 || run.profileCopy !== "copied" || run.profileBefore !== ledger.probe.profile_sha256_after ||
              sha256Bytes(run.stdout) === corpus.historical_query_sha256) state = "invalid_output"
        }
      }
    }
  }
  if (state === "error" && looksAuthError(run.stderr)) await handleAuthFailure(ledger, runner, timeoutMs, sessionDir, refresher)
  const snapshotId = nextSnapshotId(sessionDir)
  const snapshot = writeCommandSnapshot(sessionDir, snapshotId, {
    argv: run.argv ?? childArgv(target, prefix, args),
    cwd: sessionDir,
    exit: run.exit,
    stdout: run.stdout ?? Buffer.alloc(0),
    stderr: run.stderr ?? Buffer.alloc(0),
  })
  const existingPath = join(snapshot.dir, "existing-sources.json")
  if (existing && state === "ok" && !ledger.probe?.remote_disabled) writeJsonAtomic(existingPath, existing)
  const stderrSha = sha256Bytes(run.stderr ?? Buffer.alloc(0))
  const queryRow = {
    id: `Q${ledger.queries.length + 1}`,
    question: flags.question,
    source_ids: remoteIds,
    conversation_id: conversationId,
    latency_ms: run.latencyMs ?? 0,
    exit: run.exit,
    state,
    snapshot_id: snapshotId,
    snapshot_sha256: snapshot.sha256,
    exit_status: run.exit,
    stderr_sha256: stderrSha,
    ...(existsSync(existingPath) ? { existing_sources_sha256: sha256File(existingPath) } : {}),
    ...(research ? { research_id: research.id, research_pin_sha256: research.pinSha256 } : {}),
  }
  ledger.queries.push(queryRow)
  if (state === "ok") {
    ledger.claim_candidates.push({
      id: `L${ledger.claim_candidates.length + 1}`,
      query_id: queryRow.id,
      statement: `OBSERVED: ${answer}`,
      snapshot_id: snapshotId,
      status: "unverified",
      provenance: "secondary",
    })
  }
  if (state === "invalid_output" || state === "parse_error") appendEvent(ledger, "query", "degraded", "invalid_output", snapshotId)
  else if (state === "no_conversation_id") appendEvent(ledger, "query", "degraded", "no_conversation_id", snapshotId)
  else if (state === "timeout") appendEvent(ledger, "query", "degraded", "timeout", snapshotId)
  else if (state === "error") appendEvent(ledger, "query", "degraded", "error", snapshotId)
  else appendEvent(ledger, "query", "ok", null, snapshotId)
  writeLedger(sessionDir, ledger)
  if (corpus && state === "ok") claimCorpusStep("queried", corpusQuerySeal(sessionDir, ledger))
  printJson(
    { source_id: remoteIds[0] ?? null, exit_status: run.exit, answer, conversation_id: conversationId, state,
      snapshot_id: snapshotId, research_pin_sha256: queryRow.research_pin_sha256 },
    flags.json,
  )
  return state === "ok" ? 0 : 5
}

// ---------------------------------------------------------------------------
// synthesis verify record + artifacts (contract section 9)
// ---------------------------------------------------------------------------

const CLAIM_ID_RE = /^C\d+$/
const FACT_REF_RE = /^[FQ]\d+$/
const PLACEHOLDER_RE = /\{\{\s*([FQ]\d+)\s*:\s*([^}:]*?)\s*((?::[^}]*)*)\}\}/g
const VERDICT_POSITIVE = new Set([
  "confirmed",
  "confirm",
  "pass",
  "passed",
  "verified",
  "verify",
  "ok",
  "true",
  "success",
  "succeeded",
])
const VERDICT_NEGATIVE = new Set(["refuted", "refute", "fail", "failed", "false", "rejected", "reject", "error"])
const NOT_RECORDED = new Set(["", "-", "n/a", "na", "none", "null", "no", "not run", "not done", "unknown", "tbd"])

function normalizeHeaderName(value) {
  return String(value ?? "")
    .replace(/`/g, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, " ")
}

function splitTableRow(line) {
  const cells = []
  let current = ""
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (char === "\\" && line[index + 1] === "|") {
      current += "|"
      index += 1
    } else if (char === "|") {
      cells.push(current)
      current = ""
    } else current += char
  }
  cells.push(current)
  const trimmed = cells.map((value) => value.trim())
  if (line.trim().startsWith("|")) trimmed.shift()
  if (line.trim().endsWith("|")) trimmed.pop()
  return trimmed
}

function isTableSeparator(line) {
  return /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line)
}

// Blank every line of a fenced code block so a claim table or a C<n> mention
// inside example code is never read as evidence.
function unfencedLines(text) {
  const lines = String(text ?? "").split(/\r?\n/)
  let fence = null
  return lines.map((line) => {
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
    if (fence === null) {
      if (marker) {
        fence = marker[1]
        return ""
      }
      return line
    }
    const closes =
      marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && line.trim() === marker[1]
    if (closes) fence = null
    return ""
  })
}

// One canonical key -> accepted header spellings; the first spelling found wins.
function columnMap(names, aliases) {
  const index = {}
  for (const [key, spellings] of Object.entries(aliases)) {
    for (const spelling of spellings) {
      const at = names.indexOf(normalizeHeaderName(spelling))
      if (at >= 0) {
        index[key] = at
        break
      }
    }
  }
  return index
}

function firstTable(text, aliases, requiredKeys) {
  const lines = unfencedLines(text)
  for (let at = 0; at < lines.length; at += 1) {
    if (!lines[at].trim().startsWith("|")) continue
    const names = splitTableRow(lines[at]).map(normalizeHeaderName)
    const index = columnMap(names, aliases)
    if (!requiredKeys.every((key) => index[key] !== undefined)) continue
    const start = isTableSeparator(lines[at + 1] ?? "") ? at + 2 : at + 1
    const rows = []
    for (let cursor = start; cursor < lines.length && lines[cursor].trim().startsWith("|"); cursor += 1) {
      const cells = splitTableRow(lines[cursor])
      if (cells.length < names.length) continue
      const row = {}
      for (const [key, column] of Object.entries(index)) row[key] = cells[column] ?? ""
      rows.push(row)
    }
    return { names, index, rows }
  }
  return null
}

const CLAIM_COLUMNS = {
  claim_id: ["claim_id", "claim id", "id"],
  statement: ["statement", "claim", "assertion"],
  risk: ["risk tier", "risk", "tier"],
  status: ["status", "state"],
  kind: ["kind", "claim kind", "shape", "type"],
  fact_ids: ["fact_ids", "fact ids", "facts"],
  observations: ["observations", "observation links", "observation_ids", "obs", "observation"],
  groups: ["groups", "observation groups", "group"],
  domains: ["domains", "source domains", "domain"],
  primary: ["primary", "primary source", "primary_source"],
  counter: ["counter", "counter search", "counter_search", "disproof", "disproof search"],
  valid_at: ["valid_at", "claim_valid_at", "time basis", "time_basis"],
  exception: ["exception", "single source exception", "single_source_exception"],
  verify: ["verify", "verify file", "verify_file"],
  observed_at: ["observed_at", "observed at"],
}

const OBSERVATION_COLUMNS = {
  observation: ["observation", "observation id", "observation_id", "id", "obs"],
  claims: ["claim", "claim id", "claim_id", "claims"],
  source: ["source", "source id", "source_id", "snapshot", "snapshot id", "snapshot_id"],
  group: ["group", "observation group", "observation_group", "group id"],
  kind: ["kind", "source kind", "source_kind", "tier", "provenance", "type", "role"],
  domain: ["domain", "source domain", "source_domain", "host"],
  quote: ["quote", "excerpt", "anchor", "text"],
  observed_at: ["observed_at", "observed at"],
  valid_at: ["valid_at", "claim_valid_at", "valid at", "time basis"],
  status: ["status", "state"],
  url: ["url", "source url", "link"],
}

function splitList(value) {
  return String(value ?? "")
    .split(/[,\s;]+/)
    .map((entry) => entry.trim())
    .filter(Boolean)
}

function normalizeRisk(value) {
  return /\bhigh\b/i.test(String(value ?? "")) ? "high" : "normal"
}

function normalizeKind(value, verifyFiles) {
  const text = String(value ?? "").toLowerCase()
  if (/\bnon[- ]?code\b/.test(text)) return "non-code"
  if (/\b(code|codebase|implementation|source-code|source code)\b/.test(text)) return "code"
  if (text.trim() !== "") return "non-code"
  return verifyFiles.length > 0 ? "code" : "non-code"
}

function claimIdsIn(value) {
  return splitList(value)
    .map((entry) => entry.replace(/^`|`$/g, ""))
    .filter((entry) => CLAIM_ID_RE.test(entry))
}

function verifiedClaimsSection(text) {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex((line) => /^##\s+(verified claims|verified-claims)\s*$/i.test(line))
  if (start < 0) return null
  let end = lines.length
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^##\s+/.test(lines[index])) {
      end = index
      break
    }
  }
  return lines.slice(start + 1, end).join("\n")
}

function parseClaimGraph(text) {
  const table = firstTable(text, CLAIM_COLUMNS, ["claim_id", "statement", "risk", "status"])
  if (!table) return { rows: [] }
  const rows = []
  for (const raw of table.rows) {
    const id = String(raw.claim_id ?? "")
      .replace(/`/g, "")
      .trim()
    if (!CLAIM_ID_RE.test(id)) continue
    const verifyFiles = splitList(raw.verify).filter((entry) => /^verify-.*\.md$/i.test(entry))
    rows.push({
      claim_id: id,
      statement: String(raw.statement ?? "").trim(),
      risk: normalizeRisk(raw.risk),
      status: String(raw.status ?? "")
        .trim()
        .toLowerCase(),
      kind: normalizeKind(raw.kind, verifyFiles),
      fact_ids: splitList(raw.fact_ids).filter((entry) => FACT_REF_RE.test(entry)),
      observations: splitList(raw.observations).filter((entry) => /^[OS]\d+$/.test(entry)),
      groups: splitList(raw.groups),
      domains: splitList(raw.domains),
      primary: String(raw.primary ?? "").trim(),
      counter: String(raw.counter ?? "").trim(),
      valid_at: String(raw.valid_at ?? "").trim(),
      exception: String(raw.exception ?? "").trim(),
      verify_files: verifyFiles,
      observed_at: String(raw.observed_at ?? "").trim(),
    })
  }
  return { rows }
}

function parseObservationManifest(text) {
  const table = firstTable(text, OBSERVATION_COLUMNS, ["claims"])
  if (!table) return []
  return table.rows.map((raw) => ({
    observation: String(raw.observation ?? "").trim(),
    claims: claimIdsIn(raw.claims),
    source: String(raw.source ?? "").trim(),
    group: String(raw.group ?? "").trim(),
    kind: String(raw.kind ?? "")
      .trim()
      .toLowerCase(),
    domain: String(raw.domain ?? "").trim(),
    quote: String(raw.quote ?? "").trim(),
    observed_at: String(raw.observed_at ?? "").trim(),
    valid_at: String(raw.valid_at ?? "").trim(),
    status: String(raw.status ?? "")
      .trim()
      .toLowerCase(),
    url: String(raw.url ?? "").trim(),
  }))
}

function ledgerRowsById(ledger) {
  const map = new Map()
  if (!ledger || !Array.isArray(ledger.rows)) return map
  for (const row of ledger.rows) {
    if (row && typeof row.fact_id === "string") map.set(row.fact_id, row)
  }
  return map
}

function quoteTextOf(row) {
  for (const candidate of [row.quote, row.raw, row.render]) {
    if (typeof candidate === "string" && candidate.trim() !== "") return candidate
  }
  return null
}

function renderValue(row, subparts) {
  const quote = quoteTextOf(row)
  for (const sub of subparts) {
    const assignment = /^([a-z_]+)\s*=\s*"?([^"]*)"?$/i.exec(sub)
    const name = assignment ? assignment[1].toLowerCase() : sub.toLowerCase()
    const argument = assignment ? assignment[2] : null
    if (name === "value") return row.value === null || row.value === undefined ? "" : String(row.value)
    if (name === "unit") return row.unit ?? ""
    if (name === "q") {
      const base = row.value === null || row.value === undefined ? quote ?? "" : String(row.value)
      return row.qualifier ? `${row.qualifier} ${base}` : base
    }
    if (name === "lead" && quote) {
      const count = Number.parseInt(argument, 10)
      return quote.split(/\s+/).slice(0, Number.isFinite(count) ? count : 8).join(" ")
    }
    if (name === "from" && quote && argument) {
      const at = quote.indexOf(argument)
      return at < 0 ? quote : quote.slice(at)
    }
    if (name === "to" && quote && argument) {
      const at = quote.indexOf(argument)
      return at < 0 ? quote : quote.slice(0, at + argument.length)
    }
  }
  if (row.value === null || row.value === undefined) return quote ?? ""
  return `${row.value}${row.unit ? ` ${row.unit}` : ""}`
}

function substitutePlaceholders(text, ledger) {
  const rows = ledgerRowsById(ledger)
  return String(text ?? "").replace(PLACEHOLDER_RE, (match, id, field, rest) => {
    const row = rows.get(id)
    if (!row) return match
    const subparts = `${field ?? ""}${rest ?? ""}`
      .split(":")
      .map((entry) => entry.trim())
      .filter(Boolean)
    return renderValue(row, subparts)
  })
}

function hasPlaceholders(text) {
  return /\{\{[^}]*\}\}/.test(String(text ?? ""))
}

function normalizeStatement(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
}

function stripCodeDecoration(text) {
  let out = String(text ?? "").trim()
  out = out.replace(
    /\s*[|—–-]\s*(?:CONFIRMED|REFUTED|PASS(?:ED)?|FAIL(?:ED)?|VERIFIED|REJECTED|OK|TRUE|FALSE)\b[\s\S]*$/i,
    "",
  )
  out = out.replace(/\s*[|—–-]\s*verify-[^\s|)]+\.md[\s\S]*$/i, "")
  out = out.replace(/\s*\(?verify-[^\s|)]+\.md\)?\s*$/i, "")
  return out.trim()
}

function parseVerifiedRows(section) {
  const rows = []
  for (const line of String(section ?? "").split(/\r?\n/)) {
    if (line.trim() === "") continue
    let id = null
    let statement = ""
    if (/^\s*\|/.test(line)) {
      const cells = splitTableRow(line)
      const at = cells.findIndex((cell) => CLAIM_ID_RE.test(cell.replace(/`/g, "").trim()))
      if (at < 0) continue
      id = cells[at].replace(/`/g, "").trim()
      statement = stripCodeDecoration(cells.slice(at + 1).find((cell) => cell.trim() !== "") ?? "")
    } else {
      const match = /^\s*(?:(?:[-*+]|\d+[.)])\s+)?`?(C\d+)\b(.*)$/.exec(line)
      if (!match) continue
      id = match[1]
      statement = stripCodeDecoration(match[2].replace(/^\s*[:|—–-]\s*/, ""))
    }
    const verifyFiles = [...String(line).matchAll(/verify-[A-Za-z0-9._-]+\.md/g)].map((entry) => entry[0])
    rows.push({ id, statement, raw: line, verify_files: [...new Set(verifyFiles)] })
  }
  return rows
}

function parseVerifyFile(text) {
  const claimMatch = /^\s*(?:claim|claim_id|claim id)\s*[:=]\s*`?(C\d+)`?/im.exec(text)
  const targetMatch = /^\s*(?:target|statement|target statement|claim statement)\s*[:=]\s*(.+)$/im.exec(text)
  const verdictMatch = /^\s*(?:verdict|result|status|outcome)\s*[:=]\s*`?([A-Za-z_]+)/im.exec(text)
  const bare = /(?<!not\s)\b(CONFIRMED|REFUTED|PASSED|PASS|FAILED|FAIL|VERIFIED|REJECTED)\b/i.exec(text)
  const verdict = (verdictMatch?.[1] ?? bare?.[1] ?? "").toLowerCase()
  return {
    claim_id: claimMatch?.[1] ?? null,
    target: targetMatch ? targetMatch[1].trim() : null,
    verdict,
    positive: VERDICT_POSITIVE.has(verdict),
    negative: VERDICT_NEGATIVE.has(verdict),
  }
}

function matchVerifyFile(sessionDir, claim, citedFiles) {
  const candidates = [...new Set(citedFiles.filter(Boolean))]
  if (candidates.length === 0) return { ok: false, detail: `${claim.claim_id} cites no verify-*.md` }
  const expected = normalizeStatement(claim.statement)
  for (const name of candidates) {
    const path = join(sessionDir, name)
    if (!existsSync(path)) return { ok: false, detail: `${name} is missing` }
    const parsed = parseVerifyFile(readFileSync(path, "utf8"))
    const idMatches = parsed.claim_id === null || parsed.claim_id === claim.claim_id
    const targetMatches = parsed.target === null || normalizeStatement(parsed.target) === expected
    if (!idMatches || !targetMatches) continue
    if (parsed.claim_id === null && parsed.target === null) continue
    if (parsed.positive) return { ok: true, path: name, verdict: parsed.verdict }
    if (parsed.negative) return { ok: false, detail: `${name} reports ${parsed.verdict}` }
    return { ok: false, detail: `${name} has no positive verdict` }
  }
  return { ok: false, detail: `no cited verify-*.md matches ${claim.claim_id}'s id or statement` }
}

function isNotebooklmText(value) {
  return /notebooklm|notebook lm|notebook-lm/i.test(String(value ?? ""))
}

function isNotebooklmObservation(row) {
  return (
    isNotebooklmText(row.kind) ||
    isNotebooklmText(row.source) ||
    isNotebooklmText(row.group) ||
    isNotebooklmText(row.domain) ||
    isNotebooklmText(row.observation)
  )
}

function normalizeDomain(value) {
  const text = String(value ?? "").trim().toLowerCase()
  if (!text) return null
  let host = text
  try {
    host = new URL(text).hostname
  } catch {
    host = text.split("/")[0]
  }
  host = host.replace(/^www\./, "")
  return host.includes(".") || host === "localhost" ? host : null
}

function observationsForClaim(claim, manifest) {
  const wantedObservations = new Set(claim.observations.filter((entry) => /^O\d+$/.test(entry)))
  const wantedSources = new Set(claim.observations.filter((entry) => /^S\d+$/.test(entry)))
  return manifest.filter((row) => {
    if (row.claims.includes(claim.claim_id)) return true
    if (row.observation && wantedObservations.has(row.observation)) return true
    if (row.source && wantedSources.has(row.source)) return true
    return false
  })
}

function isRecordedText(value) {
  const text = String(value ?? "").trim()
  if (text === "" || NOT_RECORDED.has(text.toLowerCase())) return false
  return !/^(none|no|not run|not done|n\/a|na|unknown|tbd)\b/i.test(text)
}

function observationEvidence(claim, manifest) {
  const groups = new Set()
  const observedDomains = new Set()
  let primary = false
  let timeBasis = false
  for (const row of observationsForClaim(claim, manifest)) {
    if (/refuted|retracted|not_found/.test(row.status)) continue
    if (isNotebooklmObservation(row)) continue
    const group = row.group || row.source || row.observation
    if (group) groups.add(group)
    const domain = normalizeDomain(row.domain) ?? normalizeDomain(row.url)
    if (domain) observedDomains.add(domain)
    if (/primary|first[- ]party|official|standard|filing|dataset/i.test(row.kind)) primary = true
    if (row.observed_at && row.valid_at) timeBasis = true
  }
  const domains = new Set()
  for (const domain of claim.domains) {
    const normalized = normalizeDomain(domain)
    if (normalized) domains.add(normalized)
  }
  if (isRecordedText(claim.primary)) primary = true
  return { groups, domains, observedDomains, primary, timeBasis }
}

function highRiskGate(claim, evidence) {
  if (evidence.groups.size < 2) {
    if (!isRecordedText(claim.exception))
      return `${claim.claim_id} has ${evidence.groups.size} independent observation group(s) and no recorded single-source exception`
    if (!evidence.primary) return `${claim.claim_id} relies on the single-source exception without a primary source`
  }
  if (!evidence.primary) return `${claim.claim_id} has no primary source`
  if (evidence.domains.size < 2) return `${claim.claim_id} has fewer than two recorded source domains`
  // When the manifest records domains, they must corroborate the graph's 4b check:
  // two observation groups on one domain are one domain, not two.
  if (evidence.observedDomains.size > 0 && evidence.observedDomains.size < 2)
    return `${claim.claim_id} has fewer than two independent source domains in observation-manifest.md`
  if (!isRecordedText(claim.counter)) return `${claim.claim_id} has no recorded disproof search`
  if (!isRecordedText(claim.valid_at) && !isRecordedText(claim.observed_at) && !evidence.timeBasis)
    return `${claim.claim_id} has no recorded time basis`
  return null
}

function sourceEntriesForClaim(claim, manifest, ledger) {
  const entries = []
  const seen = new Set()
  const add = (key, entry) => {
    if (seen.has(key)) return
    seen.add(key)
    entries.push(entry)
  }
  for (const row of observationsForClaim(claim, manifest)) {
    if (/refuted|retracted|not_found/.test(row.status)) continue
    if (isNotebooklmObservation(row)) continue
    const sourceId = /^S\d+$/.test(row.source) ? row.source : null
    const domain = normalizeDomain(row.domain) ?? normalizeDomain(row.url)
    const detail = { domain, kind: row.kind || null, observation: row.observation || null }
    if (sourceId) add(sourceId, { source_id: sourceId, ...detail })
    else if (domain) add(`domain:${domain}`, { source_id: null, domain, kind: detail.kind, observation: null })
    else if (row.observation)
      add(`obs:${row.observation}`, { source_id: null, domain: null, kind: null, observation: row.observation })
  }
  for (const ref of claim.observations) {
    if (/^S\d+$/.test(ref)) add(ref, { source_id: ref, domain: null, kind: null, observation: null })
  }
  const facts = ledgerRowsById(ledger)
  for (const factId of claim.fact_ids) {
    const row = facts.get(factId)
    if (row && typeof row.source_id === "string" && /^S\d+$/.test(row.source_id)) {
      add(row.source_id, { source_id: row.source_id, domain: null, kind: "fact", observation: null })
    }
  }
  return entries
}

let sourceViewModule
let recomputeModule

async function loadSourceView() {
  if (sourceViewModule === undefined) {
    try {
      sourceViewModule = await import(new URL("./source-view.mjs", import.meta.url).href)
    } catch {
      sourceViewModule = null
    }
  }
  return sourceViewModule
}

async function loadRecompute() {
  if (recomputeModule === undefined) {
    try {
      recomputeModule = await import(new URL("./fact-recompute.mjs", import.meta.url).href)
    } catch {
      recomputeModule = null
    }
  }
  return recomputeModule
}

// The pinned body plus its locator text. `source-view.mjs` is the installed
// sibling; the fallback keeps the check usable in a bare checkout.
async function snapshotState(sessionDir, sourceId) {
  const dir = join(sessionDir, "sources", sourceId)
  if (!existsSync(dir)) return { ok: false }
  const view = await loadSourceView()
  if (view) {
    try {
      const snap = view.readSnapshot(dir)
      if (snap.drift.length > 0) return { ok: false }
      // The pinned body is raw.bin whenever it exists; text.txt is the locator
      // text for declared snapshots and the pinned body for converted/legacy.
      const pinned = snap.raw ? join(dir, "raw.bin") : join(dir, "text.txt")
      return { ok: true, path: pinned, sha256: snap.sha256, text: snap.view.text }
    } catch {
      // no meta.json (a plain test snapshot): fall through to the file check
    }
  }
  const meta = readOptionalJson(join(dir, "meta.json"))
  const raw = join(dir, "raw.bin")
  const text = join(dir, "text.txt")
  const rawExists = existsSync(raw)
  const textExists = existsSync(text)
  if (!rawExists && !textExists) return { ok: false }
  const pinned = rawExists ? raw : text
  const hash = sha256File(pinned)
  if (meta && typeof meta.sha256 === "string" && meta.sha256 !== hash) return { ok: false }
  return {
    ok: true,
    path: pinned,
    sha256: hash,
    text: textExists ? readFileSync(text, "utf8") : readFileSync(pinned, "utf8"),
  }
}

async function factRowSnapshotOk(sessionDir, row) {
  if (typeof row.source_id !== "string" || !/^S\d+$/.test(row.source_id)) return { ok: true }
  const state = await snapshotState(sessionDir, row.source_id)
  if (!state.ok) return { ok: false, detail: `snapshot ${row.source_id} is missing or unreadable` }
  if (typeof row.snapshot_sha256 === "string" && state.sha256 !== row.snapshot_sha256)
    return { ok: false, detail: `snapshot ${row.source_id} changed` }
  const quote = typeof row.quote === "string" ? row.quote.trim() : ""
  if (quote !== "" && !state.text.includes(quote))
    return { ok: false, detail: `${row.fact_id}'s quote is not found in ${row.source_id}` }
  return { ok: true }
}

// `source refresh` reports `not_found` rows but upstream keeps them only in its
// JSON result; the run journals that result beside the session for this check.
function refreshNotFoundIds(sessionDir) {
  const ids = new Set()
  let names = []
  try {
    names = readdirSync(sessionDir).filter((name) => /^(?:source-)?refresh.*\.json$/i.test(name))
  } catch {
    return ids
  }
  for (const name of names) {
    const parsed = readOptionalJson(join(sessionDir, name))
    if (!parsed) continue
    const rows = Array.isArray(parsed.rows)
      ? parsed.rows
      : Array.isArray(parsed.data?.rows)
        ? parsed.data.rows
        : []
    for (const row of rows) {
      if (row && row.status === "not_found" && typeof row.fact_id === "string") ids.add(row.fact_id)
    }
  }
  return ids
}

async function verifyFactsAtGenerate(sessionDir, record) {
  const snapshots = Array.isArray(record.observation_snapshots) ? record.observation_snapshots : []
  for (const entry of snapshots) {
    if (!entry || typeof entry.path !== "string" || typeof entry.sha256 !== "string")
      return { ok: false, detail: "an observation snapshot entry is malformed" }
    const path = resolve(sessionDir, entry.path)
    if (!existsSync(path)) return { ok: false, detail: `observation snapshot ${entry.path} is missing` }
    if (sha256File(path) !== entry.sha256) return { ok: false, detail: `observation snapshot ${entry.path} changed` }
  }
  const ids = [
    ...new Set([
      ...(record.fact_ids ?? []),
      ...(record.citation_ids ?? []),
      ...(record.claim_fact_ids ?? []),
    ]),
  ].filter((id) => typeof id === "string" && FACT_REF_RE.test(id))
  if (ids.length === 0) return { ok: true }
  const ledgerPath = join(sessionDir, "fact-ledger.json")
  if (!existsSync(ledgerPath)) return { ok: false, detail: "fact-ledger.json is missing" }
  const ledger = readOptionalJson(ledgerPath)
  if (!ledger || !Array.isArray(ledger.rows)) return { ok: false, detail: "fact-ledger.json is not a ledger" }
  const byId = ledgerRowsById(ledger)
  const refresh = refreshNotFoundIds(sessionDir)
  const recompute = await loadRecompute()
  const checked = new Set()
  const queue = [...ids]
  while (queue.length > 0) {
    const id = queue.shift()
    if (checked.has(id)) continue
    checked.add(id)
    const row = byId.get(id)
    if (!row) return { ok: false, detail: `${id} is not in fact-ledger.json` }
    if (row.status !== "active") return { ok: false, detail: `${id} is ${row.status}` }
    if (refresh.has(id)) return { ok: false, detail: `source refresh recorded ${id} as not_found` }
    if (row.kind === "derived" || row.kind === "converted") {
      if (!recompute) return { ok: false, detail: "fact-recompute.mjs is unavailable beside the lane" }
      const result = recompute.verifyGraph(ledger, [id], true)
      if (!result || result.ok !== true)
        return { ok: false, detail: `${id} does not recompute: ${result?.detail ?? "unknown"}` }
      for (const operand of Array.isArray(row.operands) ? row.operands : []) queue.push(operand)
    }
    const snapshot = await factRowSnapshotOk(sessionDir, row)
    if (!snapshot.ok) return snapshot
  }
  return { ok: true }
}

function sectionsOf(text) {
  const sections = []
  let current = { heading: null, lines: [] }
  for (const line of unfencedLines(text)) {
    const heading = /^##\s+(.*)$/.exec(line)
    if (heading) {
      sections.push(current)
      current = { heading: normalizeHeaderName(heading[1]), lines: [] }
    } else current.lines.push(line)
  }
  sections.push(current)
  return sections
}

function collectBodyClaimIds(text) {
  const ids = new Set()
  for (const section of sectionsOf(text)) {
    if (section.heading === "gaps" || section.heading === "contradictions") continue
    for (const line of section.lines) {
      for (const match of line.matchAll(/\bC\d+\b/g)) ids.add(match[0])
    }
  }
  return [...ids]
}

function verifyFilesForId(text, id) {
  const pattern = new RegExp(`\\b${id}\\b`)
  const files = []
  for (const line of String(text).split(/\r?\n/)) {
    if (!pattern.test(line)) continue
    for (const match of line.matchAll(/verify-[A-Za-z0-9._-]+\.md/g)) files.push(match[0])
  }
  return [...new Set(files)]
}

function buildExcerpt(approved) {
  const lines = ["# Verified claims", ""]
  for (const row of approved) {
    lines.push(`- ${row.id}: ${row.statement}`)
    const parts = row.sources.map((source) => {
      if (source.verify) return `${source.verify} (${source.verdict})`
      if (source.source_id) {
        const bits = [source.source_id]
        if (source.domain) bits.push(source.domain)
        if (source.kind) bits.push(source.kind)
        return bits.join(", ")
      }
      if (source.domain) return source.domain
      return source.observation ?? "observation"
    })
    if (parts.length > 0) lines.push(`  Sources: ${parts.join("; ")}`)
    lines.push("")
  }
  return `${lines.join("\n").trimEnd()}\n`
}

function readBriefOptIn(sessionDir) {
  const path = join(sessionDir, "brief.md")
  if (!existsSync(path)) return []
  const match = /^\s*notebooklm-artifacts\s*:\s*(.+)$/im.exec(readFileSync(path, "utf8"))
  if (!match) return []
  return match[1]
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
}

async function cmdMarkVerified(flags) {
  const sessionDir = requireSessionDir(flags)
  const synthesisPath = join(sessionDir, "SYNTHESIS.md")
  if (!existsSync(synthesisPath)) {
    return emitFailure(flags, "mark-verified", "synthesis_missing", "SYNTHESIS.md is missing", 4)
  }
  const text = readFileSync(synthesisPath, "utf8")
  const synthesisSha = sha256Text(text)
  if (flags["synthesis-sha256"] === undefined) {
    return emitFailure(flags, "mark-verified", "no_locked_synthesis", "--synthesis-sha256 is required", 1)
  }
  if (flags["synthesis-sha256"] !== synthesisSha) {
    return emitFailure(flags, "mark-verified", "no_locked_synthesis", "the requested synthesis hash does not match", 1)
  }
  if (/^\s*STATUS\s*:\s*draft\b/im.test(text)) {
    return emitFailure(flags, "mark-verified", "no_locked_synthesis", "SYNTHESIS.md is still a draft", 1)
  }
  const section = verifiedClaimsSection(text)
  if (section === null) {
    return emitFailure(flags, "mark-verified", "no_locked_synthesis", "SYNTHESIS.md has no verified-claims section", 1)
  }
  const rows = parseVerifiedRows(section)
  if (rows.length === 0) {
    return emitFailure(flags, "mark-verified", "unverified_claim", "the verified-claims section lists no C<n> row", 1)
  }
  const graphPath = join(sessionDir, "claim-graph.md")
  const claimsPath = join(sessionDir, "claims.json")
  if (!existsSync(graphPath) || !existsSync(claimsPath)) {
    return emitFailure(flags, "mark-verified", "unverified_claim", "claim-graph.md or claims.json is missing", 1)
  }
  const graphText = readFileSync(graphPath, "utf8")
  const graphSha = sha256File(graphPath)
  const claims = readOptionalJson(claimsPath)
  if (!claims || !isPlainObject(claims) || !Array.isArray(claims.claims)) {
    return emitFailure(flags, "mark-verified", "unverified_claim", "claims.json is not a claim index", 1)
  }
  if (typeof claims.graph_sha256 !== "string" || claims.graph_sha256 !== graphSha) {
    return emitFailure(
      flags,
      "mark-verified",
      "unverified_claim",
      "claims.json was indexed from a different claim graph",
      1,
    )
  }
  const refuse = (detail) => emitFailure(flags, "mark-verified", "unverified_claim", detail, 1)
  const indexById = new Map(
    claims.claims.filter((row) => isPlainObject(row) && typeof row.claim_id === "string").map((row) => [row.claim_id, row]),
  )
  const graph = parseClaimGraph(graphText)
  const graphById = new Map(graph.rows.map((row) => [row.claim_id, row]))
  const manifestPath = join(sessionDir, "observation-manifest.md")
  const manifest = existsSync(manifestPath) ? parseObservationManifest(readFileSync(manifestPath, "utf8")) : []
  const manifestSha = existsSync(manifestPath) ? sha256File(manifestPath) : null
  const ledger = readOptionalJson(join(sessionDir, "fact-ledger.json"))

  // The index's in_verified flag is the digest reading (claims-index.mjs scans the
  // section on both sides of the claim table); every listed claim must be cleared.
  for (const indexRow of claims.claims) {
    if (!isPlainObject(indexRow) || indexRow.in_verified !== true) continue
    const status = String(indexRow.status ?? "").toLowerCase()
    if (status !== "supported")
      return refuse(`${indexRow.claim_id} is ${status} in claims.json but listed in the graph digest`)
  }

  const seen = new Set()
  const approvedRows = rows.filter((row) => {
    if (seen.has(row.id)) return false
    seen.add(row.id)
    return true
  })
  const approved = []
  const snapshots = []
  const snapshotPaths = new Set()
  const factIds = new Set()
  const citationIds = new Set()
  const claimFactIds = new Set()
  const addSnapshot = (path, hash) => {
    const rel = toPosix(relative(sessionDir, path))
    if (snapshotPaths.has(rel)) return
    snapshotPaths.add(rel)
    snapshots.push({ path: rel, sha256: hash })
  }
  const collectRefs = (value) => {
    for (const match of String(value ?? "").matchAll(PLACEHOLDER_RE)) {
      if (match[1].startsWith("F")) factIds.add(match[1])
      else citationIds.add(match[1])
    }
    for (const match of String(value ?? "").matchAll(/\b([FQ]\d+)\b/g)) {
      if (match[1].startsWith("F")) factIds.add(match[1])
      else citationIds.add(match[1])
    }
  }

  for (const row of approvedRows) {
    const indexRow = indexById.get(row.id)
    if (!indexRow) return refuse(`${row.id} is asserted in SYNTHESIS.md but missing from claims.json`)
    const indexStatus = String(indexRow.status ?? "").toLowerCase()
    if (indexStatus !== "supported") return refuse(`${row.id} is ${indexStatus} in claims.json`)
    const graphRow = graphById.get(row.id)
    if (!graphRow) return refuse(`${row.id} has no claim-graph row`)
    if (graphRow.status !== "supported") return refuse(`${row.id} is ${graphRow.status} in claim-graph.md`)
    // The digest is the Phase 4b allowlist for non-code claims; a code claim is
    // settled by its verify-*.md and need not be mirrored into the digest.
    if (graphRow.kind !== "code" && indexRow.in_verified !== true)
      return refuse(`${row.id} is not in the graph's verified-claims digest`)
    const excerptStatement = normalizeStatement(substitutePlaceholders(indexRow.statement, ledger))
    const graphStatement = normalizeStatement(substitutePlaceholders(graphRow.statement, ledger))
    const documentStatement = normalizeStatement(substitutePlaceholders(row.statement, ledger))
    if (hasPlaceholders(excerptStatement) || hasPlaceholders(graphStatement) || hasPlaceholders(documentStatement))
      return refuse(`${row.id} still carries an unresolved {{...}} reference`)
    if (documentStatement !== graphStatement)
      return refuse(`${row.id} states a different conclusion than claim-graph.md`)
    collectRefs(graphRow.statement)
    collectRefs(indexRow.statement)
    collectRefs(row.statement)
    for (const factId of graphRow.fact_ids) claimFactIds.add(factId)
    const sources = []
    if (graphRow.kind === "code") {
      const cited = [...graphRow.verify_files, ...row.verify_files, ...verifyFilesForId(text, row.id)]
      const match = matchVerifyFile(sessionDir, { ...graphRow, statement: graphStatement }, cited)
      if (!match.ok) return refuse(match.detail)
      sources.push({ verify: match.path, verdict: match.verdict })
      addSnapshot(join(sessionDir, match.path), sha256File(join(sessionDir, match.path)))
    } else {
      const evidence = observationEvidence(graphRow, manifest)
      if (graphRow.risk === "high") {
        const defect = highRiskGate(graphRow, evidence)
        if (defect) return refuse(defect)
      }
      const linked = sourceEntriesForClaim(graphRow, manifest, ledger)
      const nonNotebook = linked.filter(
        (source) => !isNotebooklmText(source.domain) && !isNotebooklmText(source.kind),
      )
      if (nonNotebook.length === 0) return refuse(`${row.id} has no non-notebooklm confirmation source`)
      sources.push(...linked)
      for (const source of linked) {
        if (!source.source_id) continue
        const state = await snapshotState(sessionDir, source.source_id)
        if (!state.ok) return refuse(`${row.id} source ${source.source_id} is missing or unreadable`)
        addSnapshot(state.path, state.sha256)
      }
    }
    approved.push({ id: row.id, statement: excerptStatement, sources })
  }

  for (const id of collectBodyClaimIds(text)) {
    const indexRow = indexById.get(id)
    if (!indexRow) return refuse(`${id} is asserted in SYNTHESIS.md but missing from claims.json`)
    const indexStatus = String(indexRow.status ?? "").toLowerCase()
    if (indexStatus !== "supported") return refuse(`${id} is ${indexStatus} in claims.json`)
    const graphRow = graphById.get(id)
    if (!graphRow) return refuse(`${id} has no claim-graph row`)
    if (graphRow.status !== "supported") return refuse(`${id} is ${graphRow.status} in claim-graph.md`)
    if (graphRow.kind === "non-code" && graphRow.risk === "high" && indexRow.in_verified !== true)
      return refuse(`${id} is high-risk and not in the graph's verified-claims digest`)
    if (graphRow.kind === "code") {
      const statement = normalizeStatement(substitutePlaceholders(graphRow.statement, ledger))
      const cited = [...graphRow.verify_files, ...verifyFilesForId(text, id)]
      const match = matchVerifyFile(sessionDir, { ...graphRow, statement }, cited)
      if (!match.ok) return refuse(match.detail)
      addSnapshot(join(sessionDir, match.path), sha256File(join(sessionDir, match.path)))
    }
  }

  const excerpt = buildExcerpt(approved)
  const record = {
    schema: 1,
    synthesis_path: "SYNTHESIS.md",
    synthesis_sha256: synthesisSha,
    claim_graph_sha256: graphSha,
    verified_claims_sha256: sha256Text(section),
    observation_manifest_sha256: manifestSha,
    claims_index_sha256: sha256File(claimsPath),
    claim_ids: approved.map((row) => row.id),
    fact_ids: [...factIds],
    citation_ids: [...citationIds],
    claim_fact_ids: [...claimFactIds],
    observation_snapshots: snapshots,
    verified_at: nowIso(),
    upload_copy_path: "SYNTHESIS.verified.md",
    upload_copy_sha256: sha256Text(excerpt),
  }
  writeTextAtomic(join(sessionDir, "SYNTHESIS.verified.md"), excerpt)
  writeJsonAtomic(join(sessionDir, VERIFY_NAME), record)
  printJson({ ok: true, command: "mark-verified", ...record }, flags.json)
  return 0
}

function emptyArtifactRecord() {
  return { schema: 1, synthesis_sha256: null, upload_copy_sha256: null, synthesis_source_id: null, artifacts: [] }
}

// The second ledger in contract section 10 obeys the same rule: a wrong-shaped
// required field stops the writing action and the file is never reset.
function validateArtifactRecord(parsed, path) {
  if (parsed.schema !== 1) {
    throw fail("RecordMalformed", `${toPosix(path)} schema is not 1`)
  }
  if (!Array.isArray(parsed.artifacts)) {
    throw fail("RecordMalformed", `${toPosix(path)} artifacts is not an array`)
  }
  for (const key of ["synthesis_sha256", "upload_copy_sha256", "synthesis_source_id"]) {
    if (!Object.prototype.hasOwnProperty.call(parsed, key)) {
      throw fail("RecordMalformed", `${toPosix(path)} is missing required field "${key}"`)
    }
    if (parsed[key] !== null && typeof parsed[key] !== "string") {
      throw fail("RecordMalformed", `${toPosix(path)} has a wrong-typed required field "${key}"`)
    }
  }
}

function readArtifactRecord(sessionDir) {
  const path = join(sessionDir, ARTIFACTS_NAME)
  if (!existsSync(path)) return emptyArtifactRecord()
  let parsed
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"))
  } catch (error) {
    throw fail("RecordMalformed", `cannot parse ${toPosix(path)}: ${error.message}`)
  }
  if (!isPlainObject(parsed)) {
    throw fail("RecordMalformed", `${toPosix(path)} is not a JSON object`)
  }
  validateArtifactRecord(parsed, path)
  return parsed
}

function findArtifact(stdout, artifactId, statusName) {
  let parsed
  try {
    parsed = JSON.parse(stdout)
  } catch {
    return { found: false, completed: false }
  }
  const matches = []
  walkJson(parsed, (node) => {
    if (node.id === artifactId) matches.push(node)
  })
  if (matches.length === 0) return { found: false, completed: false }
  const completedStatuses = new Set(["completed", "complete", "done", "succeeded", "ready", "finished"])
  for (const match of matches) {
    const status = typeof match.status === "string" ? match.status.toLowerCase() : null
    if (status !== null && !completedStatuses.has(status)) continue
    const typeName = typeof match.type === "string" ? match.type : typeof match.name === "string" ? match.name : null
    if (typeName !== null && statusName !== null && typeName !== statusName) continue
    return { found: true, completed: true }
  }
  return { found: true, completed: false }
}

function sanitizeSlug(value) {
  return String(value).replace(/[^A-Za-z0-9._-]+/g, "_")
}

function downloadExtension(type, format) {
  if (!format) return ARTIFACT_TYPES[type].ext
  if (format === "markdown") return "md"
  return format
}

async function cmdStudio(flags, positionals) {
  if (positionals[0] !== "generate") throw usage("studio needs `generate`")
  const sessionDir = requireSessionDir(flags)
  const env = process.env
  const type = flags.type
  if (!type || !ARTIFACT_TYPES[type]) throw usage(`--type must be one of ${Object.keys(ARTIFACT_TYPES).join(", ")}`)
  const typeSpec = ARTIFACT_TYPES[type]
  if (flags.format !== undefined && !(typeSpec.formats ?? []).includes(flags.format)) {
    throw usage(`--format is not accepted by ${type}`)
  }
  const ledger = readLedger(sessionDir)
  const resolved = resolveNotebookId({ flag: flags.notebook, env, sessionDir })
  if (!resolved) {
    appendEvent(ledger, "studio", "skipped", "no_notebook_id", null)
    writeLedger(sessionDir, ledger)
    return emitFailure(
      flags,
      "studio",
      "no_notebook_id",
      "no notebook id (--notebook, NOTEBOOKLM_NOTEBOOK_ID, session file)",
      4,
    )
  }
  const refuse = (code, detail) => {
    appendEvent(ledger, "studio", "skipped", code, type)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "studio", code, detail, 1)
  }
  // (1) opt-in
  if (!readBriefOptIn(sessionDir).includes(type))
    return refuse("artifact_not_requested", `${type} is not in the brief's notebooklm-artifacts line`)
  // (2) locked synthesis
  const synthesisPath = join(sessionDir, "SYNTHESIS.md")
  if (!existsSync(synthesisPath)) return refuse("no_locked_synthesis", "SYNTHESIS.md is missing")
  const synthesisText = readFileSync(synthesisPath, "utf8")
  const synthesisSha = sha256Text(synthesisText)
  if (flags["synthesis-sha256"] === undefined || flags["synthesis-sha256"] !== synthesisSha)
    return refuse("no_locked_synthesis", "the requested synthesis hash does not match the live SYNTHESIS.md")
  if (/^\s*STATUS\s*:\s*draft\b/im.test(synthesisText))
    return refuse("no_locked_synthesis", "SYNTHESIS.md is still a draft")
  const liveSection = verifiedClaimsSection(synthesisText)
  if (liveSection === null) return refuse("no_locked_synthesis", "SYNTHESIS.md has no verified-claims section")
  // (3) verify record still matches the live files
  const verifyRecord = readOptionalJson(join(sessionDir, VERIFY_NAME))
  if (!verifyRecord) return refuse("synthesis_unverified", "no synthesis verify record")
  if (verifyRecord.synthesis_sha256 !== synthesisSha)
    return refuse("synthesis_unverified", "SYNTHESIS.md changed after it was verified")
  const graphPath = join(sessionDir, "claim-graph.md")
  const liveGraph = existsSync(graphPath) ? sha256File(graphPath) : null
  if (verifyRecord.claim_graph_sha256 !== liveGraph)
    return refuse("synthesis_unverified", "claim-graph.md changed after it was verified")
  if (verifyRecord.verified_claims_sha256 !== sha256Text(liveSection))
    return refuse("synthesis_unverified", "the verified-claims section changed after it was verified")
  const manifestPath = join(sessionDir, "observation-manifest.md")
  const liveManifest = existsSync(manifestPath) ? sha256File(manifestPath) : null
  if (verifyRecord.observation_manifest_sha256 !== liveManifest)
    return refuse("unverified_claim", "observation-manifest.md changed after it was verified")
  // (4) bound upload source
  if (flags["synthesis-source-id"] === undefined)
    return refuse("synthesis_source_unbound", "--synthesis-source-id is required")
  const sourceRow = ledger.sources.find(
    (source) =>
      source.upload_state === "uploaded" &&
      typeof source.remote_source_id === "string" &&
      source.source_id === flags["synthesis-source-id"] &&
      source.sha256 === verifyRecord.upload_copy_sha256 &&
      source.notebook_id === resolved.id,
  )
  if (!sourceRow)
    return refuse("synthesis_source_unbound", "no uploaded ledger source matches the verify record, notebook, and id")
  // (5) the ledger facts and snapshots still hold
  const factCheck = await verifyFactsAtGenerate(sessionDir, verifyRecord)
  if (!factCheck.ok) return refuse("unverified_claim", factCheck.detail)
  const refusal = remoteRefusal(ledger)
  if (refusal) {
    appendEvent(ledger, "studio", "skipped", refusal, null)
    writeLedger(sessionDir, ledger)
    return emitFailure(
      flags,
      "studio",
      refusal,
      refusal === "invalid_notebook" ? "the probe rejected the notebook id" : "the probe is not authenticated",
      4,
    )
  }
  if (!ledger.notebook?.id) {
    appendEvent(ledger, "studio", "skipped", "notebook_unvalidated", null)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "studio", "notebook_unvalidated", "the probe never confirmed a notebook id", 4)
  }
  if (ledger.notebook.id !== resolved.id) {
    appendEvent(ledger, "studio", "skipped", "notebook_mismatch", null)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "studio", "notebook_mismatch", "the resolved notebook differs from the probe's", 4)
  }
  const target = resolveNlm({ flag: flags.nlm, env })
  if (target.missing || target.kind === "cmd") {
    const code = target.missing ?? "nlm_not_executable"
    appendEvent(ledger, "studio", "skipped", code, null)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "studio", code, "no executable nlm", 4)
  }
  const profile = profileSourceOf({ flag: flags["profile-dir"], env })
  const prefix = parsePrefix(flags["nlm-args-prefix"])
  const runner = makeRunner({ target, prefix, profileDir: profile.dir })
  const timeoutMs = intFlag(flags, "timeout-ms", UPLOAD_TIMEOUT_MS)
  const pollMax = intFlag(flags, "poll-max", 20)
  const pollInterval = intFlag(flags, "poll-interval-ms", 2000)
  if (type === "data-table" && flags.description === undefined) throw usage("--description is required for data-table")
  // Only after every pre-check: one status snapshot, then the create.
  if (type !== "mindmap") {
    const baseline = await runner(["studio", "status", resolved.id, "--json"], { timeoutMs, cwd: sessionDir })
    noteSideEffects(ledger, baseline)
    if (ledger.probe?.remote_disabled === true) {
      writeLedger(sessionDir, ledger)
      return emitFailure(flags, "studio", "auth_probe_side_effects", "the child changed the owner profile", 4)
    }
    if (baseline.timedOut || baseline.exit === 124)
      appendEvent(ledger, "studio", "degraded", "timeout", "status")
  }
  const createArgs = [type, "create", resolved.id]
  if (type === "data-table") createArgs.push(flags.description)
  createArgs.push("--source-ids", sourceRow.remote_source_id, "--confirm")
  const created = await runner(createArgs, { timeoutMs, cwd: sessionDir })
  noteSideEffects(ledger, created)
  if (ledger.probe?.remote_disabled === true) {
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "studio", "auth_probe_side_effects", "the child changed the owner profile", 4)
  }
  if (created.timedOut || created.exit !== 0) {
    const code = created.timedOut || created.exit === 124 ? "timeout" : "create_failed"
    appendEvent(ledger, "studio", "degraded", code, type)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "studio", code, "the create command failed", 5)
  }
  const artifactId = parseArtifactId(created.stdout.toString("utf8"), type)
  if (!artifactId) {
    appendEvent(ledger, "studio", "degraded", "artifact_unidentified", type)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "studio", "artifact_unidentified", "the create command printed no artifact id", 5)
  }
  appendEvent(ledger, "studio", "created", "created", artifactId)
  writeLedger(sessionDir, ledger)
  if (type !== "mindmap") {
    let confirmed = false
    for (let attempt = 0; attempt < pollMax; attempt += 1) {
      const status = await runner(["studio", "status", resolved.id, "--json"], { timeoutMs, cwd: sessionDir })
      noteSideEffects(ledger, status)
      if (ledger.probe?.remote_disabled === true) {
        writeLedger(sessionDir, ledger)
        return emitFailure(flags, "studio", "auth_probe_side_effects", "the child changed the owner profile", 4)
      }
      if (status.exit === 0 && !status.timedOut) {
        const result = findArtifact(status.stdout.toString("utf8"), artifactId, typeSpec.status)
        if (result.found && result.completed) {
          confirmed = true
          break
        }
      }
      if (attempt < pollMax - 1) await sleep(pollInterval)
    }
    if (!confirmed) {
      appendEvent(ledger, "studio", "degraded", "artifact_unidentified", artifactId)
      writeLedger(sessionDir, ledger)
      return emitFailure(
        flags,
        "studio",
        "artifact_unidentified",
        "the created artifact never appeared completed in studio status",
        5,
      )
    }
  }
  const extension = downloadExtension(type, flags.format)
  const relativePath = toPosix(join("deliverables", "notebooklm", `${type}-${sanitizeSlug(artifactId)}.${extension}`))
  const outputPath = join(sessionDir, relativePath)
  mkdirSync(dirname(outputPath), { recursive: true })
  const downloadArgs = ["download", typeSpec.download, resolved.id, "--id", artifactId, "--output", outputPath]
  if (flags.format !== undefined) downloadArgs.push("--format", flags.format)
  const downloaded = await runner(downloadArgs, { timeoutMs, cwd: sessionDir })
  noteSideEffects(ledger, downloaded)
  if (downloaded.timedOut || downloaded.exit !== 0) {
    const code = downloaded.timedOut || downloaded.exit === 124 ? "timeout" : "download_failed"
    appendEvent(ledger, "studio", "degraded", code, artifactId)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "studio", code, "the download command failed", 5)
  }
  let fileStat = null
  try {
    fileStat = statSync(outputPath)
  } catch {
    fileStat = null
  }
  if (!fileStat || !fileStat.isFile() || fileStat.size === 0) {
    appendEvent(ledger, "studio", "degraded", "download_failed", artifactId)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "studio", "download_failed", "the downloaded file is missing or empty", 5)
  }
  const record = readArtifactRecord(sessionDir)
  record.synthesis_sha256 = verifyRecord.synthesis_sha256
  record.upload_copy_sha256 = verifyRecord.upload_copy_sha256
  record.synthesis_source_id = sourceRow.remote_source_id
  const entry = {
    type,
    artifact_id: artifactId,
    notebook_id: resolved.id,
    path: relativePath,
    format: flags.format ?? null,
    bytes: fileStat.size,
    sha256: sha256File(outputPath),
    synthesis_sha256: verifyRecord.synthesis_sha256,
    upload_copy_sha256: verifyRecord.upload_copy_sha256,
    synthesis_source_id: sourceRow.remote_source_id,
    evidence_role: "presentation_only",
    generated_at: nowIso(),
    status: "completed",
  }
  record.artifacts.push(entry)
  writeJsonAtomic(join(sessionDir, ARTIFACTS_NAME), record)
  ledger.artifacts.push({ type, artifact_id: artifactId, path: relativePath, evidence_role: "presentation_only" })
  appendEvent(ledger, "studio", "ok", "completed", artifactId)
  writeLedger(sessionDir, ledger)
  printJson({ ok: true, command: "studio", ...entry }, flags.json)
  return 0
}

function cmdArtifacts(flags, positionals) {
  if (positionals[0] !== "list") throw usage("artifacts needs `list`")
  const sessionDir = requireSessionDir(flags)
  const record = readArtifactRecord(sessionDir)
  printJson({ ok: true, command: "artifacts", ...record }, flags.json)
  return 0
}

// ---------------------------------------------------------------------------
// research (contract section 5b)
// ---------------------------------------------------------------------------

function nextResearchId(ledger) {
  let max = 0
  for (const row of ledger.research) {
    const match = /^R(\d+)$/.exec(String(row?.id ?? ""))
    if (match) max = Math.max(max, Number.parseInt(match[1], 10))
  }
  return `R${max + 1}`
}

function newResearchRow({ id, query, mode, source, notebookId }) {
  return {
    id,
    query,
    mode,
    source,
    notebook_id: notebookId,
    task_id: null,
    state: "starting",
    started_at: nowIso(),
    sources_found: 0,
    status_checks: 0,
    last_status: null,
    imported_count: 0,
    import_confirmed: false,
    import_confirm_method: null,
    imported_titles: [],
    import_receipt: null,
    import_receipt_sha256: null,
    source_count_before: null,
    source_count_after: null,
    start_exit: null,
    import_exit: null,
    stderr_tail: null,
    profile_side_effects: false,
    receipts: [],
  }
}

function writeResearchReceipt(sessionDir, id, name, payload, result) {
  const path = join(sessionDir, "research", id, `${name}.json`)
  const record = {
    ...payload,
    argv: result?.argv ?? null,
    exit_status: result?.exit ?? null,
    timed_out: result?.timedOut === true,
    spawn_error: result?.spawnError ?? null,
    stdout_sha256: sha256Bytes(result?.stdout ?? Buffer.alloc(0)),
    stderr_sha256: sha256Bytes(result?.stderr ?? Buffer.alloc(0)),
    stderr_tail: result?.safeStderr ?? redactTail(result?.stderr ?? "", 200),
    recorded_at: nowIso(),
  }
  writeJsonAtomic(path, record)
  return { path: toPosix(relative(sessionDir, path)), sha256: sha256File(path), ...record }
}

function firstNotebookId(stdout) {
  let parsed
  try {
    parsed = JSON.parse(String(stdout ?? ""))
  } catch {
    return null
  }
  let found = null
  walkJson(parsed, (node) => {
    if (found) return
    for (const key of ["notebook_id", "notebookId", "id"]) {
      if (typeof node[key] === "string" && node[key].trim()) found = node[key].trim()
    }
  })
  return found
}

// 0.16.9's deep CLI discards the second launch field. Its import service also
// re-polls and may silently substitute another task. Use the selected tool's
// public client for both operations; never retry a write via the CLI.
const DEEP_CLIENT = String.raw`
import json, sys
from importlib.metadata import version
from pathlib import Path
if version("notebooklm-mcp-cli") != "0.16.9":
    sys.exit(1)
from notebooklm_tools.cli import utils
if not Path(utils.__file__).resolve().is_relative_to(Path(sys.prefix).resolve()):
    sys.exit(1)
op, payload = sys.argv[1:]
request = json.loads(payload)
nb, query, task = request["notebook"], request["query"], request["task"]
with utils.get_client("default") as client:
    if op == "start":
        if not request["force"]:
            prior = client.poll_research(nb)
            if not prior or not (prior.get("status") == "no_research" or
                    (prior.get("status") == "completed" and prior.get("source_count") == 0)):
                sys.exit(1)
        launch = client.start_research(notebook_id=nb, query=query, mode="deep", source="web")
        if not launch or (launch.get("notebook_id"), launch.get("query"), launch.get("mode"), launch.get("source")) != (nb, query, "deep", "web"):
            sys.exit(1)
        output = dict(taskId=launch["report_id"], reportId=launch["task_id"])
    else:
        result = client.poll_research(notebook_id=nb, target_task_id=task)
        if not result or (result.get("task_id"), result.get("query"), result.get("mode"), result.get("source_type")) != (task, query, "deep", "web"):
            sys.exit(1)
        sources = result["sources"]
        if not isinstance(sources, list) or result.get("source_count") != len(sources):
            sys.exit(1)
        output = dict(taskId=task, status=result["status"], sourcesFound=len(sources))
        if op == "import":
            if result["status"] != "completed" or not sources:
                sys.exit(1)
            if request["citedOnly"]:
                from notebooklm_tools.services.research import annotate_cited_sources
                cited = [s for s in annotate_cited_sources(sources, result["report"]) if s["cited"]]
                if any(s.get("url") and s.get("result_type") != 5 for s in cited):
                    sources = cited
            elif request.get("indices"):
                sources = [sources[i] for i in map(int, request["indices"].split(",")) if 0 <= i < len(sources)]
            if not any(s.get("url") and s.get("result_type") != 5 for s in sources):
                sys.exit(1)
            imported = client.import_research_sources(notebook_id=nb, task_id=task, sources=sources, timeout=request["timeout"])
            if not imported or not all(s.get("id") for s in imported):
                sys.exit(1)
            output.update(count=len(imported), importedTitles=[s["title"] for s in imported])
print(json.dumps(output))
`

function pairedInterpreter({ target, profile, probe, version, prefix }) {
  if (prefix.length || !version.source || version.version !== "0.16.9" || probe?.version !== version.version ||
      probe.version_source !== version.source || probe.nlm_path !== target.path || probe.auth_attempt?.profile_dir !== toPosix(profile.dir) ||
      probe.auth_attempt.profile_copy !== "copied" || !probe.profile_sha256_after ||
      probe.profile_sha256_after !== hashDirOrNull(profile.dir)) return null
  // uv can copy the launcher into .local/bin instead of linking it. A version
  // found via APPDATA alone is not authority to run an unrelated interpreter.
  const root = realpathSync(resolve(version.source, "../../.."))
  const launcher = join(root, "Scripts", "nlm.exe")
  const python = join(root, "Scripts", "python.exe")
  if (![launcher, python, join(root, "pyvenv.cfg")].every((path) =>
    lstatSync(path, { throwIfNoEntry: false })?.isFile() && realpathSync(path) === path) ||
      sha256File(launcher) !== sha256File(target.path)) return null
  if (realpathSync(target.path) !== launcher &&
      !readFileSync(launcher).includes(Buffer.from(`#!${python}\n`))) return null
  return python
}

function deepClientRunner(context) {
  const python = pairedInterpreter(context)
  return python && makeRunner({ target: { kind: "exe", path: python },
    prefix: ["-I", "-B", "-X", "utf8", "-c", DEEP_CLIENT], profileDir: context.profile.dir })
}

const researchUuid = (id) => typeof id === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)

function readPinnedJson(path, digest) {
  if (typeof path !== "string" || !/^[a-z]:[\\/]/i.test(path) ||
      typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest)) return null
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat?.isFile() || stat.nlink !== 1 || stat.size > MAX_CHILD_BYTES) return null
  const bytes = readFileSync(path)
  if (sha256Bytes(bytes) !== digest) return null
  const text = bytes.toString("utf8").trim()
  try {
    const parsed = JSON.parse(text)
    // Both receipt writers emit ordinary JSON. Reject duplicate object keys.
    return isPlainObject(parsed) && (JSON.stringify(parsed, null, 2) === text || JSON.stringify(parsed) === text) ? parsed : null
  } catch (error) {
    if (error instanceof SyntaxError) return null
    throw error
  }
}

function matchesFields(record, required) {
  return isPlainObject(record) && Object.entries(required).every(([key, value]) => isDeepStrictEqual(record[key], value))
}

function verifiedRecovery(proof, expected) {
  const input = readPinnedJson(proof.start_path, proof.start_sha256)
  const pair = readPinnedJson(proof.pair_path, proof.pair_sha256)
  const { notebook_id, task_id, query } = expected
  const report = input?.task_id
  if (!researchUuid(notebook_id) || !researchUuid(task_id) || !validSourceId(report) ||
      new Set([notebook_id, task_id, report]).size !== 3 || typeof query !== "string" || !query.trim() ||
      contentDenials(query, { allowPii: false })) return null
  if (!matchesFields(input, {
    ok: false, verdict: "BLOCKED", accepted: true, phase: "research", failed_at: "research", nlm_version: "0.16.9",
    exit: { probe: 0, research: 5 }, notebook_id, create_attempts: 1, source_add_attempts: 0,
    import_confirmed: false, imported_count: 0, query: null, prepare_report: null, check_report: null,
    archive: null, archive_retry: null, recheck_after_archive: null,
    probe: { state: "authenticated", auth: "authenticated", profile_side_effects: false, remote_disabled: false, skip_reason: null },
  }) || !matchesFields(input.research, {
    notebook_id, task_id: report, mode: "deep", source: "web", state: "status_failed", start_exit: 0,
    status_checks: 1, last_status: null, sources_found: 0, profile_side_effects: false,
    import_exit: null, imported_count: 0, import_confirmed: false, import_confirm_method: null,
    import_receipt_sha256: null, source_count_before: null, source_count_after: null,
  }) || typeof input.research.id !== "string" || !/^R[1-9]\d*$/.test(input.research.id) ||
      input.research.query !== undefined || input.research.report_id !== undefined || input.research.import_receipt != null) return null
  if (!matchesFields(pair, {
    verdict: "STRUCTURAL_PAIR_CONFIRMED", input_receipt: basename(proof.start_path), input_receipt_sha256: proof.start_sha256,
    notebook_id, task_id, report_id: report, query, mode: "deep", source: "web",
    task_path: "task_data[0]", notebook_path: "task_data[1][0]", field_path: "task_data[1][5][0]",
    paths: [[1, 5, 0]], index: 0, match_occurrences: 1, matching_count: 1, report_record_count: 1,
    row_count: 1, task_count: 1, parsed_count: 1, notebook_match: true, query_match: true,
    web_explicit: true, deep: true, completed: true, returned_status: true, returned_launch: false,
    row_shape: ["str", "list", "list", "list", "str"], info_shape: ["str", "list", "int", "list", "int", "list"],
    query_shape: ["str", "int"], nested_shapes: { "[1, 5]": ["str", "str", "int", "NoneType", "str"] },
  })) return null
  const times = [input.started_at, input.research.started_at, input.finished_at, pair.observed_at]
  if (!times.every((time, i) => typeof time === "string" && Date.parse(time) <= Date.now() &&
      (!i || Date.parse(time) >= Date.parse(times[i - 1])))) return null
  return { report_id: report, started_at: input.research.started_at, original_row: input.research.id, observed_at: pair.observed_at }
}

function freshRecoveryProbe(probe, notebook, observed) {
  const checked = Date.parse(probe?.checked_at)
  const age = Date.now() - checked
  return checked >= Date.parse(observed) && age >= 0 && age <= 600_000 &&
    matchesFields(probe, { notebook_id: notebook, state: "authenticated", auth: "authenticated", auth_exit: 0,
      skip_reason: null, remote_disabled: false, profile_side_effects: false })
}

function recoveryCandidate(flags, ledger) {
  const proof = {
    start_path: resolve(flags["resume-start"]), start_sha256: flags["start-sha256"],
    pair_path: resolve(flags["resume-pair"]), pair_sha256: flags["pair-sha256"],
  }
  const expected = { notebook_id: flags.notebook, task_id: flags["task-id"], query: flags["resume-query"] }
  const verified = verifiedRecovery(proof, expected)
  if (!verified || !freshRecoveryProbe(ledger.probe, flags.notebook, verified.observed_at) ||
      ledger.notebook?.id !== flags.notebook || ledger.research.length || ledger.queries.length || ledger.sources.length ||
      ledger.events.some((event) => ["research", "archive-report"].includes(event?.op))) return null
  return {
    ...newResearchRow({ id: nextResearchId(ledger), query: expected.query, mode: "deep", source: "web", notebookId: flags.notebook }),
    task_id: expected.task_id, report_id: verified.report_id, started_at: verified.started_at, start_exit: 0,
    recovery: { ...proof, original_row: verified.original_row, observed_at: verified.observed_at },
  }
}

function intactDeepIdentity(sessionDir, row) {
  if (!/^R[1-9]\d*$/.test(row.id) || !researchUuid(row.task_id) || !validSourceId(row.report_id) ||
      new Set([row.task_id, row.report_id, row.notebook_id]).size !== 3 ||
      row.mode !== "deep" || row.source !== "web" || row.start_exit !== 0) return false
  const identity = readPinnedJson(join(sessionDir, "research", row.id, row.recovery ? "resume.json" : "start.json"), row.identity_sha256)
  if (!matchesFields(identity, {
    notebook_id: row.notebook_id, task_id: row.task_id, report_id: row.report_id, query: row.query, mode: "deep", source: "web",
  })) return false
  if (!row.recovery) return identity.exit_status === 0 && identity.timed_out === false
  const verified = verifiedRecovery(row.recovery, row)
  return verified?.report_id === row.report_id && verified.started_at === row.started_at &&
    isDeepStrictEqual(identity.recovery, row.recovery)
}

function claimResearchPath(path, directory = false) {
  try {
    if (directory) mkdirSync(path)
    else writeFileSync(path, nowIso(), { flag: "wx" })
    return true
  } catch (error) {
    if (error.code === "EEXIST") return false
    throw error
  }
}

function parseResearchStart(stdout) {
  const text = String(stdout ?? "")
  return {
    taskId: /^\s*Task\s+ID\s*:\s*(\S+)\s*$/im.exec(text)?.[1] ?? null,
    notebookId: /^\s*Notebook\s+ID\s*:\s*(\S+)\s*$/im.exec(text)?.[1] ?? null,
  }
}

function parseResearchStatus(stdout) {
  const text = String(stdout ?? "").replace(/\u001b\[[0-9;]*m/g, "")
  const sources = Number.parseInt(/^\s*Sources\s+found\s*:\s*(\d+)\s*$/im.exec(text)?.[1] ?? "", 10)
  return {
    status: /^\s*Status\s*:\s*(?:\[[^\]]*\]\s*)?([A-Za-z_]+)\s*$/im.exec(text)?.[1]?.toLowerCase() ?? null,
    taskId: /^\s*Task\s+ID\s*:\s*(\S+)\s*$/im.exec(text)?.[1] ?? null,
    sourcesFound: Number.isFinite(sources) ? sources : null,
    importConfirmed: /Automatic source import already confirmed/i.test(text),
    importUnconfirmed: /Automatic import unconfirmed or blocked/i.test(text),
  }
}

function parseResearchImport(stdout) {
  const text = String(stdout ?? "")
  const count = Number.parseInt(/Imported\s+(\d+)\s+sources?/i.exec(text)?.[1] ?? "", 10)
  const importedTitles = []
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*[\u2022\u00b7*-]\s+(.+?)\s*$/u.exec(line)
    if (match) importedTitles.push(match[1])
  }
  return { count: Number.isFinite(count) ? count : null, importedTitles }
}

function sourceCountOf(stdout) {
  let parsed
  try {
    parsed = JSON.parse(String(stdout ?? ""))
  } catch {
    return null
  }
  const entries = Array.isArray(parsed) ? parsed : parsed?.sources
  if (!Array.isArray(entries)) return null
  return new Set(entries.map((entry) => entry?.id).filter((id) => typeof id === "string" && id.length > 0)).size
}

async function sourceCountReceipt({ runner, sessionDir, row, notebook, timeoutMs, cwd, name }) {
  const run = await runner(["source", "list", notebook, "--json"], { timeoutMs, cwd })
  const count = run.exit === 0 && !run.timedOut && !run.stopCode ? sourceCountOf(run.stdout) : null
  const receipt = writeResearchReceipt(sessionDir, row.id, name, { notebook_id: notebook, source_count: count }, run)
  return { count, receipt, run }
}

async function pollResearchStatus({ runner, sessionDir, row, notebook, taskId, timeoutMs, maxWaitSec, pollIntervalSec, cwd }) {
  const receipts = []
  const deadline = Date.now() + maxWaitSec * 1000
  for (;;) {
    const run = await runner(
      ["research", "status", notebook, "--task-id", taskId, "--compact", "--max-wait", "0"],
      { timeoutMs, cwd },
    )
    const parsed = run.deep ?? parseResearchStatus(run.stdout)
    row.status_checks += 1
    const receipt = writeResearchReceipt(sessionDir, row.id, `status-${row.status_checks}`, {
      task_id: taskId,
      status: parsed.status,
      reported_task_id: parsed.taskId,
      sources_found: parsed.sourcesFound,
      import_confirmed: parsed.importConfirmed,
      import_unconfirmed: parsed.importUnconfirmed,
    }, run)
    receipts.push(receipt.path)
    if (run.stopCode) return { state: run.stopCode, receipts, run }
    if (run.timedOut || run.exit === 124) return { state: "timeout", parsed, receipts, run }
    if (run.exit !== 0 || parsed.taskId !== taskId || !parsed.status) return { state: "status_failed", parsed, receipts, run }
    row.last_status = parsed.status
    if (parsed.sourcesFound !== null) row.sources_found = parsed.sourcesFound
    if (parsed.status === "completed") return { state: "completed", parsed, receipts, run }
    if (parsed.status === "failed" || parsed.status === "no_research") {
      return { state: parsed.status, parsed, receipts, run }
    }
    if (maxWaitSec === 0) return { state: "pending", parsed, receipts, run }
    const remaining = deadline - Date.now()
    if (remaining <= 0) return { state: "timeout", parsed, receipts, run }
    await sleep(Math.min(Math.max(pollIntervalSec, 1) * 1000, remaining))
  }
}

async function importResearchOnce({ runner, sessionDir, row, notebook, taskId, timeoutSec, indices, citedOnly, cwd, index }) {
  const args = ["research", "import", notebook, taskId, "--timeout", String(timeoutSec)]
  if (indices !== undefined) args.push("--indices", indices)
  if (citedOnly === true) args.push("--cited-only")
  const run = await runner(args, { timeoutMs: timeoutSec * 1000 + 30_000, cwd })
  const parsed = run.exit === 0 && !run.timedOut && !run.stopCode
    ? run.deep ?? parseResearchImport(run.stdout) : { count: null, importedTitles: [] }
  const receipt = writeResearchReceipt(sessionDir, row.id, `import-${index}`, {
    task_id: taskId,
    notebook_id: notebook,
    ...(row.report_id ? { report_id: row.report_id, identity_sha256: row.identity_sha256 } : {}),
    imported_count: parsed.count,
    imported_titles: parsed.importedTitles,
    source_indices: indices ?? null,
    cited_only: citedOnly === true,
  }, run)
  return { run, parsed, receipt }
}

async function reconcileResearchImport({ runner, sessionDir, row, notebook, taskId, timeoutMs, importTimeoutSec, indices, citedOnly, cwd }) {
  const before = await sourceCountReceipt({ runner, sessionDir, row, notebook, timeoutMs, cwd, name: "sources-before" })
  const receipts = [before.receipt.path]
  let importedCount = 0
  let confirmMethod = null
  let importedTitles = []
  let lastRun = null
  let lastReceipt = null
  let sourceCountAfter = null
  const interrupted = (run) => run.stopCode || run.timedOut || run.exit === 124
  // Recovery is only for a newly created notebook interrupted before import.
  // Existing attachments or an unreadable list require review.
  const blocked = interrupted(before.run) || (row.recovery && !isDeepStrictEqual(childJson(before.run), []))
  const limit = blocked ? 0 : row.report_id ? 1 : 2
  for (let attempt = 1; attempt <= limit; attempt += 1) {
    const attemptResult = await importResearchOnce({
      runner, sessionDir, row, notebook, taskId, timeoutSec: importTimeoutSec, indices, citedOnly, cwd, index: attempt,
    })
    lastRun = attemptResult.run
    lastReceipt = attemptResult.receipt
    receipts.push(attemptResult.receipt.path)
    if (interrupted(lastRun) || (row.report_id && (lastRun.exit !== 0 || !attemptResult.parsed.count))) break
    const after = await sourceCountReceipt({
      runner, sessionDir, row, notebook, timeoutMs, cwd, name: `sources-after-${attempt}`,
    })
    receipts.push(after.receipt.path)
    if (interrupted(after.run)) break
    if (lastRun.exit !== 0) continue
    importedCount = attemptResult.parsed.count ?? 0
    importedTitles = attemptResult.parsed.importedTitles
    const delta = before.count !== null && after.count !== null ? after.count - before.count : null
    if (delta !== null && delta > 0) {
      importedCount = Math.max(importedCount, delta)
      confirmMethod = "source_list_delta"
      sourceCountAfter = after.count
    } else if (importedCount > 0) {
      confirmMethod = "import_output"
      if (after.count !== null) sourceCountAfter = after.count
    }
    if (confirmMethod) break
  }
  if (confirmMethod !== null && lastReceipt) {
    const receiptPath = join(sessionDir, lastReceipt.path)
    const record = readOptionalJson(receiptPath)
    if (record) {
      writeJsonAtomic(receiptPath, {
        ...record,
        confirmed_count: importedCount,
        confirm_method: confirmMethod,
        source_count_before: before.count,
        source_count_after: sourceCountAfter,
        reconciled_at: nowIso(),
      })
      lastReceipt = { ...lastReceipt, sha256: sha256File(receiptPath), confirmed_count: importedCount }
    }
  }
  return { beforeCount: before.count, importedCount, confirmMethod, importedTitles, receipts, lastRun, lastReceipt, sourceCountAfter }
}

function findResearchRow(ledger, taskId) {
  if (taskId !== undefined) return [...ledger.research].reverse().find((row) => row?.task_id === taskId) ?? null
  return ledger.research.at(-1) ?? null
}

async function cmdResearch(flags) {
  const sessionDir = requireSessionDir(flags)
  const sealed = archiveRefusal(sessionDir)
  if (sealed) return emitFailure(flags, "research", sealed, "archive prevents further research", 4)
  const present = (name) => !!lstatSync(join(sessionDir, name), { throwIfNoEntry: false })
  const env = process.env
  const ledger = readLedger(sessionDir)
  const overlay = overlayCheck({ launcher: null, env })
  ledger.overlay = { ok: overlay.ok, exit: overlay.exit, reason: overlay.reason, target: overlay.target, upstream: overlay.upstream }
  appendEvent(ledger, "check-overlay", overlay.ok ? "ok" : "skipped", overlay.reason, null)
  if (!overlay.ok) {
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "research", overlay.reason, overlay.detail ?? "overlay is not intact", 4)
  }
  const refusal = remoteRefusal(ledger)
  if (refusal) {
    appendEvent(ledger, "research", "skipped", refusal, null)
    writeLedger(sessionDir, ledger)
    return emitFailure(
      flags,
      "research",
      refusal,
      refusal === "invalid_notebook" ? "the probe rejected the notebook id" : "the probe is not authenticated",
      4,
    )
  }
  const wantsStart = flags.query !== undefined
  const restoring = flags["resume-start"] !== undefined
  const wantsStatus = flags.status === true
  const wantsImport = flags.import === true
  if (!wantsStart && !wantsStatus && !wantsImport) throw usage("research needs --query, --status, or --import")
  if (flags["create-title"] !== undefined && !wantsStart) throw usage("--create-title is only valid with --query")
  if (flags["create-title"] !== undefined && notebookFlagOf(flags)) {
    throw usage("use --create-title or --notebook/--notebook-id, not both")
  }
  const mode = flags.mode ?? "deep"
  const source = flags["research-source"] ?? "web"
  if (wantsStart && !RESEARCH_MODES.has(mode)) throw usage("--mode must be fast or deep")
  if (wantsStart && !RESEARCH_SOURCES.has(source)) throw usage("--research-source must be web or drive")
  if (wantsStart && mode === "deep" && source === "drive") {
    appendEvent(ledger, "research", "skipped", "research_mode_source_invalid", null)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "research", "research_mode_source_invalid", "deep research is web-only", 4)
  }
  const indices = flags.indices
  if (indices !== undefined && !/^\d+(?:,\d+)*$/.test(indices)) throw usage("--indices must be comma-separated non-negative integers")
  const target = resolveNlm({ flag: flags.nlm, env })
  if (target.missing || target.kind === "cmd") {
    const code = target.missing ?? "nlm_not_executable"
    appendEvent(ledger, "research", "skipped", code, null)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "research", code, "no executable nlm", 4)
  }
  const profile = profileSourceOf({ flag: flags["profile-dir"], env })
  const prefix = parsePrefix(flags["nlm-args-prefix"])
  const sandbox = makeRunner({ target, prefix, profileDir: profile.dir })
  const timeoutMs = intFlag(flags, "timeout-ms", PROBE_TIMEOUT_MS)
  const importTimeoutSec = intFlag(flags, "timeout-sec", RESEARCH_IMPORT_TIMEOUT_SEC)
  const pollIntervalSec = intFlag(flags, "poll-interval-sec", RESEARCH_POLL_INTERVAL_SEC)
  const maxWaitFlag = flags["max-wait-sec"] === undefined ? null : intFlag(flags, "max-wait-sec", null, true)
  let notebookId = null
  let row = restoring ? recoveryCandidate(flags, ledger) : wantsStart ? null : findResearchRow(ledger, flags["task-id"])
  const invalidIdentity = () => emitFailure(flags, "research", "research_identity_invalid",
    "research identity, probe, tool or recovery provenance could not be verified", 4)
  if (restoring && (!row || present(ARCHIVES))) return invalidIdentity()
  const version = readNlmVersion({ exePath: target.path, env })
  const legacyDeep = (wantsStart ? mode : row?.mode) === "deep" && basename(target.path).toLowerCase() === "nlm.exe" &&
    [ledger.nlm_version, version.version].includes("0.16.9")
  const paired = legacyDeep || restoring || row?.report_id !== undefined || row?.recovery !== undefined
  if (paired && present("notebooklm-skip.json")) return emitFailure(flags, "research", "research_skipped", "session opted out", 4)
  const client = paired ? deepClientRunner({ target, profile, probe: ledger.probe, version, prefix }) : null
  const bindingPath = join(sessionDir, "notebooklm-notebook.json")
  const bindingMatches = (id) => {
    if (env.NOTEBOOKLM_NOTEBOOK_ID !== undefined && env.NOTEBOOKLM_NOTEBOOK_ID !== id) return false
    const stat = lstatSync(bindingPath, { throwIfNoEntry: false })
    if (!stat) return !row?.recovery || restoring
    if (!stat.isFile() || stat.nlink !== 1) return false
    const binding = readOptionalJson(bindingPath)
    return binding?.id === id && matchesNotebook(binding, id)
  }
  if (paired && (!client || !legacyDeep || ledger.nlm_version !== "0.16.9" || ledger.probe.profile_side_effects !== false ||
      ledger.probe.remote_disabled !== false || ledger.probe.auth !== "authenticated")) return invalidIdentity()
  if (wantsStart && ledger.research.some((entry) => entry?.recovery || entry?.report_id)) return invalidIdentity()
  const refresher = makeAuthRefresher({
    target, prefix, profile, env, ledger,
    timeoutMs: intFlag(flags, "reauth-timeout-ms", REAUTH_TIMEOUT_MS, true),
  })
  // Stop this operation even if reauthentication succeeds: replaying a write is unsafe.
  let stopCode = null
  const runner = async (args, options) => {
    const isDeep = client && args[0] === "research"
    // Source listing can take time. Recheck the local authority at dispatch.
    if (isDeep && args[1] === "import" && (!intactDeepIdentity(sessionDir, row) || !bindingMatches(notebookId) ||
        present("notebooklm-skip.json") || archiveRefusal(sessionDir) ||
        (row.recovery && (present(ARCHIVES) || !freshRecoveryProbe(ledger.probe, notebookId, row.recovery.observed_at))))) {
      throw fail("research_identity_invalid", "research authority changed before import")
    }
    const run = isDeep ? await client([args[1], JSON.stringify({
      notebook: notebookId, query: row.query, task: row.task_id, force: flags.force === true,
      timeout: importTimeoutSec, indices, citedOnly: flags["cited-only"] === true,
    })], options) : await sandbox(args, options)
    if (!noteSideEffects(ledger, run) && !run.timedOut && run.exit !== 124 && looksAuthError(run.stderr)) {
      await handleAuthFailure(ledger, sandbox, timeoutMs, sessionDir, refresher)
      stopCode = "nlm_unauthenticated"
    }
    if (ledger.probe?.remote_disabled) stopCode = "nlm_unauthenticated"
    if (ledger.probe?.profile_side_effects) stopCode = "auth_probe_side_effects"
    if (isDeep) {
      const deep = childJson(run)
      const valid = researchUuid(deep?.taskId) && (args[1] === "start"
        ? validSourceId(deep.reportId) && new Set([deep.taskId, deep.reportId, notebookId]).size === 3
        : deep.taskId === row.task_id && Number.isSafeInteger(deep.sourcesFound) &&
          (args[1] !== "import" || (deep.status === "completed" && Number.isSafeInteger(deep.count) && deep.count > 0)))
      return { ...run, stopCode, deep: valid ? deep : {}, safeStderr: run.stderr.length ? stopCode ?? "deep_client_error" : "" }
    }
    return { ...run, stopCode }
  }
  const halt = () => {
    if (row.state !== "imported") row.state = stopCode
    if (ledger.probe?.profile_side_effects === true) row.profile_side_effects = true
    appendEvent(ledger, "research", "degraded", stopCode, row.task_id)
    writeLedger(sessionDir, ledger)
    return emitFailure(flags, "research", stopCode, "research stopped; check authentication and profile before retrying", 4)
  }

  if (!wantsStart) {
    if (!row || !row.task_id) {
      appendEvent(ledger, "research", "skipped", "no_research_task", null)
      writeLedger(sessionDir, ledger)
      return emitFailure(flags, "research", "no_research_task", "no recorded research task matches --task-id", 4)
    }
    const requested = resolveNotebookId({ flag: notebookFlagOf(flags), env, sessionDir })
    notebookId = requested?.id ?? row.notebook_id ?? ledger.notebook?.id ?? null
    if (!notebookId) {
      appendEvent(ledger, "research", "skipped", "no_notebook_id", null)
      writeLedger(sessionDir, ledger)
      return emitFailure(flags, "research", "no_notebook_id", "no notebook id for the recorded task", 4)
    }
    if (row.notebook_id && row.notebook_id !== notebookId) {
      appendEvent(ledger, "research", "skipped", "notebook_mismatch", null)
      writeLedger(sessionDir, ledger)
      return emitFailure(flags, "research", "notebook_mismatch", "the requested notebook differs from the task ledger", 4)
    }
    if (ledger.notebook?.id && ledger.notebook.id !== notebookId) {
      appendEvent(ledger, "research", "skipped", "notebook_mismatch", null)
      writeLedger(sessionDir, ledger)
      return emitFailure(flags, "research", "notebook_mismatch", "the requested notebook differs from the probe ledger", 4)
    }
    if (paired) {
      if (!bindingMatches(notebookId) || ledger.notebook?.id !== notebookId || !researchUuid(notebookId) ||
          mode !== row.mode || source !== row.source) return invalidIdentity()
      if (restoring) {
        if (!claimResearchPath(join(sessionDir, "research"), true)) return invalidIdentity()
      } else if (ledger.research.length !== 1 || !intactDeepIdentity(sessionDir, row) ||
          (row.recovery && (present(ARCHIVES) || flags["auto-import"] || flags.force ||
            !freshRecoveryProbe(ledger.probe, notebookId, row.recovery.observed_at))) ||
          ((wantsImport || flags["auto-import"]) && (row.import_confirmed || present(`research/${row.id}/import.claim`)))) {
        return invalidIdentity()
      }
    }
  }

  if (wantsStart) {
    const title = flags["create-title"]
    const denial = contentDenials(flags.query, { allowPii: false }) ??
      (title === undefined ? null : contentDenials(title, { allowPii: false }))
    if (denial) {
      appendEvent(ledger, "research", "skipped", denial.code, null)
      writeLedger(sessionDir, ledger)
      return emitFailure(flags, "research", denial.code, "research input denied by the content policy", 4)
    }
    if (title !== undefined && (existsSync(bindingPath) || env.NOTEBOOKLM_NOTEBOOK_ID !== undefined || ledger.notebook?.id)) {
      appendEvent(ledger, "research", "skipped", "notebook_mismatch", null)
      writeLedger(sessionDir, ledger)
      return emitFailure(flags, "research", "notebook_mismatch", "cannot create over an existing notebook binding", 4)
    }
    if (paired && (!flags.query.trim() || ledger.research.length ||
        (title === undefined && (!researchUuid(ledger.notebook?.id) || ledger.probe.notebook_id !== ledger.notebook.id ||
          !bindingMatches(ledger.notebook.id))) ||
        !claimResearchPath(join(sessionDir, "research"), true))) return invalidIdentity()
    row = newResearchRow({ id: nextResearchId(ledger), query: flags.query, mode, source, notebookId: null })
    ledger.research.push(row)
    if (flags["create-title"] !== undefined) {
      const create = await runner(["notebook", "create", flags["create-title"], "--json"], { timeoutMs, cwd: sessionDir })
      const receipt = writeResearchReceipt(sessionDir, row.id, "create", {
        title: flags["create-title"], notebook_id: firstNotebookId(create.stdout),
      }, create)
      row.receipts.push(receipt.path)
      notebookId = create.exit === 0 && !create.timedOut ? firstNotebookId(create.stdout) : null
      if (stopCode) return halt()
      if (!notebookId) {
        row.state = create.timedOut ? "create_timeout" : "create_failed"
        row.stderr_tail = redactTail(create.stderr, 200)
        appendEvent(ledger, "research", "degraded", row.state, null)
        writeLedger(sessionDir, ledger)
        printJson({ ok: false, command: "research", action: "start", code: row.state, detail: "notebook create returned no id", research: row }, flags.json)
        return 5
      }
      const get = await runner(["notebook", "get", notebookId, "--json"], { timeoutMs, cwd: sessionDir })
      const getReceipt = writeResearchReceipt(sessionDir, row.id, "notebook-get", { notebook_id: notebookId }, get)
      row.receipts.push(getReceipt.path)
      if (stopCode) return halt()
      if (get.exit !== 0 || get.timedOut || !confirmNotebookJson(get.stdout, notebookId) ||
          (paired && (!researchUuid(notebookId) || !matchesNotebook(childJson(get), notebookId)))) {
        row.state = "invalid_notebook"
        appendEvent(ledger, "research", "skipped", row.state, notebookId)
        writeLedger(sessionDir, ledger)
        printJson({ ok: false, command: "research", action: "start", code: row.state, detail: "created notebook was not confirmed", research: row }, flags.json)
        return 5
      }
      ledger.notebook = { id: notebookId, alias: notebookAlias(get.stdout), source: "created" }
      row.notebook_id = notebookId
      writeLedger(sessionDir, ledger)
      try {
        writeFileSync(bindingPath, JSON.stringify({ id: notebookId, source: "created" }, null, 2) + "\n", { flag: "wx" })
      } catch (error) {
        if (error.code !== "EEXIST") throw error
        return emitFailure(flags, "research", "notebook_mismatch", "notebook binding changed during creation", 4)
      }
    } else {
      const requested = resolveNotebookId({ flag: notebookFlagOf(flags), env, sessionDir })
      notebookId = requested?.id ?? null
      if (!notebookId) {
        row.state = "no_notebook_id"
        appendEvent(ledger, "research", "skipped", "no_notebook_id", null)
        writeLedger(sessionDir, ledger)
        return emitFailure(flags, "research", "no_notebook_id", "no notebook id (--notebook, --notebook-id, NOTEBOOKLM_NOTEBOOK_ID, session file, --create-title)", 4)
      }
      if (!ledger.notebook?.id) {
        row.state = "notebook_unvalidated"
        appendEvent(ledger, "research", "skipped", "notebook_unvalidated", null)
        writeLedger(sessionDir, ledger)
        return emitFailure(flags, "research", "notebook_unvalidated", "the probe never confirmed a notebook id", 4)
      }
      if (ledger.notebook.id !== notebookId) {
        row.state = "notebook_mismatch"
        appendEvent(ledger, "research", "skipped", "notebook_mismatch", null)
        writeLedger(sessionDir, ledger)
        return emitFailure(flags, "research", "notebook_mismatch", "the resolved notebook differs from the probe's", 4)
      }
      row.notebook_id = notebookId
    }
    const args = ["research", "start", flags.query, "--notebook-id", notebookId, "--mode", mode, "--source", source]
    if (flags.force === true) args.push("--force")
    const start = await runner(args, { timeoutMs, cwd: sessionDir })
    const parsed = start.deep ?? parseResearchStart(start.stdout)
    const receipt = writeResearchReceipt(sessionDir, row.id, "start", {
      query: flags.query, mode, source, notebook_id: notebookId, task_id: parsed.taskId,
      ...(paired ? { report_id: parsed.reportId } : {}),
    }, start)
    row.receipts.push(receipt.path)
    row.start_exit = start.exit
    row.stderr_tail = start.safeStderr ?? redactTail(start.stderr, 200)
    if (stopCode) return halt()
    if (start.timedOut || start.exit !== 0 || !parsed.taskId) {
      row.state = start.timedOut || start.exit === 124 ? "start_timeout" : "start_failed"
      appendEvent(ledger, "research", "degraded", row.state, null)
      writeLedger(sessionDir, ledger)
      printJson({ ok: false, command: "research", action: "start", code: row.state, detail: "research start returned no task id", research: row }, flags.json)
      return 5
    }
    row.task_id = parsed.taskId
    if (paired) {
      row.report_id = parsed.reportId
      row.identity_sha256 = receipt.sha256
    }
    row.state = "started"
    appendEvent(ledger, "research", "ok", "started", row.task_id)
    writeLedger(sessionDir, ledger)
  }

  if (!wantsStatus && !wantsImport && flags["auto-import"] !== true) {
    printJson({ ok: true, command: "research", action: "start", notebook_id: notebookId, task_id: row.task_id, state: row.state, research: row, receipts: row.receipts }, flags.json)
    return 0
  }

  const maxWaitSec = maxWaitFlag ?? (flags["auto-import"] === true ? Math.floor(RESEARCH_TIMEOUT_MS / 1000) : 0)
  const status = await pollResearchStatus({
    runner, sessionDir, row, notebook: notebookId, taskId: row.task_id,
    timeoutMs, maxWaitSec, pollIntervalSec, cwd: sessionDir,
  })
  row.receipts.push(...status.receipts)
  if (stopCode) return halt()
  if (restoring) {
    if (status.state !== "completed" || row.sources_found < 1) {
      return emitFailure(flags, "research", "recovery_status_failed", "exact completed research was not confirmed", 5)
    }
    if (!bindingMatches(notebookId) || !verifiedRecovery(row.recovery, row) || present(ARCHIVES) ||
        present("notebooklm-skip.json") || archiveRefusal(sessionDir)) return invalidIdentity()
    if (!present("notebooklm-notebook.json")) {
      writeFileSync(bindingPath, JSON.stringify({ id: notebookId, source: "recovered" }, null, 2) + "\n", { flag: "wx" })
    }
    const name = `research/${row.id}/resume.json`
    writeJsonAtomic(join(sessionDir, name), {
      notebook_id: notebookId, task_id: row.task_id, report_id: row.report_id, query: row.query, mode, source,
      recovery: row.recovery, recorded_at: nowIso(),
    })
    row.identity_sha256 = sha256File(join(sessionDir, name))
    row.receipts.push(name)
    ledger.research.push(row)
    appendEvent(ledger, "research", "ok", "recovered", row.task_id)
  }
  if (!["completed", "pending"].includes(status.state)) {
    if (row.state !== "imported") row.state = status.state
    appendEvent(ledger, "research", "degraded", status.state, row.task_id)
    writeLedger(sessionDir, ledger)
    printJson({ ok: false, command: "research", action: "status", notebook_id: notebookId, task_id: row.task_id, state: row.state, research: row }, flags.json)
    return 5
  }

  if (wantsImport || flags["auto-import"] === true) {
    if (status.state !== "completed") {
      if (row.state !== "imported") row.state = "import_blocked"
      appendEvent(ledger, "research", "skipped", "import_blocked", row.task_id)
      writeLedger(sessionDir, ledger)
      printJson({ ok: false, command: "research", action: "import", notebook_id: notebookId, task_id: row.task_id, state: row.state, research: row }, flags.json)
      return 5
    }
    if (paired && !claimResearchPath(join(sessionDir, "research", row.id, "import.claim"))) return invalidIdentity()
    const imported = await reconcileResearchImport({
      runner, sessionDir, row, notebook: notebookId, taskId: row.task_id,
      timeoutMs, importTimeoutSec, indices, citedOnly: flags["cited-only"] === true, cwd: sessionDir,
    })
    row.receipts.push(...imported.receipts)
    row.source_count_before = imported.beforeCount
    row.source_count_after = imported.sourceCountAfter
    row.imported_count = imported.importedCount
    row.import_confirm_method = imported.confirmMethod
    row.import_confirmed = imported.confirmMethod !== null
    row.imported_titles = imported.importedTitles
    row.import_exit = imported.lastRun?.exit ?? null
    row.import_receipt = imported.lastReceipt?.path ?? null
    row.import_receipt_sha256 = imported.lastReceipt?.sha256 ?? null
    if (stopCode) return halt()
    if (row.import_confirmed) {
      row.state = "imported"
      appendEvent(ledger, "research", "ok", "imported", row.task_id)
      writeLedger(sessionDir, ledger)
      printJson({ ok: true, command: "research", action: "import", notebook_id: notebookId, task_id: row.task_id, state: row.state, imported_count: row.imported_count, confirm_method: row.import_confirm_method, research: row }, flags.json)
      return 0
    }
    row.state = "import_unconfirmed"
    appendEvent(ledger, "research", "degraded", "import_unconfirmed", row.task_id)
    writeLedger(sessionDir, ledger)
    printJson({ ok: false, command: "research", action: "import", notebook_id: notebookId, task_id: row.task_id, state: row.state, imported_count: row.imported_count, research: row }, flags.json)
    return 5
  }

  if (row.state !== "imported") row.state = status.state
  appendEvent(ledger, "research", "ok", "status", row.task_id)
  writeLedger(sessionDir, ledger)
  printJson({ ok: true, command: "research", action: "status", notebook_id: notebookId, task_id: row.task_id, state: row.state, sources_found: row.sources_found, research: row }, flags.json)
  return 0
}

// dispatch
// ---------------------------------------------------------------------------

const HANDLERS = {
  "check-overlay": (flags) => cmdCheckOverlay(flags),
  probe: (flags) => cmdProbe(flags),
  scan: (flags) => cmdScan(flags),
  ingest: (flags) => cmdIngest(flags),
  "archive-report": (flags) => cmdArchiveReport(flags),
  query: (flags) => cmdQuery(flags),
  research: (flags) => cmdResearch(flags),
  studio: (flags, positionals) => cmdStudio(flags, positionals),
  "mark-verified": (flags) => cmdMarkVerified(flags),
  artifacts: (flags, positionals) => cmdArtifacts(flags, positionals),
}

async function main(argv) {
  let parsed
  try {
    parsed = parseArgs(argv)
  } catch (error) {
    process.stderr.write(`${error.code ?? "USAGE"} ${error.message}\n${USAGE}`)
    return 2
  }
  if (parsed.flags.help) {
    process.stdout.write(USAGE)
    return 0
  }
  try {
    if (["probe", "query", "research", "ingest", "studio"].includes(parsed.command)) {
      const root = requireSessionDir(parsed.flags)
      const requested = parsed.command === "probe" ? resolveNotebookId({
        flag: notebookFlagOf(parsed.flags), env: process.env, sessionDir: root,
      })?.id : undefined
      if (corpusScope(root, readLedger(root), requested)) {
        return emitFailure(parsed.flags, parsed.command, "reattachment_invalid", "post-import session is single-use", 4)
      }
    }
    return await HANDLERS[parsed.command](parsed.flags, parsed.positionals)
  } catch (error) {
    const code = error.code ?? "ERROR"
    const detail = redactTail(error.message, 400)
    if (parsed.flags.json) printJson({ ok: false, command: parsed.command, code, detail }, true)
    process.stderr.write(`${code} ${detail}\n`)
    return EXIT_CODES[code] ?? 1
  }
}

function invokedDirectly() {
  if (!process.argv[1]) return false
  const self = toPosix(fileURLToPath(import.meta.url)).toLowerCase()
  const entry = toPosix(resolve(process.argv[1])).toLowerCase()
  return self === entry
}

if (invokedDirectly()) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code
  })
}
