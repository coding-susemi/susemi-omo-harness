import { ancestors, descendants, isRendered, parentOf, px, shortSnippet } from "../../core/page"
import type { PageContext, PageHit, PageRule } from "../../rule"
import type { ElementSnapshot, GeometrySample, PageSnapshot, Rect } from "../../types"

type Metric = Pick<GeometrySample, "reason" | "metrics">
type Measure = (page: PageSnapshot, el: ElementSnapshot) => Metric | undefined
type Context = PageContext & { readonly recordGeometry?: (samples: readonly GeometrySample[]) => void }
const unknown = (why: string): Metric => ({ reason: `UNMEASURED:${why}`, metrics: {} })
const control = (el: ElementSnapshot) => el.tag === "button" || el.attributes.role === "button"
const validBox = (r: Rect) => r.width > 0 && r.height > 0 && [r.x, r.y, r.width, r.height].every(Number.isFinite)
const right = (r: Rect) => r.x + r.width
const centerY = (r: Rect) => r.y + r.height / 2
const sides = ["top-left", "top-right", "bottom-right", "bottom-left"] as const
const radius = (value: string, length: number) =>
  /^\d*\.?\d+%$/.test(value) ? Number.parseFloat(value) * length / 100 : (px(value) ?? NaN)

/** CSS Backgrounds 3 §4.5: one reduction factor for all eight radii, not a per-axis clamp. */
function centers(el: ElementSnapshot) {
  const { x, y, width, height } = el.rect
  const [tl, tr, br, bl] = sides.map((side) => {
    const [a = "", b = a] = (el.style[`border-${side}-radius`] ?? "").trim().split(/\s+/)
    return { x: radius(a, width), y: radius(b, height) }
  })
  if (!tl || !tr || !br || !bl || !validBox(el.rect)) return null
  const corners = [tl, tr, br, bl]
  if (corners.some((r) => !Number.isFinite(r.x + r.y) || r.x < 0 || r.y < 0)) return null
  const ratio = (length: number, sum: number) => sum === 0 ? 1 : length / sum
  const f = Math.min(1, ratio(width, tl.x + tr.x), ratio(width, bl.x + br.x),
    ratio(height, tl.y + bl.y), ratio(height, tr.y + br.y))
  return { f, points: corners.map((r, i) => ({
    x: x + (i === 0 || i === 3 ? f * r.x : width - f * r.x),
    y: y + (i < 2 ? f * r.y : height - f * r.y),
  })) }
}

