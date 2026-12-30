import { existsSync, lstatSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { createHash, randomUUID } from "node:crypto"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { isDeepStrictEqual } from "node:util"
import { manifestSha256, toPosix } from "./overlay-lib.mjs"

const READY = "notebooklm-report-ready.json"
const PASS = "notebooklm-check-report.json"
const POLICY = "deep-web-v2"
const SKIP = "notebooklm-skip.json"
const CORPUS = "notebooklm-corpus.json"
const LEDGER = "notebooklm-lane.json"
const SKIP_REASONS = new Set([
  "overlay_drift", "overlay_not_installed", "nlm_missing", "nlm_unauthenticated",
  "nlm_reauth_required", "nlm_not_executable", "no_document_axis", "artifact_not_requested",
  "no_notebook_id", "invalid_notebook", "no_eligible_sources",
  "upload_failed", "grounded_query_failed",
  "owner_opt_out", "research_start_failed", "research_import_failed",
])
const BIBLIOGRAPHY = new Set(["Sources", "References", "출처", "참고문헌"])
const MIN_REPORT_SOURCES = 15
const SUPPORT_GRADES = new Set(["supports", "partial", "does_not_support", "unverified"])
const T_GRADES = new Set(["T0", "T1", "T2", "T3", "T4"])
const PRIMARY_T_GRADES = new Set(["T0", "T1", "T2"])
const SENTENCES = new Intl.Segmenter(undefined, { granularity: "sentence" })
const text = (value) => typeof value === "string" && value.trim().length > 0
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"))
const hash = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value)
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
const digest = (value) => sha256(JSON.stringify(value))
const claimId = (value) => typeof value === "string" && /^C[1-9]\d*$/.test(value)
const snapshotId = (value) => typeof value === "string" && /^S[1-9]\d*$/.test(value)
const queryId = (value) => typeof value === "string" && /^Q[1-9]\d*$/.test(value)
const normalize = (value) => value.replace(/\s+/gu, " ").trim()

class GateError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function requireThat(condition, code, message) {
  if (!condition) throw new GateError(code, message)
}

