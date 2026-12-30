# Research Visuals Rubric

> Attribution: Ideas adapted from `google-gemini/demolab` and `google-labs-code/stitch-skills` (Apache-2.0).
> Zero vendored code; written from scratch to complement [report-visualization.md](report-visualization.md) and portal security limits.

Load this reference on demand when planning, selecting, or refining visuals for research reports, slide decks, DOCX exports, or portal articles. This file governs visual restraint, category routing, and subtractive craft; it never weakens `ulw-research` epistemic rules or static report gates.

## A. Surface Precedence Table

| Surface | Governing Precedence | Required Format & Capture Rules | Hard Constraints |
| --- | --- | --- | --- |
| `ulw-research` formal reports (HTML / Markdown / PDF) | [report-visualization.md](report-visualization.md) + [gates-figures.mjs](../scripts/gates-figures.mjs) take precedence | Keep `>=1` rendered visual so `report_without_visual` passes. Quantitative charts MUST stay **live inline `<svg>`** with `<text>`, `<g class="ticks">`, and `data-chart-source` so `chart_svg_no_text` passes. | Register neutral tokens (`#F5F5F7`, `#111111`, `#575B5F`, `#D8DCE0`) in the run design spec before rendering so `palette_off_token` stays green. Keep Mermaid `htmlLabels: false` and include alt text + `<figcaption>` on every figure. |
| `memento-atlas` Phase S2 & standalone editorial / slide / DOCX | This rubric's restraint budget + destination CSP/packaging rules | Apply restraint budget: `0` visuals for text-only pieces, `0-2` for text-heavy briefs, `2-4` distinct visual families for general reports. Capture rendered visuals at 2x PNG via `agent-browser-local 0.45.1` (isolated headless session; never close unrelated shared sessions). Ship external static PNG or self-contained `<img src="...svg">` with no linked `<image href>`. | `firebase.json:9` CSP (`style-src 'self'`, `script-src 'self'`), `innerHTML` count `0`, and `204,800B` initial shell budget forbid `base64`-inlined `report.html` in live portals. Restrict `base64`-inlined HTML bundles strictly to standalone offline archives. |

When a finding sits in both worlds (for example, a formal `ulw-research` run later published to `memento-atlas`), author live inline `<svg>` from the fact-ledger CSV first for gate verification, then export external static PNG or self-contained SVG assets for the portal without `base64` inlining or inline scripts.

## B. 6-Category Routing

Pick the simplest representation that faithfully carries the evidence. Do not mix visual families for decoration.

1. **Tables & matrices** -> Native Markdown or HTML tables. Never render tabular comparisons as raster PNG.
2. **Charts, data, timelines, flows** -> Live inline `<svg>` for `ulw-research` formal reports, or `agent-browser-local 0.45.1` 2x PNG for standalone editorial, slide, DOCX, and Phase S2 surfaces. Never invoke raw Chrome headless flags directly.
3. **Schematics, UI diagrams, taxonomies** -> Optional Nano Banana 3 (`nano3`) sketch used purely as layout exploration, then rebuilt cleanly as semantic HTML/SVG (or draft in HTML first, then refine styling via `i2i --provider flow --model nano3`). Never use `nano3` or image generation for quantitative charts, numbers, or data axes.
4. **Cutaways, hardware, anatomy** -> Text-free transparent cutout produced via the zero-billing Flow lane (`t2i --provider flow` -> 0 Veo `layers` -> `clean-rgba`), paired with CSS/SVG hairline leaders and unboxed HTML labels. Never bake text labels onto opaque raster images.
5. **Maps & science diagrams** -> `nano3` via `--provider flow` only (zero direct API-key calls or non-flow providers). Caption as illustration when not derived directly from a primary dataset.
6. **Creative illustrations** -> Verified facts only, flat uniform ground, single accent color. Never invent unverified quantities, specs, UI metrics, or decorative mascots.

Always close only your own `agent-browser-local` session ID when finished; never force-close other active browser sessions.

## C. Subtractive Craft

- **Ground & palette**: Uniform flat ground (`#FFFFFF` default or `#F5F5F7` secondary; never cream or beige). Use `#0B0D11` for keynote dark surfaces. Anchor hierarchy on neutrals `#111111` (primary ink), `#575B5F` (secondary ink), and `#D8DCE0` (hairline rules), plus a **single accent** reserved for the finding that matters.
- **Banned clutter**: No card boxes wrapping charts, no tinted panels, no drop shadows, no gradients, no colored accent borders, no subtitles inside the canvas, no all-caps kickers, no decorative pills, no figure numbers, and no in-canvas footers. Put source attribution in the HTML `<figcaption>` or adjacent prose.
- **Data legibility**: Use `tabular-nums` for aligned numeric columns and axis ticks. Paint solid ground halos behind overlapping lines or labels so strokes never collide with text. Show raw values directly beside multipliers (for example, `3.2x (9.6 -> 3.0 min)`). Prefer small multiples over dual Y axes whenever series have different units or scales.