// Explicitly mark the inner surface with data-detect-corners; also recognize closely nested rounded frames.
const corners: Measure = (page, el) => {
  const outer = parentOf(page, el)
  if (!("data-detect-corners" in el.attributes)) {
    const rounded = (node: ElementSnapshot) => sides.some((s) => Number.parseFloat(node.style[`border-${s}-radius`] ?? "") > 0)
    if (!outer || !rounded(el) || !rounded(outer) || !isRendered(page, el)) return
    const a = outer.rect, b = el.rect
    const gaps = [b.x - a.x, b.y - a.y, right(a) - right(b), a.y + a.height - b.y - b.height]
    if (gaps.some((gap) => gap < 0 || gap > 16)) return
  }
  if (!outer || !isRendered(page, el)) return unknown("CORNER_PAIR")
  if ([el, ...ancestors(page, el)].some(({ style }) =>
    (style.transform && !/^(none|matrix\(1, 0, 0, 1, )/.test(style.transform)) ||
    (style.scale && style.scale !== "none") || (style.rotate && style.rotate !== "none"))) return unknown("TRANSFORM")
  const a = centers(outer), b = centers(el)
  if (!a || !b) return unknown("RADIUS")
  const distances = a.points.map((p, i) => {
    const q = b.points[i]
    return q ? Math.hypot(p.x - q.x, p.y - q.y) : NaN
  })
  const maxDistance = Math.max(...distances)
  if (!Number.isFinite(maxDistance)) return unknown("CORNER_PAIR")
  return { reason: maxDistance > 1 ? "CORNER_DISPLACEMENT" : "", metrics: { maxDistance, outerF: a.f, innerF: b.f } }
}

// data-detect-hit can name the actual control's ID when the visible face is a separate element.
const hit: Measure = (page, el) => {
  const explicit = "data-detect-hit" in el.attributes
  if (!explicit && !isRendered(page, el)) return
  if (el.tag === "canvas") return unknown("CANVAS")
  if (!explicit && !control(el) && !(el.tag === "a" && el.attributes.href !== undefined)) return
  const r = el.rect
  if (!explicit && (right(r) <= 0 || r.y + r.height <= 0 || r.x >= page.viewport.width || r.y >= page.viewport.height)) return
  const probe = el.hitProbe
  if (!probe || !isRendered(page, el) || !validBox(probe.visible) || !validBox(probe.target) ||
      probe.points.length !== 5 || probe.points.some((p) => !Number.isFinite(p.x + p.y))) return unknown("HIT_PROBE")
  const inViewport = (p: { readonly x: number; readonly y: number }) =>
    p.x >= 0 && p.y >= 0 && p.x < page.viewport.width && p.y < page.viewport.height
  const activePoints = explicit ? probe.points : probe.points.filter(inViewport)
  if (!activePoints.length) return
  if (activePoints.some((p) => !p.owner)) return unknown("HIT_PROBE")
  return { reason: activePoints.every((p) => p.matched) ? "" : "HIT_OCCLUDED", metrics: { probe } }
}

const label: Measure = (page, el) => {
  if (!("data-detect-label" in el.attributes) && !(control(el) && el.text && isRendered(page, el))) return
  const { scrollWidth, clientWidth } = el.scroll
  if (!isRendered(page, el) || !validBox(el.rect) || !(clientWidth > 0) || !Number.isFinite(scrollWidth + clientWidth) ||
      (el.style["writing-mode"] && el.style["writing-mode"] !== "horizontal-tb")) return unknown("LABEL_BOX")
  const fragments = [el, ...descendants(page, el)].flatMap((node) => node.lineRects).sort((a, b) => a.y - b.y)
  if (!fragments.length || !fragments.every(validBox)) return unknown("RANGE")
  // Inline spans and bidi fragments on one baseline are a single line, not one line per Range.
  const lines: Rect[] = []
  for (const r of fragments) {
    const last = lines.at(-1)
    if (!last || Math.abs(centerY(last) - centerY(r)) >= Math.max(last.height, r.height) / 2) lines.push(r)
    else {
      const x = Math.min(r.x, last.x)
      lines[lines.length - 1] = { x, y: last.y, width: Math.max(right(r), right(last)) - x,
        height: Math.max(last.height, r.y + r.height - last.y) }
    }
  }
  const line = lines[0]
  if (!line) return unknown("RANGE")
  const centerError = Math.abs(centerY(line) - centerY(el.rect))
  const metrics = { lines: lines.length, fragments: fragments.length, scrollWidth, clientWidth, centerError }
  if (lines.length !== 1) return { reason: "LABEL_MULTILINE", metrics }
  if (scrollWidth > clientWidth) return { reason: "LABEL_CLIPPED", metrics }
  return { reason: centerError > 1 ? "LABEL_CENTER_Y" : "", metrics }
}

// The row declares its expected inset in CSS pixels; never infer it from the measured siblings.
const inset: Measure = (page, el) => {
  const token = el.attributes["data-detect-inset"]
  if (token === undefined) return
  const outer = parentOf(page, el)
  if (!outer || !isRendered(page, el) || !validBox(el.rect) || !validBox(outer.rect) ||
      !/^\d*\.?\d+$/.test(token) || !Number.isFinite(Number(token))) return unknown("INSET_TOKEN")
  const left = el.rect.x - outer.rect.x, rightInset = right(outer.rect) - right(el.rect)
  const expected = Number(token)
  const error = Math.max(Math.abs(left - expected), Math.abs(rightInset - expected))
  return { reason: error > 1 ? "ROW_INSET" : "", metrics: { left, right: rightInset, expected, error } }
}

function geometryRule(id: string, name: string, measure: Measure): PageRule {
  return {
    meta: { id: `geometry-v5-${id}`, name, engine: "page", category: "quality", severity: "error",
      description: name, fixHint: `Check ${name.toLowerCase()} against the measured geometry receipt.` },
    check: ({ snapshot, recordGeometry }: Context) => {
      const hits: PageHit[] = []
      const samples: GeometrySample[] = []
      for (const element of snapshot.elements) {
        const result = measure(snapshot, element)
        if (!result) continue
        const { reason, metrics } = result
        const status = reason.startsWith("UNMEASURED:") ? "UNMEASURED" : reason ? "FAIL" : "PASS"
        samples.push({ selector: element.selector, status, reason, metrics })
        if (reason) hits.push({ element, message: reason, snippet: shortSnippet(element) })
      }
      recordGeometry?.(samples)
      return hits
    },
  }
}

export const GEOMETRY_RULES: readonly PageRule[] = [
  geometryRule("corners", "Nested corner centers", corners),
  geometryRule("hit", "Visible face and pointer ownership", hit),
  geometryRule("label", "Single-line label fit and vertical centering", label),
  geometryRule("inset", "Left and right row grid insets", inset),
]