// A static fetch that returns a login wall, an empty SPA mount or almost no real
// text proves nothing about the rendered page. The rule is shared by the report
// gate and the `source-shape` op so an author can classify a snapshot before saving.
function contentShape(value) {
  const raw = typeof value === "string" ? value : ""
  const flat = normalize(raw)
  const markers = []
  if (/<div[^>]+id=["'](?:root|app|__next)["'][^>]*>\s*<\/div>/iu.test(raw)) markers.push("empty_spa_mount")
  if (/you need to enable javascript|javascript is (?:required|disabled)|enable javascript and cookies/iu.test(flat)) {
    markers.push("javascript_required")
  }
  if (/\b(?:please )?(?:sign|log)[ -]?in\b|sign in to continue|log in to continue|\blogin required\b/iu.test(flat)) {
    markers.push("login_wall")
  }
  if (/\b(?:access denied|403 forbidden|attention required|verify you are (?:a )?human|captcha)\b/iu.test(flat)) {
    markers.push("access_blocked")
  }
  const reason = flat.length < 200 ? "too_short" : markers.length > 0 && flat.length < 5000 ? markers[0] : null
  return { shell: reason !== null, reason, realChars: flat.length, markers }
}

function isWebLocator(locator) {
  return /^https?:\/\//iu.test(String(locator ?? "").trim())
}

// A browser receipt is the page text an attached/headless browser actually rendered.
// It must exist inside the session and must not itself be a shell page.
function browserReceipt(files, pathValue, id) {
  const locator = String(pathValue ?? "").replace(/\\/gu, "/")
  requireThat(!/(?:^|\/)(?:sources|research)\//iu.test(locator), "spa_browser_receipt_invalid",
    `${id}: a browser receipt cannot be a lane snapshot`)
  const receipt = sessionFile(files.root, pathValue)
  requireThat(receipt, "spa_browser_receipt_missing", `${id}: a browser-verified web source needs an existing session-relative receipt`)
  const shape = contentShape(files.text(receipt))
  requireThat(!shape.shell, "spa_browser_receipt_shell", `${id}: the browser receipt is itself a ${shape.reason} page`)
  return receipt
}

// Web sources declare how they were acquired. A static shell must be re-inspected
// through the browser (`connectBrowserSkill()` in the browser skill) or explicitly
// flagged; a flagged source stays registered but never becomes evidence.
function admissionOf(files, source, evidence) {
  if (!isWebLocator(source.locator)) return null
  const acquisition = source.acquisition && typeof source.acquisition === "object" && !Array.isArray(source.acquisition)
    ? source.acquisition
    : null
  requireThat(acquisition && ["static", "browser"].includes(acquisition.method), "spa_source_unverified",
    `${source.id}: a web source needs acquisition.method=static|browser`)
  if (acquisition.method === "browser") {
    const receipt = browserReceipt(files, acquisition.receipt, source.id)
    return { browserVerified: true, receipt }
  }
  if (!evidence) return null
  const shape = contentShape(evidence.text)
  if (!shape.shell) return null
  if (source.browser_verified === true) {
    const receipt = browserReceipt(files, source.browser_receipt, source.id)
    return { browserVerified: true, receipt }
  }
  requireThat(source.unverified_spa_or_login_wall === true, "spa_source_unverified",
    `${source.id}: static fetch is a ${shape.reason} page; inspect it with connectBrowserSkill() and record a receipt, or set unverified_spa_or_login_wall`)
  return { spaFlagged: true }
}

// Numeric/price/feature claims must be grounded in the bytes of a cited saved
// source, not a search snippet or a summary. Single digits and version strings are
// out of scope; prices, percentages, decimals, units and multi-digit values are not.
const NUMERIC_CLAIM = /(?<![\w.$])(?:[$€£₩]\s?\d[\d,]*(?:\.\d+)?(?:[kmb])?|\d[\d,]*(?:\.\d+)?\s?(?:%|gb|tb|mb|kb|ms|fps|hz|khz|mhz|ghz|w|kw|v|nm|mm|cm|km|kg|lb|dpi|px|x|gbps|mbps)|\d[\d,]*(?:\.\d+)?)(?![\w]|(?:\.\d))/giu

function hardNumber(token) {
  if (/[$€£₩%]/u.test(token)) return true
  if (/\d[.,]\d/u.test(token)) return true
  if (/^\d[\d,]*\s?[a-z%]+$/iu.test(token)) return true
  return token.replace(/\D/gu, "").length >= 2
}

function numericTokens(line) {
  const cleaned = line
    .replace(/(?<!\\)\[NLM:[^\]\r\n]*\]/gu, " ")
    .replace(/(?<!\\)\[(?:C[1-9]\d*|S\d+|Source\s+\d+)\]/gu, " ")
    .replace(/`[^`]*`/gu, " ")
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/u, "")
  const tokens = []
  for (const match of cleaned.matchAll(NUMERIC_CLAIM)) {
    const token = match[0].trim().replace(/,+$/u, "")
    if (token && hardNumber(token)) tokens.push(token)
  }
  return [...new Set(tokens)]
}

function normalizeNumber(value) {
  return value.replace(/(?<=\d),(?=\d{3}\b)/gu, "")
}

function containsNumber(value, token) {
  const literal = normalizeNumber(token).replace(/[.$]/gu, "\\$&")
    .replace(/([$€£₩])\s*/gu, "$1\\s*").replace(/(?<=\d)\s*(?=[a-z%])/giu, "\\s*")
  return new RegExp(`(?<![\\w.])${literal}(?![\\w]|\\.\\d)`, "iu").test(normalizeNumber(value))
}

function requireNumericGrounding(claim, cited, tokens) {
  if (tokens.length === 0) return
  requireThat(cited.length > 0, "numeric_source_missing", `${claim.id}: a labeled number needs a cited saved source`)
  const graded = cited.filter((source) => T_GRADES.has(source.t_grade))
  if (graded.length > 0) {
    requireThat(graded.some((source) => PRIMARY_T_GRADES.has(source.t_grade)), "numeric_source_untrusted",
      `${claim.id}: numeric claims cannot rest only on T3/T4 sources`)
  }
  for (const token of tokens) {
    const grounded = cited.some((source) => source.evidence && containsNumber(source.evidence.text, token))
    requireThat(grounded, "numeric_source_mismatch", `${claim.id}: "${token}" is not in any cited saved source`)
  }
}

export function contentShapeOf(value) {
  return contentShape(value)
}

export function numericTokensOf(line) {
  return numericTokens(line)
}

function inside(root, candidate) {
  const rel = relative(root, candidate)
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

function sessionFile(root, path) {
  if (!text(path) || isAbsolute(path)) return null
  const file = resolve(root, path)
  if (!inside(root, file) || !existsSync(file) || !lstatSync(file).isFile()) return null
  return inside(root, realpathSync(file)) ? file : null
}

// Hash exactly the bytes consumed during this verification, not a later scan
// of the session tree. The ledger selects receipts but is not itself evidence.
function evidenceFiles(root, policy) {
  const entries = new Map()
  function capture(path) {
    const bytes = readFileSync(path)
    const rel = toPosix(relative(root, path))
    const checksum = sha256(bytes)
    if ([LEDGER, "notebooklm-archives.json"].includes(rel.toLowerCase())) return { bytes, checksum }
    const prior = entries.get(rel)
    requireThat(!prior || prior.sha256 === checksum, "lane_receipt_changed", "Evidence changed during verification")
    entries.set(rel, { rel, sha256: checksum, bytes: bytes.length })
    return { bytes, checksum }
  }
  return {
    root, policy,
    sha: (path) => capture(path).checksum,
    text: (path) => capture(path).bytes.toString("utf8"),
    json: (path) => JSON.parse(capture(path).bytes.toString("utf8")),
    digest: () => manifestSha256([...entries.values()]),
  }
}

export function readCorpusInputs(root, files = evidenceFiles(root)) {
  const inventory = sessionFile(root, CORPUS)
  if (!inventory) return null
  const corpus = files.json(inventory)
  requireThat(Array.isArray(corpus), "lane_evidence_invalid", "Expected a corpus inventory array")
  const inputs = new Map()
  for (const item of corpus) {
    const file = sessionFile(root, item?.path)
    if (!file || !text(item.origin) || !hash(item.sha256)) continue
    if (/(?:^|[/\\])(?:deliverables?|reports?)(?:[/\\])|summary|synthesis|(?:^|[/\\])report\./iu.test(item.path)) continue
    if (files.sha(file) === item.sha256) inputs.set(file, item.sha256)
  }
  return inputs
}

export function noUploadActivity(ledger) {
  return Array.isArray(ledger.sources) && ledger.sources.length === 0 &&
    Array.isArray(ledger.events) && ledger.events.every((event) =>
      text(event?.op) && event.op !== "studio" && (event.op !== "ingest" || event.state === "skipped"))
}

function groundedRun(files, report, ledger) {
  const { root } = files
  if (!ledger) return new Map()
  const inputs = readCorpusInputs(root, files) ?? new Map()
  inputs.delete(resolve(report))
  requireThat(Array.isArray(ledger?.sources) && Array.isArray(ledger?.queries),
    "lane_evidence_invalid", "Expected a lane ledger with sources and queries")
  const uploaded = new Map()
  for (const row of ledger.sources) {
    if (row?.upload_state !== "uploaded" || row.upload_exit !== 0 || row.scan_verdict !== "allow" ||
        !text(row.notebook_id) || row.notebook_id !== ledger.notebook?.id ||
        !text(row.remote_source_id) || row.remote_source_id !== row.source_id || !snapshotId(row.snapshot_id) ||
        !hash(row.uploaded_snapshot_sha256) || !text(row.origin_path)) continue
    const file = sessionFile(root, row.origin_path)
    const original = inputs.get(file)
    const snapshot = sessionFile(root, `sources/${row.snapshot_id}/raw.bin`)
    const originalMatches = row.content_scan === "full" ? original === row.uploaded_snapshot_sha256 :
      row.content_scan === "extracted" && row.extractor === "pdftotext@4.00"
    if (original && original === row.origin_sha256 && originalMatches && snapshot &&
        files.sha(snapshot) === row.uploaded_snapshot_sha256) {
      uploaded.set(row.remote_source_id, { id: row.snapshot_id, path: snapshot, sha256: row.uploaded_snapshot_sha256 })
    }
  }
  const queries = new Map()
  const queryOnly = noUploadActivity(ledger) && ledger.probe?.state === "authenticated" &&
    ledger.probe.remote_disabled !== true && text(ledger.notebook?.id)
  for (const query of ledger.queries) {
    if (query?.state !== "ok" || query.exit_status !== 0 || !queryId(query.id) ||
        !text(query.question) || !text(query.conversation_id) || !snapshotId(query.snapshot_id) ||
        !hash(query.snapshot_sha256) || !Array.isArray(query.source_ids)) continue
    const existing = query.source_ids.length === 0
    if (existing && !queryOnly) continue
    const bindings = query.source_ids.map((id) => uploaded.get(id))
    if (!bindings.every((source) => source && Number(source.id.slice(1)) < Number(query.snapshot_id.slice(1)))) continue
    const raw = sessionFile(root, `sources/${query.snapshot_id}/raw.bin`)
    const record = sessionFile(root, `sources/${query.snapshot_id}/command.json`)
    if (!raw || !record || files.sha(raw) !== query.snapshot_sha256) continue
    const command = files.json(record)
    const expected = ["notebook", "query", ledger.notebook.id, query.question, "--json"]
    if (!existing) expected.push("--source-ids", query.source_ids.join(","))
    if (command?.exit_status !== 0 || command.stdout_sha256 !== query.snapshot_sha256 ||
        !Array.isArray(command.argv) || command.argv.length <= expected.length ||
        !command.argv.slice(-expected.length).every((arg, index) => arg === expected[index])) continue
    const result = files.json(raw)
    const nodes = [result, result?.value, result?.result, result?.data]
    const answers = nodes.map((node, index) => index && text(node) ? node : node?.answer).filter(text)
    if (answers.length !== 1 || !nodes.some((node) =>
      (node?.conversation_id ?? node?.conversationId) === query.conversation_id)) continue
    let sourceList = null
    if (existing) {
      const listPath = sessionFile(root, `sources/${query.snapshot_id}/existing-sources.json`)
      if (!listPath || files.sha(listPath) !== query.existing_sources_sha256) continue
      sourceList = files.json(listPath)
      const listArgv = ["source", "list", ledger.notebook.id, "--json"]
      if (sourceList?.exit_status !== 0 || !hash(sourceList.stdout_sha256) ||
          !Number.isSafeInteger(sourceList.source_count) || sourceList.source_count < 1 ||
          !Array.isArray(sourceList.argv) || sourceList.argv.length <= listArgv.length ||
          !sourceList.argv.slice(-listArgv.length).every((arg, index) => arg === listArgv[index]) ||
          JSON.stringify(sourceList.argv.slice(0, -listArgv.length)) !==
            JSON.stringify(command.argv.slice(0, -expected.length))) continue
    }
    requireThat(!queries.has(query.id), "lane_evidence_invalid", `Duplicate grounded query: ${query.id}`)
    queries.set(query.id, {
      research_id: query.research_id, research_pin_sha256: query.research_pin_sha256,
      answer: normalize(answers[0]), sources: new Map(bindings.map((source) => [source.id, source])),
      ...(existing ? { existing: { notebook: ledger.notebook.id, sourceCount: sourceList.source_count,
        queryReceipt: query.snapshot_id } } : {}),
      pin: [query.id, query.snapshot_id, query.snapshot_sha256, query.conversation_id, ledger.notebook.id,
        command.argv, existing ? query.existing_sources_sha256 : bindings.map((source) => [source.id, source.sha256])],
    })
  }
  return queries
}

// Research imports are a separate grounding layer: no original-corpus upload, no
// notebook query receipt. Only a completed, count-confirmed import with an intact
// on-disk receipt qualifies, and its pin feeds the preparation/check digest.
export function importedResearch(root, ledger, files = evidenceFiles(root)) {
  const rows = Array.isArray(ledger?.research) ? ledger.research : []
  for (const row of [...rows].reverse()) {
    if (row?.state !== "imported" || row.import_confirmed !== true) continue
    if (!text(row.id) || !text(row.task_id) || !text(row.notebook_id) ||
        row.notebook_id !== ledger.notebook?.id || row.profile_side_effects === true) continue
    if (!text(row.import_receipt) ||
        /^research\/(R[1-9]\d*)\/import-[1-9]\d*\.json$/u.exec(row.import_receipt)?.[1] !== row.id) continue
    if (files.policy === POLICY && (row.mode !== "deep" || row.source !== "web")) continue
    if (!Number.isSafeInteger(row.imported_count) || row.imported_count < 1) continue
    const receipt = sessionFile(root, row.import_receipt)
    if (!receipt || !hash(row.import_receipt_sha256) || files.sha(receipt) !== row.import_receipt_sha256) continue
    const record = files.json(receipt)
    if (record?.task_id !== row.task_id || record.notebook_id !== row.notebook_id ||
        (record.confirmed_count ?? record.imported_count) !== row.imported_count ||
        (record.exit_status !== undefined && record.exit_status !== 0) || record.timed_out || record.spawn_error) continue
    const pin = [row.id, row.task_id, row.notebook_id, row.imported_count, row.import_receipt_sha256]
    return {
      id: row.id,
      task_id: row.task_id,
      notebook: row.notebook_id,
      imported: row.imported_count,
      sources_found: Number.isSafeInteger(row.sources_found) ? row.sources_found : null,
      pinSha256: digest(pin),
    }
  }
  return null
}

// Owner-approved post-import exception. These roots are part of the managed
// overlay, never taken from arguments, environment or a session receipt.
const CORPUS_PINS = Object.freeze({
  recovery: "fc063602d42d3fe05e75aaef1e46aa25c8866c2b3a12a2166c5a179d0874f585",
  start: "2c3cf1f318566b01ac72a84f2f4bbd92a06a3b0758eabab492de4f08404fc94d",
  pair: "5b67266ffcb02afe63c4b8ff433a953c2cd7d9341b6eafde19041b316ed2e12b",
  list: "4539befb5673f66f65359834ab21275c47f33a4acd78fc59f92a53891beb66e2",
})
export const REATTACHMENT = "notebooklm-reattachment.json"
const bindingFile = "notebooklm-notebook.json"
const archiveFile = "notebooklm-archives.json"
const agentDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../..")
const claimBase = join(agentDir, `.nlm-reattach-${CORPUS_PINS.recovery}`)
const present = (path) => !!lstatSync(path, { throwIfNoEntry: false })
const requireCorpus = (condition) => requireThat(condition, "reattachment_invalid", "Unverified post-import reattachment")

function pinnedInput(directory, name, expected) {
  const path = join(directory, name)
  const stat = lstatSync(path, { throwIfNoEntry: false })
  requireCorpus(stat?.isFile() && stat.nlink === 1 && stat.size <= 1024 * 1024 && realpathSync.native(path) === path)
  const bytes = readFileSync(path)
  requireCorpus(sha256(bytes) === expected)
  return JSON.parse(bytes)
}

export function approvedCorpus(directory) {
  requireCorpus(typeof directory === "string" && /^[A-Za-z]:[\\/]/.test(directory) &&
    realpathSync.native(directory) === directory)
  const history = pinnedInput(directory, "task-5-recovery.json", CORPUS_PINS.recovery)
  const pair = pinnedInput(directory, "task-5-pair.json", CORPUS_PINS.pair)
  requireCorpus(/^[\w-]+\.json$/.test(pair.input_receipt))
  const start = pinnedInput(directory, pair.input_receipt, CORPUS_PINS.start)
  const { research: row, query, restore, prepare, receipts, probe } = history
  requireCorpus(history.start_sha256 === CORPUS_PINS.start && history.pair_sha256 === CORPUS_PINS.pair &&
    pair.input_receipt_sha256 === CORPUS_PINS.start && pair.verdict === "STRUCTURAL_PAIR_CONFIRMED" &&
    start.accepted === true && start.research.start_exit === 0 && start.research.import_confirmed === false &&
    start.notebook_id === pair.notebook_id && start.research.notebook_id === pair.notebook_id &&
    start.task_id === pair.report_id && start.research.task_id === pair.report_id && pair.task_id !== pair.report_id &&
    pair.mode === "deep" && pair.source === "web" && pair.completed === true && pair.matching_count === 1 &&
    pair.report_record_count === 1 && pair.match_occurrences === 1 && pair.field_path === "task_data[1][5][0]")
  requireCorpus(history.nlm_version === "0.16.9" && history.verdict === "BLOCKED_AFTER_PREPARE" &&
    history.ok === false && history.failed_at === "review" && history.auto_import === false &&
    history.new_creates === 0 && history.new_starts === 0 && history.import_invocations === 1 &&
    history.import_claim === true && history.source_add_attempts === 0 &&
    ["check_report", "archive", "archive_retry", "recheck_after_archive"].every((key) => history[key] === null) &&
    ["probe", "restore", "import", "query", "prepare"].every((key) => history.exit[key] === 0) &&
    probe.state === "authenticated" && probe.auth === "authenticated" && probe.auth_exit === 0 &&
    probe.profile_side_effects === false && probe.remote_disabled === false && probe.skip_reason === null &&
    restore.same_tuple === true && restore.binding_verified === true && restore.completed === true &&
    restore.sources_found === 43 && restore.identity_sha256 === row.identity_sha256)
  requireCorpus(row.id === start.research.id && row.mode === "deep" && row.source === "web" &&
    row.state === "imported" && row.last_status === "completed" && row.status_checks === 2 && row.sources_found === 43 &&
    row.import_confirmed === true && row.import_exit === 0 && row.import_confirm_method === "source_list_delta" &&
    row.source_count_before === 0 && row.source_count_after === 42 && row.imported_count === 42 &&
    history.attached_count === 42 && history.returned_count === 41 && row.profile_side_effects === false)
  requireCorpus(Array.isArray(receipts) && receipts.length === 6 && new Set(receipts.map((r) => r.file)).size === 6 &&
    receipts.every((r) => hash(r.sha256) && (r.file === "resume.json" ||
      (r.exit_status === 0 && r.timed_out === false && hash(r.stdout_sha256)))))
  const byName = Object.fromEntries(receipts.map((r) => [r.file, r]))
  const imported = byName["import-1.json"]
  const before = byName["sources-before.json"]
  const after = byName["sources-after-1.json"]
  requireCorpus(byName["resume.json"]?.sha256 === row.identity_sha256 &&
    imported?.sha256 === row.import_receipt_sha256 && imported.imported_count === 41 && imported.confirmed_count === 42 &&
    before?.source_count === 0 && before.stdout_sha256 === sha256("[]\r\n") &&
    after?.source_count === 42 && after.stdout_sha256 === CORPUS_PINS.list &&
    ["status-1.json", "status-2.json"].every((key) =>
      byName[key]?.status === "completed" && byName[key].sources_found === 43))
  const pin = digest([row.id, pair.task_id, pair.notebook_id, row.imported_count, row.import_receipt_sha256])
  requireCorpus(query.research_pin_sha256 === pin && query.pin_verified === true && query.conversation_verified === true &&
    query.state === "ok" && query.exit_status === 0 && query.source_count === 42 &&
    [query.existing_sources_sha256, query.snapshot_sha256, query.conversation_sha256, prepare.groundingSha256].every(hash) &&
    prepare.ok === true && prepare.state === "query_only" && prepare.policy === POLICY && prepare.imported === 42)
  return {
    kind: "post-import-reattachment-v1", directory, pins: CORPUS_PINS, finished_at: history.finished_at,
    proof: { start_path: join(directory, pair.input_receipt), pair_path: join(directory, "task-5-pair.json"),
      start_sha256: CORPUS_PINS.start, pair_sha256: CORPUS_PINS.pair },
    notebook: pair.notebook_id, task_id: pair.task_id, report_id: pair.report_id, query: pair.query,
    id: row.id, imported: row.imported_count, pinSha256: pin, historical_import_sha256: row.import_receipt_sha256,
    historical_query_sha256: query.snapshot_sha256, historical_grounding_sha256: prepare.groundingSha256,
  }
}

// Stable agent-level claims survive a session reset and managed skill swaps.
// Only the lane writes them. Verification reads exact bytes, never creates state.
export function corpusClaimPath(step) {
  requireCorpus(["query", "queried", "archive", "archived"].includes(step))
  return `${claimBase}.${step}`
}

function claimMatches(step, value) {
  const path = corpusClaimPath(step)
  const stat = lstatSync(path, { throwIfNoEntry: false })
  return stat?.isFile() && stat.nlink === 1 && readFileSync(path, "utf8") === JSON.stringify(value)
}

export function corpusScope(root, ledger, requestedNotebook) {
  if (present(join(root, REATTACHMENT)) || ledger?.reattachment_sha256 !== undefined) return true
  const path = corpusClaimPath("query")
  if (!present(path)) return false
  const claim = readJson(path)
  return (existsSync(root) && claim.session === sha256(realpathSync(root))) ||
    (text(requestedNotebook) && present(corpusClaimPath("archive")) && claim.notebook === sha256(requestedNotebook)) ||
    (text(ledger?.notebook?.id) && claim.notebook === sha256(ledger.notebook.id))
}

export function corpusAttempt(root, ledger, corpus) {
  return { session: sha256(realpathSync(root)), notebook: sha256(corpus.notebook),
    authority: digest([corpus, ledger.probe, ledger.auth, ledger.notebook]) }
}

export function corpusQuerySeal(root, ledger, files = evidenceFiles(root)) {
  const paths = [REATTACHMENT, bindingFile, ...["raw.bin", "text.txt", "command.json", "existing-sources.json", "meta.json"]
    .map((name) => `sources/S1/${name}`)]
  const hashes = paths.map((name) => {
    const path = sessionFile(root, name)
    requireCorpus(path && lstatSync(path).nlink === 1)
    return files.sha(path)
  })
  return digest([hashes, ledger.queries, ledger.reattachment_sha256])
}

export function corpusArchiveSeal(root, confirmed = false) {
  return digest([realpathSync(root), sha256(readFileSync(join(root, PASS))),
    ...(confirmed ? [sha256(readFileSync(join(root, archiveFile)))] : [])])
}

export function confirmedCorpusArchive(root) {
  return claimMatches("archive", corpusArchiveSeal(root)) && claimMatches("archived", corpusArchiveSeal(root, true))
}

function reattachedResearch(files, ledger) {
  const { root } = files
  const path = sessionFile(root, REATTACHMENT)
  requireCorpus(files.policy === POLICY && path && files.sha(path) === ledger?.reattachment_sha256 &&
    !present(join(root, SKIP)) && !present(join(root, CORPUS)) && !present(join(root, "research")) &&
    noUploadActivity(ledger) && ledger.research?.length === 0 && ledger.queries?.length === 1)
  const attestation = files.json(path)
  const history = approvedCorpus(attestation.directory)
  requireCorpus(isDeepStrictEqual(attestation, history) && claimMatches("query", corpusAttempt(root, ledger, history)) &&
    claimMatches("queried", corpusQuerySeal(root, ledger, files)) && ledger.notebook.id === history.notebook &&
    ledger.probe.notebook_id === history.notebook && ledger.auth.state === "authenticated" &&
    ledger.probe.profile_side_effects === false && ledger.probe.remote_disabled === false &&
    files.json(sessionFile(root, bindingFile)).id === history.notebook)
  const list = files.json(sessionFile(root, "sources/S1/existing-sources.json"))
  const [query] = ledger.queries
  requireCorpus(list.stdout_sha256 === CORPUS_PINS.list && list.source_count === history.imported &&
    query.snapshot_id === "S1" && query.snapshot_sha256 !== history.historical_query_sha256 &&
    query.research_pin_sha256 === history.pinSha256 && query.research_id === history.id)
  return history
}

function skipped(files) {
  const skipPath = sessionFile(files.root, SKIP)
  if (skipPath) {
    const skip = files.json(skipPath)
    if (SKIP_REASONS.has(skip?.reason) && text(skip.detail) && !/[\r\n]/.test(skip.detail)) {
      return {
        state: "skipped",
        reason: skip.reason,
        detail: skip.detail,
        skipSha256: files.sha(skipPath),
        sources: 0,
      }
    }
  }
}

function disposition(files, report, checking = false) {
  const { root, policy } = files
  const strict = policy === POLICY
  const fallback = strict && skipped(files)
  const ledgerPath = sessionFile(root, LEDGER)
  let ledger = null
  if (ledgerPath) {
    try {
      ledger = readJson(ledgerPath)
    } catch (error) {
      if (!fallback || !(error instanceof SyntaxError) || corpusScope(root, null)) throw error
    }
  }
  const attached = corpusScope(root, ledger)
  if (!attached && fallback) return { state: { ...fallback, policy }, queries: new Map() }
  const research = attached ? reattachedResearch(files, ledger) : importedResearch(root, ledger, files)
  const all = groundedRun(files, report, ledger)
  const queries = strict ? new Map([...all].filter(([, query]) =>
    research && query.existing?.notebook === research.notebook && query.research_id === research.id &&
    query.research_pin_sha256 === research.pinSha256)) : all
  const rows = [...queries.values()]
  const latest = rows.at(-1)
  if (latest) {
    const queryDigest = digest(rows.map((query) => query.pin))
    const combined = strict ? { policy, research: research.id, task_id: research.task_id, imported: research.imported,
      ...(attached ? { recovery_sha256: CORPUS_PINS.recovery } : {}),
      groundingSha256: digest([policy, research.pinSha256, queryDigest, ...(attached ? [ledger.reattachment_sha256] : [])]) } :
      { groundingSha256: queryDigest }
    const state = latest.existing ?
      { state: "query_only", ...combined, queries: rows.length, ...latest.existing, uploads: 0 } :
      { state: "grounded", ...combined, queries: rows.length,
        sources: new Set(rows.flatMap((query) => [...query.sources.keys()])).size }
    return { state, queries, ledger }
  }
  if (!strict) {
    const state = research ? { state: "research_imported", groundingSha256: research.pinSha256, research: research.id,
      task_id: research.task_id, notebook: research.notebook, imported: research.imported,
      sources_found: research.sources_found, uploads: 0 } : skipped(files)
    if (state) return { state, queries, ledger }
  }
  throw new GateError(strict && checking ? "lane_receipt_changed" : "grounding_missing",
    strict ? "Need a confirmed deep web import and matching post-import query or an explicit skip" :
      "Need an original-upload-bound query or a managed existing-source query receipt with no uploads")
}

// A source is NotebookLM-derived only when it points at the lane's own receipt
// layer. A legitimate reference to the lane's documentation (for example
// references/notebooklm-lane.md) is not a snapshot and stays admissible.
function notebookDerived(source, meta) {
  const locator = normalize(String(source.locator ?? "")).replace(/\\/g, "/")
  if (/(?:^|\/)sources\/S\d+(?:\/|$)/i.test(locator)) return true
  if (/(?:^|\/)research\/R\d+(?:\/|$)/i.test(locator)) return true
  if (/(?:^|\/)notebooklm-lane\.json$/i.test(locator)) return true
  if (/^notebooklm(?:\s|[-_]|$)/i.test(normalize(String(source.group ?? "")))) return true
  if (/^(?:extractor:notebooklm-lane|tool:source-snapshot)/i.test(String(meta.extractor ?? ""))) return true
  return false
}

function snapshotEvidence(files, source) {
  const { root } = files
  const prefix = `sources/${source.id}`
  const metadata = sessionFile(root, `${prefix}/meta.json`)
  const raw = sessionFile(root, `${prefix}/raw.bin`)
  const document = sessionFile(root, `${prefix}/text.txt`)
  if (!metadata || !document) return null
  const meta = files.json(metadata)
  if (meta?.source_id !== source.id || !hash(meta.sha256) ||
      (source.grade === "A" && meta.provenance !== "primary") ||
      notebookDerived(source, meta) ||
      (meta.kind === "command" && meta.provenance === "secondary")) return null
  const captured = raw ?? (meta.kind === "converted-only" ? document : null)
  if (!captured || files.sha(captured) !== meta.sha256 ||
      (meta.text_sha256 !== undefined && files.sha(document) !== meta.text_sha256)) return null
  return { source: document, sha256: meta.sha256, text: files.text(document) }
}

function independent(items) {
  const normalized = items.map((item) => [normalize(item.locator).toLowerCase(),
    normalize(item.group).toLowerCase(), item.evidence.sha256])
  return normalized.some((item, index) =>
    normalized.slice(index + 1).some((other) => item.every((value, key) => value !== other[key])))
}

// CommonMark 4.7: consume only complete definitions at a block boundary.
// A malformed title on the next line is prose, not part of the definition.
function referenceEnd(lines, start, first) {
  const prefix = lines[start].slice(0, -first.length)
  const quotes = prefix.match(/>/gu)?.length ?? 0
  const continuation = (index) => {
    let rest = (lines[index] ?? "").trimStart()
    for (let i = 0; i < quotes && rest.startsWith(">"); i++) rest = rest.slice(1).trimStart()
    return rest
  }
  let end = start
  let label = first.slice(1)
  while (label.length <= 2 * 999 && !/[\[\]]/u.test(label.replace(/\\./gu, ""))) {
    const next = continuation(++end)
    if (!next) return null
    label += `\n${next}`
  }
  const match = /^((?:\\[^\n]|[^\[\]\\])+)\]:[ \t]*(.*)$/u.exec(label)
  if (!match || !match[1].trim() || [...match[1]].length > 999) return null
  const target = match[2] || continuation(++end)
  const destination = /^(?:<(?:\\.|[^<>\\])*>|(?!<)[^\x00-\x20\x7f]+)(?=[ \t]|$)/u.exec(target)?.[0]
  if (!destination) return null
  if (!destination.startsWith("<")) {
    let depth = 0
    for (const token of destination.match(/\\.|./gu)) {
      if (token === "(") depth++
      if (token === ")" && --depth < 0) return null
    }
    if (depth) return null
  }
  const tail = target.slice(destination.length).trimStart()
  const fallback = tail ? null : end
  const title = tail || continuation(++end)
  const close = title[0] === "(" ? ")" : title[0]
  if (!/^["'(]/u.test(title)) return fallback
  let body = title.slice(1)
  for (;;) {
    for (let i = 0; i < body.length; i++) {
      if (body[i] === "\\") i++
      else if (body[i] === close) return body.slice(i + 1).trim() ? fallback : end
      else if (close === ")" && body[i] === "(") return fallback
    }
    body = continuation(++end)
    if (!body) return fallback
  }
}

function* visibleLines(markdown) {
  let fence = null
  let inComment = false
  let blockStart = true
  const lines = markdown.split(/\r\n?|\n/u)
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    if (!inComment) {
      const delimiter = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/u)
      if (delimiter) {
        if (fence === null) fence = delimiter[1]
        else if (delimiter[1][0] === fence[0] && delimiter[1].length >= fence.length && !delimiter[2].trim()) fence = null
        blockStart = true
        continue
      }
      if (fence !== null) continue
      if (/^(?: {4}|\t)/u.test(line)) {
        if (!line.trim()) blockStart = true
        continue
      }
      const content = line.replace(/^ {0,3}(?:(?:>[ \t]?|(?:[-+*]|\d{1,9}[.)])[ \t]+) {0,3})*/u, "")
      if ((blockStart || content !== line.trimStart()) && content.startsWith("[")) {
        const end = referenceEnd(lines, index, content)
        if (end !== null) {
          index = end
          blockStart = true
          continue
        }
      }
    }
    let visible = ""
    let rest = line
    while (rest) {
      const marker = inComment ? "-->" : "<!--"
      const offset = rest.indexOf(marker)
      if (offset === -1) {
        if (!inComment) visible += rest
        break
      }
      if (!inComment) visible += rest.slice(0, offset)
      rest = rest.slice(offset + marker.length)
      inComment = !inComment
    }
    blockStart = !visible.trim() || /^ {0,3}(?:#{1,6}(?:\s|$)|[=-]+\s*$|([*_-])(?:[ \t]*\1){2,}\s*$)/u.test(visible)
    yield visible
  }
}

const withoutCode = (line) => line.replace(/(`+)(.*?)\1/gu, "")

