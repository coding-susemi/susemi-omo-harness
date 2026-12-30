import type { BrowserCase, PageSnapshot, Viewport } from "../types"

export type RenderTarget =
  { readonly kind: "html"; readonly html: string } | { readonly kind: "url"; readonly url: string }

export type RenderRequest = Pick<BrowserCase, "case_id" | "theme" | "state"> & {
  readonly target: RenderTarget
  readonly viewport: Viewport
  /** Appends an unbroken 300-character token to every element whose last child is text, to expose reflow breaks. */
  readonly contentStress: boolean
}

/** Anything that can turn a page into a PageSnapshot: Bun.WebView by default, or a Playwright/omowright page you already drive. */
export type Renderer = {
  readonly render: (request: RenderRequest) => Promise<PageSnapshot>
  readonly close: () => Promise<void>
}

export class RenderError extends Error {
  readonly target: string
  constructor(target: string, cause: unknown) {
    super(`render failed for ${target}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause })
    this.name = "RenderError"
    this.target = target
  }
}

export class MeasurementError extends Error {
  readonly name = "MeasurementError"
}

const STRESS_TOKEN = "Unbrokencontentstresstoken".repeat(12)

export const CONTENT_STRESS_SCRIPT = `(() => {
	const token = ${JSON.stringify(STRESS_TOKEN)};
	for (const el of document.querySelectorAll("body *")) {
		const last = el.lastChild;
		if (!last || last.nodeType !== 3 || last.textContent.trim() === "") continue;
		if (["SCRIPT", "STYLE", "TEXTAREA", "OPTION", "TITLE"].includes(el.tagName)) continue;
		last.textContent = last.textContent + " " + token;
	}
})();`

/** Run inside a fresh page. A state request is not its own evidence: the page must acknowledge it. */
export function preparePageScript(request: RenderRequest): string {
  const { case_id, theme, state, contentStress } = request
  return `(async () => {
    const root = document.documentElement
    const theme = ${JSON.stringify(theme)}, state = ${JSON.stringify(state)}
    globalThis.__detectCase = { id: ${JSON.stringify(case_id)}, token: ${JSON.stringify(STRESS_TOKEN)} }
    if (theme !== "system") {
      root.dataset.theme = theme
      root.style.colorScheme = theme
    }
    if (state !== "default") window.dispatchEvent(new CustomEvent("detect-state", { detail: state }));
    ${contentStress ? CONTENT_STRESS_SCRIPT : ""}
    void root.offsetHeight
    await document.fonts.ready
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))
    return true
  })()`
}
