import { expect, test } from "bun:test"
import { ALL_RULES, detectPage, lintSnapshot } from "../index"
import type { CaseConditions, MeasurementReceipts, RenderRequest, Renderer } from "../index"
import { buildSnapshot, type NodeSpec } from "./build-snapshot"

const rules = ALL_RULES.filter((r) => r.meta.id.startsWith("geometry-v5-"))
const findings = (node: NodeSpec) =>
  lintSnapshot(buildSnapshot([node]), { rules }).map((f) => [f.ruleId, f.message])
const radii = (value: string) =>
  Object.fromEntries(["top-left", "top-right", "bottom-right", "bottom-left"].map((c) => [`border-${c}-radius`, value]))
const nested = (outer: string, inner: string, dx: number, dy = 0): NodeSpec => ({
  style: radii(outer),
  children: [{
    attributes: { "data-detect-corners": "" },
    rect: { x: 4 + dx, y: 4 + dy, width: 192, height: 32 },
    style: radii(inner),
  }],
})

for (const [outer, inner, x, y, failed] of [
  ["999px", "999px", 0, 0, false], ["20px", "16px", 1, 0, false],
  ["20px", "16px", 2, 0, true], ["20px", "16px", 1, 1, true],
  ["50% 50%", "50% 50%", 0, 0, false], ["100px 50px", "36px 16px", 0, 0, false],
  ["100px 50px", "40px 16px", 0, 0, true],
] as const) {
  test(`${outer}/${inner} checks Euclidean displacement (${x},${y}) after joint radius reduction`, () => {
    expect(findings(nested(outer, inner, x, y))).toEqual(failed ? [["geometry-v5-corners", "CORNER_DISPLACEMENT"]] : [])
  })
}

test("a single asymmetric side limits all four corners", () => {
  const node = nested("40px 40px", "16px", 0)
  expect(findings({ ...node, style: { ...node.style, "border-bottom-right-radius": "40px 20px" } }))
    .toEqual([["geometry-v5-corners", "CORNER_DISPLACEMENT"]])
})

for (const [width, y, otherY, reason] of [
  [200, 8, 8, ""], [201, 8, 8, "LABEL_CLIPPED"], [200, 9, 9, ""],
  [200, 10, 10, "LABEL_CENTER_Y"], [200, 0, 24, "LABEL_MULTILINE"],
] as const) {
  test(`Korean fragments with scroll width ${width}, tops ${y}/${otherY}: ${reason || "one centered line"}`, () => {
    const line = { x: 0, y, width: 36, height: 24 }
    const label = {
      tag: "button", text: "저장", lineRects: [line], scroll: { scrollWidth: width },
      children: [{ tag: "span", text: "하기", lineRects: [{ ...line, x: 36, y: otherY }] }],
    }
    const result = findings(label).filter(([rule]) => rule === "geometry-v5-label")
    expect(result).toEqual(reason ? [["geometry-v5-label", reason]] : [])
  })
}

for (const [x, width, failed] of [[17, 168, false], [18, 166, true], [16, 166, true]] as const) {
  test(`checks both row grid offsets for x=${x}, width=${width}`, () => {
    const row = { rect: { x, width }, attributes: { "data-detect-inset": "16" } }
    expect(findings({ children: [row] })).toEqual(failed ? [["geometry-v5-inset", "ROW_INSET"]] : [])
  })
}

test("canvas does not certify its DOM bounds as hit evidence", () => {
  expect(findings({ tag: "canvas" })).toEqual([["geometry-v5-hit", "UNMEASURED:CANVAS"]])
})

const base = { width: 390, height: 844, theme: "light", state: "default", stress: false } as const
const target = { kind: "html", html: "" } as const
function snapshot(req: RenderRequest) {
  const { viewport, contentStress, theme, state, case_id } = req
  return {
    ...buildSnapshot([nested("20px", "16px", 2)], { viewport }),
    observed: { ...viewport, case_id, stress: contentStress, theme, state },
  }
}

const renderer: Renderer = { render: async (req) => snapshot(req), close: async () => {} }

test("a single deduped finding retains separate case and execution evidence for every requested condition", async () => {
  const cases: CaseConditions[] = [base, { ...base, height: 900 }, { ...base, stress: true },
    { ...base, theme: "dark" }, { ...base, state: "expanded" }, { ...base, width: 1440 }, { ...base, width: 1920 }]
  const reports: MeasurementReceipts[] = []
  const result = await detectPage(target, { cases, renderer, rules, onReceipts: (r) => reports.push(r) })
  expect(result.map((f) => f.message)).toEqual(["CORNER_DISPLACEMENT"])
  const [report] = reports
  if (!report) throw new Error("No separate receipt")
  expect(report.requested.map(({ case_id, ...conditions }) => conditions)).toEqual(cases)
  expect(new Set(report.observed.map((row) => row.case_id)).size).toBe(cases.length)
  expect(report.observed).toEqual(report.requested)
  for (const row of report.requested) {
    const actual = report.executed.filter((r) => r.case_id === row.case_id)
    expect(actual.map((r) => r.ruleId).sort()).toEqual(["geometry-v5-corners", "geometry-v5-hit", "geometry-v5-inset", "geometry-v5-label"])
    expect(actual.find((r) => r.ruleId === "geometry-v5-corners")?.samples[0]?.metrics.maxDistance).toBe(2)
  }
})

