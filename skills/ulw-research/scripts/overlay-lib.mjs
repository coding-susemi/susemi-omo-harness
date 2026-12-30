// Shared resolution / hashing library for the ulw-research NotebookLM overlay.
// node: builtins only. Every later overlay/lane script imports this module.
//
// No shell interpolation: every external command is spawned with an argv array
// by the caller, and this module only reads files and hashes bytes.

import { createHash } from "node:crypto"
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const MARKER_FILE = ".ulw-research-overlay.json"
export const SKILL_SLUG = "ulw-research"

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

export function toPosix(path) {
  return path.replace(/\\/g, "/")
}

function isReadableDir(path) {
  try {
    if (!isAbsolute(path)) return false
    const stat = statSync(path)
    if (!stat.isDirectory()) return false
    readdirSync(path)
    return true
  } catch {
    return false
  }
}

function isSkillDir(path) {
  try {
    return statSync(join(path, "SKILL.md")).isFile()
  } catch {
    return false
  }
}

// `set "OMO_STABLE_PLUGIN=..."` from the Windows launcher. Returns the raw
// trimmed line (backslashes preserved) and the plugin path, or nulls.
function parseOmoCmdPin(omoCmdPath) {
  if (!omoCmdPath || !existsSync(omoCmdPath)) return { line: null, pluginDir: null }
  const text = readFileSync(omoCmdPath, "utf8")
  const match = /^[ \t]*set[ \t]+"OMO_STABLE_PLUGIN=([^"]*)"[ \t]*$/im.exec(text)
  if (!match) return { line: null, pluginDir: null }
  return { line: match[0].trim(), pluginDir: match[1].trim() }
}

// Resolution order (first hit wins):
//   1. --upstream flag
//   2. a valid OMO_BUNDLED_SKILLS_DIR (the loader prefers it when set)
//   3. the omo.cmd `set "OMO_STABLE_PLUGIN=..."` pin
//   4. OMO_STABLE_PLUGIN + /skills/ulw-research
//   5. newest staging/memory-rollback-*/package/plugin/skills/ulw-research by mtime
// Missing -> UpstreamMissing; two newest with equal mtime -> UpstreamAmbiguous.
export function resolveUpstream({ flag, env = process.env, omoCmdPath, stagingRoot } = {}) {
  const pin = parseOmoCmdPin(omoCmdPath)
  const base = { omoCmdPinLine: pin.line, omoCmdPluginDir: pin.pluginDir }

  if (flag) {
    const path = resolve(flag)
    if (!isReadableDir(path) || !isSkillDir(path)) {
      throw fail("UpstreamMissing", `--upstream is not a readable skill dir: ${toPosix(path)}`)
    }
    return { path: toPosix(path), source: "flag", ...base }
  }

  const bundled = env.OMO_BUNDLED_SKILLS_DIR
  if (bundled) {
    // The loader ignores a relative or unreadable value and logs a warning;
    // a valid value is authoritative even if the skill itself is absent.
    if (isReadableDir(bundled)) {
      const path = join(bundled, SKILL_SLUG)
      if (!isSkillDir(path)) {
        throw fail("UpstreamMissing", `OMO_BUNDLED_SKILLS_DIR has no ${SKILL_SLUG}: ${toPosix(path)}`)
      }
      return { path: toPosix(path), source: "OMO_BUNDLED_SKILLS_DIR", ...base }
    }
  }

  if (pin.pluginDir) {
    const path = join(pin.pluginDir, "skills", SKILL_SLUG)
    if (isSkillDir(path)) return { path: toPosix(path), source: "omo.cmd", ...base }
  }

  const pluginEnv = env.OMO_STABLE_PLUGIN
  if (pluginEnv) {
    const path = join(pluginEnv, "skills", SKILL_SLUG)
    if (isSkillDir(path)) return { path: toPosix(path), source: "OMO_STABLE_PLUGIN", ...base }
  }

  const root = stagingRoot ?? `${(process.env.USERPROFILE || process.env.HOME || "").replace(/\\/g, "/")}/.omo-stable-500/staging`
  let names = []
  try {
    names = readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^memory-rollback-/.test(entry.name))
      .map((entry) => entry.name)
  } catch {
    names = []
  }

  const candidates = []
  for (const name of names) {
    const path = join(root, name, "package", "plugin", "skills", SKILL_SLUG)
    if (!isSkillDir(path)) continue
    candidates.push({ path: toPosix(path), mtimeMs: statSync(path).mtimeMs })
  }
  if (candidates.length === 0) {
    throw fail("UpstreamMissing", `no ${SKILL_SLUG} under ${toPosix(root)}/memory-rollback-*`)
  }
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs)
  if (candidates.length > 1 && candidates[0].mtimeMs === candidates[1].mtimeMs) {
    throw fail(
      "UpstreamAmbiguous",
      `two newest staging skill dirs share mtime ${candidates[0].mtimeMs}: ${candidates[0].path} | ${candidates[1].path}`,
    )
  }
  return { path: candidates[0].path, source: "staging-newest", ...base }
}

// The lane runs with USERPROFILE/HOME pointed at <owner>/.omo-stable-500/home;
// the owner's real profile is the prefix before that lane home.
function ownerProfile(env) {
  const home = toPosix(env.USERPROFILE || env.HOME || "")
  const laneHome = /^(.*)\/\.omo-stable-500\/home$/i.exec(home)
  return laneHome ? laneHome[1] : home
}