function checkSourceFloor(markdown, registered) {
  const ids = new Set()
  for (const line of visibleLines(markdown)) {
    // Report authors also render citation clusters as literal inline labels.
    const citations = line.replace(/(`+)(.*?)\1/gu, (_, _fence, body) =>
      /^(?:\[[A-Z]0*[1-9]\d*\]\s*)+$/u.test(body.trim()) ? body : "")
    for (const [, number] of citations.matchAll(/(?<!\\)\[S0*([1-9]\d*)\]/gu)) {
      const id = `S${number}`
      if (!registered || registered.has(id)) ids.add(id)
    }
  }
  requireThat(ids.size >= MIN_REPORT_SOURCES, "report_sources_insufficient",
    `Found ${ids.size} distinct [S#] source IDs; need at least ${MIN_REPORT_SOURCES}.`)
  return ids.size
}

function supportingSources(claim) {
  if (claim.citations === undefined) return new Set(claim.sources)
  requireThat(Array.isArray(claim.citations), "citation_grade_invalid", `${claim.id}: citations must be an array`)
  const assessed = new Map()
  for (const entry of claim.citations) {
    requireThat(claim.sources.includes(entry?.source) && !assessed.has(entry.source) &&
      typeof entry.pointer_valid === "boolean" && SUPPORT_GRADES.has(entry.support),
    "citation_grade_invalid", `${claim.id}: each citation needs a unique listed source, boolean pointer_valid and support grade`)
    assessed.set(entry.source, entry)
  }
  requireThat(claim.sources.every((id) => assessed.has(id)), "citation_grade_invalid",
    `${claim.id}: assess every listed source when using citations`)
  return new Set([...assessed.values()].filter((entry) => entry.pointer_valid && entry.support === "supports")
    .map((entry) => entry.source))
}

function checkDepth(files, { markdown, depth }, { queries, state }) {
  const skipReason = state.reason
  requireThat(Array.isArray(depth?.sources) && Array.isArray(depth.sections) && Array.isArray(depth.claims),
    "depth_invalid", "Expected sources, sections and claims arrays")
  const sources = new Map()
  for (const item of depth.sources) {
    requireThat(snapshotId(item?.id) && !sources.has(item.id) && text(item.locator) && text(item.group) &&
      ["A", "B", "C"].includes(item.grade), "source_grade_invalid", "Each source needs a unique S<n>, locator, group and A/B/C grade")
    requireThat(item.t_grade === undefined || T_GRADES.has(item.t_grade), "source_grade_invalid",
      `${item.id}: t_grade must be T0-T4 when declared`)
    const evidence = item.grade === "C" ? null : snapshotEvidence(files, item)
    const admission = evidence ? admissionOf(files, item, evidence) : null
    // A browser-verified web source is evidenced by the rendered receipt, not by
    // the static shell it was first fetched as.
    const finalEvidence = admission?.spaFlagged ? null
      : admission?.browserVerified ? {
        source: admission.receipt,
        sha256: files.sha(admission.receipt),
        text: files.text(admission.receipt),
        browser: true,
      }
      : evidence
    sources.set(item.id, {
      ...item,
      evidence: finalEvidence,
      ...(admission?.browserVerified ? { browserVerified: true } : {}),
    })
  }
  const claims = new Map()
  for (const claim of depth.claims) {
    requireThat(claimId(claim?.id) && !claims.has(claim.id) && text(claim.reproduce) &&
      !/[\r\n]|^<.*>$/u.test(claim.reproduce.trim()) &&
      Array.isArray(claim.sources) && claim.sources.every((id) => sources.has(id)),
    "claim_receipt_invalid", "Each claim needs a unique C<n>, known sources and a reproduction command")
    const supporting = supportingSources(claim)
    const eligible = [...supporting].map((id) => sources.get(id)).filter((item) =>
      item.evidence && (files.policy !== POLICY || PRIMARY_T_GRADES.has(item.t_grade)))
    if (claim.status === "verified") {
      requireThat(independent(eligible), "claim_sources_insufficient",
        `${claim.id} needs two independently originated A/B snapshots with different bytes and locators`)
    } else {
      requireThat(claim.status === "unverified" && text(claim.reason), "unverified_reason_missing",
        `${claim.id} needs an unverified reason`)
    }
    requireThat(claim.notebooklm === undefined ||
      (claim.status === "verified" && Array.isArray(claim.notebooklm)),
    "notebook_citation_invalid", `${claim.id}: only verified claims can carry notebook provenance`)
    claims.set(claim.id, { ...claim, eligible })
  }
  const actualSections = new Map()
  let current = null
  let notebookCitations = 0
  let skipDisclosed = false
  for (const line of visibleLines(markdown)) {
    const heading = line.match(/^ {0,3}##[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/u)
    if (heading) {
      current = BIBLIOGRAPHY.has(heading[1]) ? null : new Map()
      if (current !== null) {
        requireThat(!actualSections.has(heading[1]), "section_duplicate", heading[1])
        actualSections.set(heading[1], current)
      }
    }
    const inline = withoutCode(line)
    if (skipReason && (line.trim() === `skipped: ${skipReason}` || inline.includes(`skipped: ${skipReason}`))) {
      skipDisclosed = true
    }
    const tags = [...inline.matchAll(/(?<!\\)\[(C[1-9]\d*)\](?:\s*\[(미검증|UNVERIFIED)\])?/gu)]
    const traces = [...inline.matchAll(/(?<!\\)\[(NLM:[^\]\r\n]*)\]/gu)].map((tag) => tag[1])
    requireThat(traces.length === 0 || tags.length === 1, "notebook_citation_invalid",
      "Each notebook citation must appear with exactly one verified claim")
    for (const match of tags) {
      requireThat(current !== null && claims.has(match[1]), "report_claim_unregistered", match[1])
      const claim = claims.get(match[1])
      const unverified = claim.status === "unverified"
      requireThat(unverified === Boolean(match[2]), "claim_label_mismatch", match[1])
      const ids = new Set([...inline.matchAll(/(?<!\\)\[(?:S|Source\s+)([1-9]\d*)\]/gu)].map((tag) => `S${tag[1]}`))
      const cited = claim.eligible.filter((source) => ids.has(source.id))
      if (!unverified) {
        requireNumericGrounding(claim, cited, numericTokens(inline))
        requireThat(independent(cited), "claim_citations_insufficient",
          `${claim.id}: cite both independent sources on the claim line`)
      }
      current.set(match[1], unverified ? [] : cited)
      for (const trace of traces) {
        const ref = claim.notebooklm?.find((entry) =>
          entry && `NLM:${entry.query}:${entry.upload}:L${entry.line}` === trace)
        const query = queries.get(ref?.query)
        const upload = query?.sources.get(ref?.upload)
        const original = cited.find((source) => source.id === ref?.source && source.grade === "A")
        requireThat(upload && original && Number.isSafeInteger(ref.line) && ref.line > 0 && text(ref.quote) &&
          !/[\r\n]/u.test(ref.quote),
        "notebook_citation_invalid", `${claim.id}: ${trace} needs a query, upload line, exact quote and cited primary source`)
        const quote = normalize(ref.quote)
        const sourceLine = files.text(upload.path).split(/\r?\n/u)[ref.line - 1]
        requireThat(sourceLine && [...SENTENCES.segment(sourceLine)].some(({ segment }) => normalize(segment) === quote) &&
          query.answer.includes(quote) &&
          normalize(original.evidence.text).includes(quote) && normalize(inline).includes(quote),
        "notebook_citation_invalid", `${claim.id}: quoted sentence must match the answer, upload line, primary source and report`)
        notebookCitations++
      }
    }
  }
  requireThat(actualSections.size > 0 && actualSections.size === depth.sections.length && claims.size > 0,
    "section_coverage_missing", "Every substantive section must have an independent review receipt")
  const seen = new Set()
  for (const section of depth.sections) {
    const actual = actualSections.get(section?.heading)
    const receipt = sessionFile(files.root, section?.receipt)
    requireThat(actual && text(section.author) && text(section.verifier) &&
      section.author.trim().toLowerCase() !== section.verifier.trim().toLowerCase() && receipt &&
      Array.isArray(section.claims) && section.claims.length === actual.size &&
      new Set(section.claims).size === actual.size && section.claims.every((id) => actual.has(id)),
    "section_review_missing", `Independent review or claim binding missing: ${section?.heading ?? "unnamed section"}`)
    requireThat(independent([...new Set([...actual.values()].flat())]), "section_sources_insufficient",
      `${section.heading}: cite at least two independent A/B sources`)
    const review = files.text(receipt)
    requireThat(text(review) && section.claims.every((id) => new RegExp(`\\b${id}\\b`, "u").test(review)),
      "section_receipt_invalid", section.heading)
    for (const id of section.claims) seen.add(id)
    actualSections.delete(section.heading)
  }
  requireThat(seen.size === claims.size, "claim_coverage_missing", "Some claim receipts are not tied to report sections")
  requireThat(![...queries.values()].some((query) => query.sources.size > 0) || notebookCitations > 0, "notebook_citation_missing",
    "At least one verified report claim must cite a sentence found by an admitted NotebookLM query")
  requireThat(!skipReason || skipDisclosed, "skip_label_missing", "Disclose the skip in visible report text")
  return { sections: depth.sections.length, claims: seen.size, notebookCitations,
    distinctReportSources: checkSourceFloor(markdown, sources) }
}

const USAGE = "check-worker PROMPT_FILE | prepare-report SESSION_DIR REPORT [--policy deep-web-v2] | check-report SESSION_DIR REPORT [--policy deep-web-v2] | check-sources REPORT | source-shape FILE"

export function canonicalReportPath(rawPath, { mustExist }) {
  const path = resolve(rawPath)
  return toPosix(mustExist ? realpathSync(path) : join(realpathSync(dirname(path)), basename(path)))
}

function reportArgs(args) {
  const positional = []
  let policy
  let valid = true
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (!arg.startsWith("-")) positional.push(arg)
    else if (arg === "--policy" || arg.startsWith("--policy=")) {
      if (policy !== undefined || positional.length === 1) valid = false
      policy = arg === "--policy" ? args[++i] : arg.slice("--policy=".length)
      if (policy !== POLICY) valid = false
    } else valid = false
  }
  const [first, report] = positional
  requireThat(first && report && positional.length === 2 && (valid || existsSync(first)), "usage", USAGE)
  return { first, report, policy, valid }
}

function verifyInputs(root, rawReport, policy) {
  const ready = sessionFile(root, READY)
  requireThat(ready, "report_preparation_missing", "No managed preparation receipt for this report")
  const readyBytes = readFileSync(ready)
  const prepared = JSON.parse(readyBytes.toString("utf8"))
  requireThat((prepared?.policy === undefined || prepared.policy === POLICY) &&
    (policy === undefined || policy === prepared?.policy), "policy_mismatch", "Policy differs from preparation")
  const report = canonicalReportPath(rawReport, { mustExist: true })
  requireThat(text(prepared?.report) && relative(prepared.report, report) === "" &&
    lstatSync(ready).mtimeMs <= lstatSync(report).mtimeMs,
    "report_order_invalid", "Report needs a prior preparation receipt for this exact path")
  const files = evidenceFiles(root, prepared.policy)
  const grounding = disposition(files, report, true)
  const { state, ledger } = grounding
  requireThat(Object.entries(state).every(([key, value]) => prepared[key] === value),
    "lane_receipt_changed", "Grounding or skip receipt changed after report preparation")
  const reportBytes = readFileSync(report)
  const depthBytes = readFileSync(resolve(root, "research-depth.json"))
  const counts = checkDepth(files, {
    markdown: reportBytes.toString("utf8"), depth: JSON.parse(depthBytes.toString("utf8")),
  }, grounding)
  const output = { ok: true, gate: "check-report", ...state, ...counts }
  const receipt = {
    schema: 2, gate: output.gate, ok: true, verdict: "PASS", policy: prepared.policy ?? null, report,
    ...(state.recovery_sha256 ? { recovery_sha256: state.recovery_sha256 } : {}),
    report_sha256: sha256(reportBytes), ready_sha256: sha256(readyBytes), depth_sha256: sha256(depthBytes),
    evidence_sha256: files.digest(), groundingSha256: state.groundingSha256 ?? null,
    notebook_id: state.state === "skipped" ? null : (state.notebook ?? ledger?.notebook?.id ?? null),
    state: state.state, ...counts,
  }
  if (state.recovery_sha256 && present(corpusClaimPath("archived"))) {
    requireCorpus(confirmedCorpusArchive(root) && isDeepStrictEqual(readJson(join(root, PASS)), receipt))
  }
  return { output, receipt }
}

export function verifyReport(root, report, { policy } = {}) {
  return verifyInputs(realpathSync(root), report, policy).receipt
}

function main([op, ...args]) {
  const [first, second] = args
  if (op === "--help" && !first) return { usage: USAGE }
  if (op === "source-shape" && first && !second) {
    return { ok: true, gate: op, ...contentShape(readFileSync(first, "utf8")) }
  }
  if (op === "check-sources" && first && !second) {
    return { ok: true, gate: op, distinctReportSources: checkSourceFloor(readFileSync(first, "utf8")) }
  }
  if (op === "check-worker" && first && !second) {
    const firstLine = readFileSync(first, "utf8").split(/\r?\n/u, 1)[0]
    requireThat(firstLine === "/skill:ulw-research", "worker_skill_missing",
      "Dispatch aborted: the initial prompt must start with /skill:ulw-research")
    return { ok: true, gate: op }
  }
  requireThat(["prepare-report", "check-report"].includes(op), "usage", USAGE)
  const request = reportArgs(args)
  const root = realpathSync(request.first)
  const pass = resolve(root, PASS)
  if (present(corpusClaimPath("archive")) && corpusScope(root, existsSync(join(root, LEDGER)) ? readJson(join(root, LEDGER)) : null)) {
    requireCorpus(request.valid && op === "check-report" && present(corpusClaimPath("archived")))
    return verifyInputs(root, request.report, request.policy).output
  }
  // Invalidate before verification so an interrupted check cannot leave an old PASS.
  if (op === "check-report") rmSync(pass, { force: true })
  requireThat(request.valid, "usage", USAGE)
  if (op === "prepare-report") {
    const report = canonicalReportPath(request.report, { mustExist: false })
    requireThat(!existsSync(report), "report_already_exists", "Run before writing the report")
    const { state } = disposition(evidenceFiles(root, request.policy), report)
    writeFileSync(resolve(root, READY), `${JSON.stringify({ report, ...state }, null, 2)}\n`, { flag: "wx" })
    return { ok: true, gate: op, ...state }
  }
  const { receipt, output } = verifyInputs(root, request.report, request.policy)
  const temporary = `${pass}.${randomUUID()}.tmp`
  try {
    writeFileSync(temporary, `${JSON.stringify(receipt, null, 2)}\n`, { flag: "wx" })
    renameSync(temporary, pass)
  } finally {
    rmSync(temporary, { force: true })
  }
  return output
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    process.stdout.write(`${JSON.stringify(main(process.argv.slice(2)))}\n`)
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ ok: false, code: error instanceof GateError ? error.code : "gate_input_error",
      detail: error instanceof Error ? error.message : "Unknown gate error" })}\n`)
    process.exitCode = 1
  }
}
