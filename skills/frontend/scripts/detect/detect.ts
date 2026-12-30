import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { extensionOf } from "./core/source"
import { lintSnapshot, lintSources, requireGeometry, sortFindings, type LintOptions } from "./lint"
import { GEOMETRY_RULES } from "./rules/layout/geometry-v5"
import { MeasurementError, type RenderTarget, type Renderer } from "./render/renderer"
import { createWebViewRenderer } from "./render/webview"
import type { BrowserCase, CaseConditions, DetectConfig, Finding, MeasurementReceipts, RuleReceipt, Viewport } from "./types"

/** @public */
export const DEFAULT_VIEWPORTS: readonly Viewport[] = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]

/** StyleGallery's reflow matrix: every width, with an unbroken stress token added at the narrowest one. @public */
export const REFLOW_VIEWPORTS: readonly Viewport[] = [320, 375, 768, 1024, 1440].map((width) => ({
  width,
  height: 800,
}))

export type DetectPageOptions = LintOptions & {
  readonly viewports?: readonly Viewport[]
  /** Explicit condition matrix instead of the default viewports. IDs are minted here, not by a renderer. */
  readonly cases?: readonly CaseConditions[]
  readonly onReceipts?: (receipts: MeasurementReceipts) => void
  /** Bring your own renderer (Playwright, omowright); defaults to a Bun.WebView renderer created and closed here. */
  readonly renderer?: Renderer
  /** Also render at REFLOW_VIEWPORTS with content stress at 320 px, feeding the viewport-reflow rule. */
  readonly reflow?: boolean
  /** When explicit cases are omitted, evaluate both light and dark themes across viewports instead of only initial system theme. */
  readonly autoTheme?: boolean
}

const PAGE_EXTENSIONS = new Set(["html", "htm"])

function requestTable(options: DetectPageOptions): readonly BrowserCase[] {
  const defaultCase = ({ width, height }: Viewport, theme: CaseConditions["theme"] = "system"): CaseConditions =>
    ({ width, height, theme, state: "default", stress: false })
  const baseViewports = options.viewports ?? DEFAULT_VIEWPORTS
  const baseCases = options.cases ?? (
    options.autoTheme
      ? baseViewports.flatMap((v) => [defaultCase(v, "light"), defaultCase(v, "dark")])
      : baseViewports.map((v) => defaultCase(v, "system"))
  )
  const cases = [
    ...baseCases,
    ...(options.reflow ? REFLOW_VIEWPORTS.map((v) => ({ ...defaultCase(v), stress: v.width === 320 })) : []),
  ]
  if (!cases.length) throw new MeasurementError("MISSING_CASE")
  return Object.freeze(cases.map((c) => Object.freeze({ ...c, case_id: crypto.randomUUID() })))
}

function reconcile({ requested, observed, executed }: MeasurementReceipts): void {
  for (const rows of [requested, observed]) {
    if (new Set(rows.map((r) => r.case_id)).size !== rows.length) throw new MeasurementError("DUPLICATE_CASE_ID")
  }
  const pending = new Set<string>()
  for (const [i, expected] of requested.entries()) {
    const actual = observed[i]
    if (!actual || actual.case_id !== expected.case_id) throw new MeasurementError("MISSING_CASE")
    for (const field of ["width", "height", "stress", "theme", "state"] as const) {
      if (field === "theme" && expected.theme === "system") {
        // "system" leaves the page's initial color scheme untouched, so observing its declared light/dark/system theme is valid.
        if (actual.theme !== "system" && actual.theme !== "light" && actual.theme !== "dark") {
          throw new MeasurementError("CONDITION_MISMATCH:theme")
        }
        continue
      }
      if (expected[field] !== actual[field]) throw new MeasurementError(`CONDITION_MISMATCH:${field}`)
    }
    for (const rule of GEOMETRY_RULES) pending.add(`${expected.case_id}:${rule.meta.id}`)
  }
  for (const receipt of executed) {
    if (!pending.delete(`${receipt.case_id}:${receipt.ruleId}`)) throw new MeasurementError("UNEXPECTED_EXECUTION")
  }
  if (observed.length !== requested.length || pending.size) throw new MeasurementError("MISSING_EXECUTION")
  for (const { samples } of executed) {
    const unknown = samples.find((s) => s.status === "UNMEASURED")
    if (unknown) throw new MeasurementError(unknown.reason)
  }
}

/** Renders a page at each viewport and lints every snapshot. */
export async function detectPage(target: RenderTarget, options: DetectPageOptions = {}): Promise<readonly Finding[]> {
  const requested = requestTable(options)
  requireGeometry(options)
  const observed: BrowserCase[] = []
  const executed: RuleReceipt[] = []
  const renderer = options.renderer ?? createWebViewRenderer()
  try {
    const findings: Finding[] = []
    for (const { case_id, width, height, stress, theme, state } of requested) {
      const snapshot = await renderer.render({
        case_id, target, viewport: { width, height }, contentStress: stress, theme, state,
      })
      const actual = snapshot?.observed
      if (!actual?.case_id || !snapshot.elements.length) throw new MeasurementError("MISSING_CASE")
      if (snapshot.truncated) throw new MeasurementError("UNMEASURED:TRUNCATED")
      for (const dim of ["width", "height"] as const) {
        if (snapshot.viewport[dim] !== actual[dim]) throw new MeasurementError(`CONDITION_MISMATCH:${dim}`)
      }
      observed.push({ ...actual })
      findings.push(...lintSnapshot(snapshot, { ...options, onExecution: (r) => executed.push(r) }))
    }
    reconcile({ requested, observed, executed })
    return sortFindings(dedupe(findings))
  } finally {
    if (!options.renderer) await renderer.close()
    options.onReceipts?.({ requested, observed, executed })
    if (options.onExecution) executed.forEach(options.onExecution)
  }
}

/** Lints files: HTML is rendered and checked as a page, everything else is checked as source text. */
export async function detectFiles(
  paths: readonly string[],
  options: DetectPageOptions = {},
): Promise<readonly Finding[]> {
  const pages = paths.filter((p) => PAGE_EXTENSIONS.has(extensionOf(p)))
  const sources = paths.filter((p) => !PAGE_EXTENSIONS.has(extensionOf(p)))
  const findings: Finding[] = [
    ...lintSources(
      sources.map((path) => ({ path, text: readFileSync(path, "utf8") })),
      options,
    ),
  ]
  const renderer = options.renderer ?? createWebViewRenderer()
  try {
    for (const page of pages) {
      const url = pathToFileURL(resolve(page)).href
      findings.push(...(await detectPage({ kind: "url", url }, { ...options, renderer, file: page })))
    }
  } finally {
    if (!options.renderer) await renderer.close()
  }
  return sortFindings(findings)
}

/** The same rule on the same element at two viewports is one finding; the first viewport's location is kept. */
function dedupe(findings: readonly Finding[]): readonly Finding[] {
  const seen = new Set<string>()
  return findings.filter((f) => {
    const where =
      f.location.kind === "element"
        ? f.location.selector
        : f.location.kind === "source"
          ? `${f.location.line}:${f.location.column}`
          : "page"
    const key = `${f.ruleId}|${where}|${f.message}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export type { DetectConfig }
