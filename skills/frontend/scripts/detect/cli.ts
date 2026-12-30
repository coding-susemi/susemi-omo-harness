#!/usr/bin/env bun
// Thin CLI over the detect SDK (index.ts). Usage:
//   bun cli.ts [--help|-h] [--json] [--reflow] [--auto-theme] [--receipts] [--cases <file.json>] [--config <file.json>] <file-or-dir-or-url>...
// Exit 0 no error or warning findings (or --help), 1 findings that fail the gate, 2 usage or UNMEASURED/render failure (hard gate block).
import { readFileSync } from "node:fs"
import { collectFiles } from "../perfection/collect-files"
import { MeasurementError } from "./render/renderer"
import {
  type CaseConditions,
  type DetectConfig,
  type DetectPageOptions,
  detectFiles,
  detectPage,
  type Finding,
  formatFindingsText,
  hasFailures,
  parseConfig,
  RenderError,
  sortFindings,
} from "./index"

type Args = {
  readonly help: boolean
  readonly json: boolean
  readonly receipts: boolean
  readonly cases?: readonly CaseConditions[]
  readonly reflow: boolean
  readonly autoTheme: boolean
  readonly config: DetectConfig
  readonly targets: readonly string[]
}

const USAGE = `usage: bun cli.ts [--help|-h] [--json] [--reflow] [--auto-theme] [--receipts] [--cases <file.json>] [--config <file.json>] <file-or-dir-or-url>...

Options:
  -h, --help          Show this help message and exit 0
  --json              Emit findings as JSON
  --reflow            Also check 320/375/768/1024/1440px reflow viewports (stress at 320px)
  --auto-theme        Evaluate both light and dark themes across default viewports (when --cases is omitted)
  --receipts          Emit measurement receipts JSON to stderr
  --cases <file>      Explicit CaseConditions[] JSON matrix
  --config <file>     DetectConfig JSON file

Exit codes:
  0  Pass (no error/warning findings) or --help
  1  Gate failed (error or warning findings reported)
  2  Usage error, render failure, or UNMEASURED_GATE_BLOCKED (never exclude from QA gate)
`

function isCase(value: unknown): value is CaseConditions {
  if (typeof value !== "object" || !value) return false
  const dim = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n > 0
  return "width" in value && dim(value.width) && "height" in value && dim(value.height) &&
    "theme" in value && (value.theme === "system" || value.theme === "light" || value.theme === "dark") &&
    "stress" in value && typeof value.stress === "boolean" &&
    "state" in value && typeof value.state === "string" && value.state.trim().length > 0 &&
    Object.keys(value).length === 5
}

function readConfig(path: string): DetectConfig | string {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(path, "utf8"))
  } catch (error) {
    // no-excuse-ok: catch (CLI boundary: an unreadable or malformed config file is a usage error reported as exit 2)
    if (error instanceof Error) return error.message
    throw error
  }
  return parseConfig(raw)
}

function parseArgs(argv: readonly string[]): Args | string {
  let help = false
  let json = false
  let receipts = false
  let cases: readonly CaseConditions[] | undefined
  let reflow = false
  let autoTheme = false
  let config: DetectConfig = {}
  const targets: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? ""
    if (a === "--help" || a === "-h") help = true
    else if (a === "--json") json = true
    else if (a === "--reflow") reflow = true
    else if (a === "--auto-theme") autoTheme = true
    else if (a === "--receipts") receipts = true
    else if (a === "--cases") {
      const path = argv[++i]
      if (!path) return "--cases needs a file"
      try {
        const matrix: unknown = JSON.parse(readFileSync(path, "utf8"))
        if (!Array.isArray(matrix) || !matrix.every(isCase)) return "invalid case matrix"
        cases = matrix
      } catch (error) {
        if (error instanceof Error) return `${path}: ${error.message}`
        throw error
      }
    }
    else if (a === "--config") {
      const path = argv[++i]
      if (!path) return "--config needs a file"
      const parsed = readConfig(path)
      if (typeof parsed === "string") return `${path}: ${parsed}`
      config = parsed
    } else targets.push(a)
  }
  if (help) return { help, json, reflow, autoTheme, receipts, config, targets, ...(cases ? { cases } : {}) }
  return targets.length === 0 ? "no targets" : { help, json, reflow, autoTheme, receipts, config, targets, ...(cases ? { cases } : {}) }
}

async function main(argv: readonly string[]): Promise<number> {
  const args = parseArgs(argv)
  if (typeof args === "string") {
    process.stderr.write(`frontend-detect: ${args}\n${USAGE}`)
    return 2
  }
  if (args.help) {
    process.stdout.write(USAGE)
    return 0
  }
  const urls = args.targets.filter((t) => /^https?:\/\//.test(t))
  const { paths, missing } = collectFiles(args.targets.filter((t) => !urls.includes(t)))
  if (missing.length > 0) {
    process.stderr.write(`frontend-detect: cannot read ${missing.join(", ")}\n`)
    return 2
  }
  const options: DetectPageOptions = {
    config: args.config,
    reflow: args.reflow,
    autoTheme: args.autoTheme,
    ...(args.cases ? { cases: args.cases } : {}),
    onReceipts: (report) => {
      if (args.receipts) process.stderr.write(`${JSON.stringify(report)}\n`)
    },
  }
  const findings: Finding[] = [...(await detectFiles(paths, options))]
  for (const url of urls) findings.push(...(await detectPage({ kind: "url", url }, { ...options, file: url })))
  const sorted = sortFindings(findings)
  process.stdout.write(args.json ? `${JSON.stringify(sorted, null, 2)}\n` : formatFindingsText(sorted))
  return hasFailures(sorted) ? 1 : 0
}

try {
  process.exitCode = await main(process.argv.slice(2))
} catch (error) {
  // no-excuse-ok: catch (CLI boundary: a render or measurement failure is reported as exit 2, anything else propagates)
  if (!(error instanceof RenderError || error instanceof MeasurementError)) throw error
  const tag = error instanceof MeasurementError ? "UNMEASURED_GATE_BLOCKED: " : ""
  process.stderr.write(`frontend-detect: ${tag}${error.message}\n`)
  process.exitCode = 2
}