// Target = the user skill root's own ulw-research dir (the loader checks it
// before the bundled skills, so a same-named dir shadows the bundle).
export function resolveTarget({ flag, env = process.env } = {}) {
  if (flag) return toPosix(resolve(flag))
  const home = ownerProfile(env)
  const agentDir = env.OMO_STABLE_AGENT || join(home, ".omo-stable-500", "home", ".omo", "agent")
  return toPosix(join(agentDir, "skills", SKILL_SLUG))
}

// Find nlm(.exe|.cmd) by scanning pathEnv dirs, then extraDir. Returns
// { path, kind: "exe" | "cmd" }.
export function resolveNlmExecutable({ pathEnv = "", extraDir } = {}) {
  const sep = process.platform === "win32" ? ";" : ":"
  const dirs = []
  for (const dir of String(pathEnv || "").split(sep)) {
    const trimmed = dir.trim().replace(/^"(.*)"$/, "$1")
    if (trimmed) dirs.push(trimmed)
  }
  if (extraDir) dirs.push(extraDir)

  const seen = new Set()
  const names =
    process.platform === "win32"
      ? [
          ["nlm.exe", "exe"],
          ["nlm.cmd", "cmd"],
          ["nlm.bat", "cmd"],
          ["nlm", "exe"],
        ]
      : [["nlm", "exe"]]

  for (const dir of dirs) {
    const key = toPosix(resolve(dir)).toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    for (const [name, kind] of names) {
      const candidate = join(dir, name)
      try {
        if (lstatSync(candidate).isFile()) return { path: toPosix(candidate), kind }
      } catch {
        // not here
      }
    }
  }
  throw fail("NlmMissing", "nlm executable not found on PATH or in the extra dir")
}

export function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

// Sorted, recursive list of regular files relative to dir (posix separators).
export function walkSorted(dir) {
  const out = []
  const walk = (abs, rel) => {
    const entries = readdirSync(abs, { withFileTypes: true })
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    for (const entry of entries) {
      const childAbs = join(abs, entry.name)
      const childRel = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(childAbs, childRel)
      else if (entry.isFile()) out.push(childRel)
    }
  }
  walk(dir, "")
  out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  return out
}

export function manifestOf(dir) {
  return walkSorted(dir).map((rel) => {
    const abs = join(dir, rel)
    return { rel, sha256: sha256File(abs), bytes: statSync(abs).size }
  })
}

// sha256 over sorted `${rel}\t${sha256}\t${bytes}\n` lines.
export function manifestSha256(entries) {
  const sorted = entries
    .slice()
    .sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
  const text = sorted.map((entry) => `${entry.rel}\t${entry.sha256}\t${entry.bytes}\n`).join("")
  return createHash("sha256").update(text).digest("hex")
}

export function readMarker(dir) {
  const path = join(dir, MARKER_FILE)
  if (!existsSync(path)) return null
  let parsed
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"))
  } catch (error) {
    throw fail("MarkerMalformed", `cannot parse ${toPosix(path)}: ${error.message}`)
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw fail("MarkerMalformed", `marker is not a JSON object: ${toPosix(path)}`)
  }
  return parsed
}

export function writeMarker(dir, marker) {
  mkdirSync(dir, { recursive: true })
  const path = join(dir, MARKER_FILE)
  const temporary = `${path}.tmp-${process.pid}`
  try {
    writeFileSync(temporary, `${JSON.stringify(marker, null, 2)}\n`, "utf8")
    renameSync(temporary, path)
  } catch (error) {
    try {
      unlinkSync(temporary)
    } catch {
      // already gone
    }
    throw error
  }
  return toPosix(path)
}

// Verify an installed overlay tree against its marker's recorded file hashes.
// Returns { ok, reason, drift, missing, extra }.
export function verifyTarget(dir, markerOverride) {
  const marker = markerOverride ?? readMarker(dir)
  if (!marker) return { ok: false, reason: "not_installed", drift: [], missing: [], extra: [] }
  if (!Array.isArray(marker.files)) {
    return { ok: false, reason: "marker_invalid", drift: [], missing: [], extra: [] }
  }
  const actual = manifestOf(dir).filter((entry) => entry.rel !== MARKER_FILE)
  const actualByPath = new Map(actual.map((entry) => [entry.rel, entry]))
  const listed = new Set()
  const drift = []
  const missing = []
  for (const file of marker.files) {
    const rel = file.path ?? file.rel
    if (typeof rel !== "string") continue
    listed.add(rel)
    const found = actualByPath.get(rel)
    if (!found) missing.push(rel)
    else if (found.sha256 !== file.sha256 || found.bytes !== file.bytes) drift.push(rel)
  }
  const extra = actual.filter((entry) => !listed.has(entry.rel)).map((entry) => entry.rel)
  const ok = drift.length === 0 && missing.length === 0 && extra.length === 0
  return { ok, reason: ok ? "ok" : "drift", drift, missing, extra }
}

// Installed lane scripts live at <skill>/scripts/*.mjs, so the skill root is
// a parent of this file's dir. Walk up at most three parent levels and return
// the first directory holding a regular SKILL.md; otherwise keep the start dir
// (the project-location call has no SKILL.md above it).
export function resolveSkillDir(importMetaUrl) {
  const start = toPosix(dirname(fileURLToPath(importMetaUrl)))
  let current = start
  for (let depth = 0; depth <= 3; depth += 1) {
    try {
      if (statSync(join(current, "SKILL.md")).isFile()) return toPosix(current)
    } catch {
      // not a directory, or no SKILL.md here
    }
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  return start
}