for (const [field, value] of Object.entries({ ...base, width: 400, height: 845, stress: true, theme: "dark", state: "busy" })) {
  test(`does not trust requested ${field} when browser reports a different condition`, async () => {
    const render = async (req: RenderRequest) => {
      const page = snapshot(req)
      return { ...page, observed: { ...page.observed, [field]: value } }
    }
    await expect(detectPage(target, { cases: [base], renderer: { ...renderer, render } }))
      .rejects.toThrow(`CONDITION_MISMATCH:${field}`)
  })
}

test("replayed case ID cannot stand in for a different observation", async () => {
  let first: ReturnType<typeof snapshot> | undefined
  const render = async (req: RenderRequest) => first ??= snapshot(req)
  await expect(detectPage(target, { cases: [base, base], renderer: { ...renderer, render } }))
    .rejects.toThrow("DUPLICATE_CASE_ID")
})

test("a snapshot without observed conditions is a measurement error", async () => {
  const render = async () => buildSnapshot([])
  await expect(detectPage(target, { cases: [base], renderer: { ...renderer, render } })).rejects.toThrow("MISSING_CASE")
})

test("empty matrix cannot report success", async () => {
  await expect(detectPage(target, { cases: [], renderer })).rejects.toThrow("MISSING_CASE")
})

test("inactive geometry rule rejects the measurement", async () => {
  const config = { rules: { "geometry-v5-hit": "off" } } as const
  await expect(detectPage(target, { cases: [base], renderer, config })).rejects.toThrow("INACTIVE_RULE:geometry-v5-hit")
})

test("a missing executor is not a clean report", async () => {
  await expect(detectPage(target, { cases: [base], renderer, rules: [] })).rejects.toThrow("INACTIVE_RULE:")
})

for (const observedTheme of ["light", "dark", "system"] as const) {
  test(`system theme request accepts page initial theme '${observedTheme}' without false CONDITION_MISMATCH`, async () => {
    const reports: MeasurementReceipts[] = []
    const render = async (req: RenderRequest) => {
      const page = snapshot(req)
      return { ...page, observed: { ...page.observed, theme: observedTheme } }
    }
    const result = await detectPage(target, {
      viewports: [{ width: 390, height: 844 }],
      renderer: { ...renderer, render },
      rules,
      onReceipts: (r) => reports.push(r),
    })
    expect(result.map((f) => f.message)).toEqual(["CORNER_DISPLACEMENT"])
    expect(reports[0]?.requested[0]?.theme).toBe("system")
    expect(reports[0]?.observed[0]?.theme).toBe(observedTheme)
  })
}

test("autoTheme evaluates both light and dark themes when cases are omitted", async () => {
  const reports: MeasurementReceipts[] = []
  await detectPage(target, {
    viewports: [{ width: 390, height: 844 }],
    autoTheme: true,
    renderer,
    rules,
    onReceipts: (r) => reports.push(r),
  })
  expect(reports[0]?.requested.map((r) => r.theme)).toEqual(["light", "dark"])
})

test("hit probe ignores out-of-viewport points on a fold-straddling control but still rejects in-viewport null owners", () => {
  const foldRect = { x: 16, y: 820, width: 120, height: 44 }
  const foldButton: NodeSpec = {
    tag: "button",
    rect: foldRect,
    hitProbe: {
      visible: foldRect,
      target: foldRect,
      points: [
        { x: 76, y: 842, owner: "button", matched: true },
        { x: 28, y: 842, owner: "button", matched: true },
        { x: 124, y: 842, owner: "button", matched: true },
        { x: 76, y: 824, owner: "button", matched: true },
        { x: 76, y: 860, owner: null, matched: false }, // below 844px viewport fold
      ],
    },
  }
  expect(findings(foldButton).filter(([r]) => r === "geometry-v5-hit")).toEqual([])

  const brokenInViewport: NodeSpec = {
    tag: "button",
    rect: { x: 16, y: 100, width: 120, height: 44 },
    hitProbe: {
      visible: { x: 16, y: 100, width: 120, height: 44 },
      target: { x: 16, y: 100, width: 120, height: 44 },
      points: [
        { x: 76, y: 122, owner: null, matched: false }, // inside viewport -> genuine UNMEASURED
        { x: 28, y: 122, owner: "button", matched: true },
        { x: 124, y: 122, owner: "button", matched: true },
        { x: 76, y: 104, owner: "button", matched: true },
        { x: 76, y: 140, owner: "button", matched: true },
      ],
    },
  }
  expect(findings(brokenInViewport).filter(([r]) => r === "geometry-v5-hit")).toEqual([
    ["geometry-v5-hit", "UNMEASURED:HIT_PROBE"],
  ])
})
