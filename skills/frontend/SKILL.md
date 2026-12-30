---
name: frontend
description: "Use for web/mobile/Compose UI layout, spacing, alignment, density, responsive craft; 웹·모바일·Compose 레이아웃·여백·정렬·밀도·반응형 구현, API와 DB제외"
---

# Frontend

Router over `references/`. Flow: ground -> brief -> build -> craft finish (distill -> polish -> critique) -> verify. Bar: restraint with visible hierarchy — one primary action, the important thing first, nothing without a job. A quiet, correct web screen holding hierarchy at 390/1440 in both themes (or mobile/Compose holding its archetype budget at `360×800dp @ 1.3×`) is a finish. Atmosphere, motion, and showcase surfaces are opt-in (named brand, "premium", "stunning", marketing), never default for internal tools, dashboards, admin, reports, or figures. Inline pages (`show_html_page`) follow `visualize` when available; they skip `DESIGN.md`, Lighthouse, and research lanes, keeping build rules, Draft guard, and lint.

## Design Workflow Integration (v5.0)

Follow [`WORKFLOW.md`](../../extensions/design-workflow/WORKFLOW.md) for 3-part intent, reference priority, 5-line brief/provenance (funnelling mobile/commercial reference hierarchy, typography, spacing, states, and assets into `adopt / modify / exclude` + cited evidence via [`references/mobile-craft-v5.md`](references/mobile-craft-v5.md) §6), budgets, one-surface edits, self-gate, and same-build dual-oracle PASS via [`../visual-qa/SKILL.md`](../visual-qa/SKILL.md).
- **Pre-coding baseline gate (`WORKFLOW.md` Step 3->4):** Lock archetype/spatial budget and, for existing UI, the **latest shipping/installed BEFORE baseline** (exact commit, APK, or build SHA; never stale rounds). Approved mockups are fidelity targets only.
- **Providers & hard gates (`WORKFLOW.md` §5–§6):** Route Stitch MCP + Halt-and-Escalate Guard via [`../super-stitch/SKILL.md`](../super-stitch/SKILL.md), Flow via `WORKFLOW.md` §5, and canonical HB1–HB8 / HB6 asset preservation & active rubric via [`../visual-qa/SKILL.md`](../visual-qa/SKILL.md).

## Route: name the references, read exactly those

Before editing, name every matched reference with one reason and read it. Rows stack; an unnamed or unread match is an open gap.

| Request | Read |
|---|---|
| Existing UI edit or new sibling tab/screen | ALSO `references/shared-component-catalog.md`: scan & pin shared UI components (search bar, chips, headers, cards, bottom bar, theme tokens) before editing; reuse 1 shared component (ban raw `OutlinedTextField`/`<input>`/hex/ad-hoc card duplicates). |
| Small change on existing surface (fix, control, restyle, copy/spacing) | Project `DESIGN.md` (or styled sibling) + at most ONE ref: project Layer A skill, or `references/design/redesign-skill.md` ("looks bad"/"improve"). Neither exists: `references/design/README.md` Phase 0. |
| New screen/flow in existing project | ALSO `references/design/README.md` Phase 0 (`DESIGN.md` gate) + active Layer A skill. |
| New screen/flow, redesign, or design-system rework | ALSO `references/design/grounding.md` (step 0). |
| Greenfield, no concrete reference | Full `references/design/README.md` (gate, `_INDEX.md`, `lazyweb.md`, `stylegallery.md`, imagen drafts, routing) + one Layer A + one Layer B. |
| Concrete visual reference (shot, mockup, Figma, Stitch/imagen) | `references/design/image-to-code-skill.md`; live URL: `references/design/clone-from-url.md`. Reference = contract; `/visual-qa` runs reference-fidelity. |
| Familiar product surface (chat, bubble, composer, settings, file picker) | Name a shipped product with that surface; follow `references/design/clone-from-url.md`. |
| Layout/structure change (region, shell, panel, split, grid, sticky, scroll) | `references/design/layout-skill.md` + `references/design/stylegallery.md`. Write `Layout:` before code (`/visual-qa` A12). |
| State/flow change (load, save, auth, multi-step, request, restored state) | `references/perfection/state-and-flow.md`. Write state table before code (`/visual-qa` H12–H19). |
| Mobile native, Android Jetpack Compose / M3, or Korean dense/`1.3×` | [`references/mobile-craft-v5.md`](references/mobile-craft-v5.md): archetypes, Compose Edge-to-Edge & `ModalBottomSheet` insets, `1.3×` KR rhythm, HIG:D1/D4 targets, symbol ban, HB6, reference breakdown. |
| Web build, Draft-guard tells, or WCAG 2.2 AA (390/1440) | [`references/web-craft-checklist.md`](references/web-craft-checklist.md) + `references/perfection/README.md`, `references/perfection/craft-floor.md`, `references/perfection/detect.md` (+ `react-perf-tooling.md` for React). |
| Paged output (PDF, print CSS, headless-Chrome print, deck) | `references/design/print-paged-media.md`: page box, fragmentation, atomic blocks. |
| Interaction/motion (micro-interactions, transitions, gestures, hover/press) | `references/design/interaction-skill.md` (beui.dev curl recipe adapted to `DESIGN.md` tokens). |
| Ambience (brief-asked only: shader/particle/grid bg, reveal, scroll story, tilt) | `references/design/ambience-skill.md` (react-bits retrofit: reduced motion, off-screen pause, compositor-only, tokens, budget; never vendor). |
| Tone outside anchors (AI-agent UI, charts, landing, brutalist/Tailwind-only) | `references/design/component-catalogs.md` (catalog by tone, exploration, licence gate). |
| New screen/redesign seed; palette, type, chart or landing lookup | [ui-ux-db v2](references/ui-ux-db/README.md): optional dials, tokens and stack guidance after approved and shipped refs; never a QA verdict. |
| Creating/updating `DESIGN.md`; personas, critique, debt, handoff, synthetic test | `references/designpowers/README.md` + `lane-c-review.md` (a11y constraints, accepted debt). |
| Any code change in React | `references/design/README.md` Phase 0.5 (react-grab/react-scan/react-doctor dev-only gate) + `react-dev-tooling-skill.md`. |
| Design-direction research for existing product | `references/design/lazyweb.md` (verbatim) + `references/design/_INDEX.md` shortlist. |
| Image only (promo, poster, mockup, concept, brand board) | Real app captures + HTML copy for own product; `references/design/imagegen-frontend-web.md` / `imagegen-frontend-mobile.md` / `imagegen-brandkit.md` (+ Layer B if named). |

## 0. Ground: know the product and the bar before designing

For new screens/flows, redesigns, or design-system work, run `references/design/grounding.md` first: read the guideline source in full, define ideal persona/journey states, and log gaps in a ledger. Brief and build close rows; small changes read any existing ledger.

## 1. Brief: decide what the screen is for before drawing it

Record in `DESIGN.md` §5 beside the screen's components (`Layout:` in §4 per `references/design/stylegallery.md`), or in the change note (`/visual-qa` checks against it):

- **Primary action.** Exactly one prominent style; peers differ by style, never size.
- **Reference product & breakdown.** Name the matched shipped product/screen; for mobile/commercial references, decompose **hierarchy, typography, spacing, states, and assets** into the 5-line brief's **`adopt` / `modify` / `exclude` + cited evidence** (`WORKFLOW.md` Step 3, [`references/mobile-craft-v5.md`](references/mobile-craft-v5.md) §6).
- **Information priorities 1–3.** Reading order; Priority 1 draws the first glance.
- **Left out on purpose.** Omitted generated-draft clutter (decorative badges, unacted stat tiles, redundant subtitles/callouts).
- **Required content.** Every required input, datum, label, and copy item listed by name; `distill` protects this list — nothing may disappear or merge.
- **Data shape -> component:** compare -> table; ranking -> ordered list; one verdict -> banner + evidence; many items -> filter + grid; one object -> detail + primary action.
- **Layout line** (layout/structure change): one `Layout:` line per `references/design/stylegallery.md` (incl. unreachable-host form) before code.
- **State table** (state/flow change): one row per reachable state, unknown included, per `references/perfection/state-and-flow.md` before code.
- **Before captures & shared catalog** (existing UI): scan/pin shared components & tokens per `references/shared-component-catalog.md` (promote `private` sibling components; reuse 1 shared component per role), lock cases, and capture `before` from the pinned latest shipping/installed baseline (`WORKFLOW.md` Step 3->4) BEFORE editing.

## 2. Build

Run `references/design/README.md` Phase 0 (small changes without `DESIGN.md` follow its rule) and Phase 0.5 on React: `DESIGN.md` (or styled sibling) precedes components; every colour, size, and spacing traces to a token. Build order: colour roles in both themes -> type & spacing -> components (shadcn/ui or project kit restyled with tokens). Then enforce:

- **Hit targets (split by platform).** Android: mandatory **`>= 48×48dp`** interactive targets and **`>= 8dp`** separation (zero exceptions; `HIG:D4` is NOT a density mode and never waives Android separation). iOS: **`>= 44×44pt`** (`8–12pt` default). Web touch: **`>= 44 CSS px`**. Pointer-only: **`>= 24×24 CSS px`** (**WCAG 2.5.8**, ~10 px beyond glyph). Grow hit boxes with padding/pseudo-element, never the glyph. On iOS/Web only, `HIG:D4` permits (never obliges) touching, non-overlapping continuous bar-button hit areas — both touching non-overlapping and separated compliant bars pass; overlap always fails. Never overlap hit bounds with a non-interactive row or adjacent control (HB7). See [`references/mobile-craft-v5.md`](references/mobile-craft-v5.md) §3.
- **Hierarchy.** Primary action is the sole prominent control; Priority 1 sits top-leading; title names the screen; never make destructive actions or Cancel the Enter default.
- **States.** Ship default, hover, pressed, focus-visible, disabled in one stable box (no size/padding shift); data views ship empty (with next action), loading (placeholder immediately, spinner >1s), error (cause beside object), offline. Truthful states: failed/unfinished reads show unknown + retry (never empty/signed out); settled actions clear old spinners/errors/forms; responses update only their requesting target; pending states end in success, failure, or deadline.
- **Keyboard.** Reading-order tabbing with unobstructed focus-visible rings; Escape closes topmost overlay; Enter triggers non-destructive default; standard shortcuts kept; icon-only controls have accessible names and tooltips.
- **Motion.** Causal only (interaction, state change, arrival) on `transform`/`opacity`/`filter`; interruptible, non-blocking; cross-fade under `prefers-reduced-motion`. No no-op hovers or non-interactive motion.
- **Icons & symbols.** One SVG set (Lucide, Heroicons, Radix, Phosphor); never emoji. Enforce the button symbol ban in [`references/mobile-craft-v5.md`](references/mobile-craft-v5.md) §4 on mobile/Compose/Korean buttons.
- **Browser surfaces.** Theme selection, caret, scrollbars, focus ring, link underline offset, and tabular numerals from the palette in both themes (`references/perfection/craft-floor.md`).
- **Type & spacing floor.** Heading steps `>= 1.25x` (closer body roles differ in weight/colour/case); space above heading `>= 1.5x` below; between-group gap `>= 2x` inside; desktop body 65–75 ch; display `<= 6rem`, tracking `>= -0.04em` unless route overrides. Mobile/Korean `1.3×`: enforce [`references/mobile-craft-v5.md`](references/mobile-craft-v5.md) §3 (`line-height >= 1.35×`, dp floors).
- **Concrete reference = contract.** Match pixels, copy, component structure, and responsive intent unless deviation is accepted.
- **Never weaken UX to buy points.** Never drop animations, hide content, or simplify interactions for Lighthouse or deadlines.

### Draft guard & web lint

Apply [`references/web-craft-checklist.md`](references/web-craft-checklist.md) tells on the first draft, then run both web checks at 390 and 1440 before `/visual-qa`:
- **Lint:** `bun $SKILL_DIR/scripts/perfection/check-draft-guard.ts <changed files or dirs>` (exit 1 = remove tell).
- **Detect (1440 & 390 reflow):** `bun $SKILL_DIR/scripts/detect/cli.ts --reflow <url-or-html-files>` (add `--auto-theme` to test both light & dark themes when `--cases` is omitted) or `detectPage({ kind: "url", url }, { reflow: true })` (`references/perfection/detect.md`). Fix errors/warnings; log a decision per advisory. **Hard gate invariant (`UNMEASURED_GATE_BLOCKED`):** `exit 2` or any `UNMEASURED` / `CONDITION_MISMATCH` / `RenderError` result MUST NEVER be excluded, waived, or treated as "excluded from verdict (판정에서 제외)" — it is a mandatory **`UNMEASURED_GATE_BLOCKED` hard fail**; fix the measurement/tooling/page condition and rerun until a real `exit 0` or `exit 1` verdict is captured.

## 3. Craft Finish Loop (distill→polish→critique)

Interpret one-line refinements via [24 intent mappings](references/perfection/intent.md). For controls, charts or SVG sequences read [motion routing](references/design/component-catalogs.md).

After the draft renders and lint exits 0, run this 3-stage loop before independent QA:

- **Triage (cosmetic edits only):** `clean=keep / light=flagged passes in order / heavy=all 9`
- **Ordered 9-step sequence:** `Spacing → Color → Icons → Copy → Type → Layout → Details → Visuals → Motion`
- **Hard invariants:** Triage gates **cosmetic slop edits only**. `tastecheck`, **HB6** asset check, **lint/detect**, cited **`critique`**, and **independent QA** (`visual-qa` dual-oracle PASS) **ALWAYS run** across `clean`/`light`/`heavy`. **VLM-only deletion is forbidden** (never remove content, telemetry, controls, or HB6 assets on VLM judgment alone; every removal requires required-content + HB6 clearance and cited rule/region evidence). Even a **`Copy`-only** edit MUST **re-render and re-lint all affected downstream states** (incl. `360×800dp @ 1.3×` Korean & reflow) to catch Korean wrapping (**HB1**) and 2-line button collapse (**HB4**).

1. **`distill` (`KEEP` / `REMOVE` / `MOVE` / `RESOLVE` + `tastecheck`):** Protect every required-content item, owner/brief-approved visual assets per [`WORKFLOW.md` §6](../../extensions/design-workflow/WORKFLOW.md) & **HB6** (never omit/substitute/flatten), and domain craftsmanship (bezels, instrument depth, pro density). Strip only cited decorative slop (redundant chips/badges, filler wrappers, repeated stat tiles, decorative button symbols); separate groups with whitespace; log removals under "Left out on purpose".
2. **`polish`:** Run the triage-selected passes strictly in the 9-step order above (`clean`: no cosmetic edits; `light`: flagged passes in order; `heavy`: all 9), refining spacing tokens, `1.3×` Korean rhythm, optical alignment, concentric radii, Compose Edge-to-Edge / `ModalBottomSheet` insets, platform touch targets, and day/night separation; re-render and re-lint every affected downstream state on fresh pixels.
3. **`critique`:** Cited self-audit against the active commercial rubric routed via [`../visual-qa/SKILL.md`](../visual-qa/SKILL.md) (HB1–HB8, Major rules, Craftsmanship). Blocks handoff when any blocker/major remains and **never grants PASS** — independent dual-oracle PASS via `visual-qa` owns PASS.

## 4. Verify

Done is `/visual-qa`, not your glance. Hand `/visual-qa` the brief (B7), `Layout:` (A12), state table (H12–H19), required-content list (Pass A), and `before` captures from the pinned latest baseline (within Step 4 round budget). Scope fix passes to one named change and owned regions (token fixes may own all regions). Pass design-system decisions, evidence, and debt to `/review-work` for significant work.

Every UI/design-system deliverable states its **WCAG 2.2 AA** table (`PASS`/`FAIL`/`N/A` + real-browser evidence) across all 8 rows in [`references/web-craft-checklist.md`](references/web-craft-checklist.md) (Contrast, Focus, Target size, Keyboard, Reflow & text spacing, Dragging/auth/help/entry, State-stable controls, System & surfaces). Fix `FAIL`s or record accepted debt in `DESIGN.md` §8 with user sign-off; close grounded ledger rows with before/after evidence.

## The reference library (`references/`)

- `web-craft-checklist.md`: web Draft-guard tells & WCAG 2.2 AA checklist (390/1440).
- `mobile-craft-v5.md`: mobile/Compose/Korean SSOT, platform HIG:D1/D4 targets, symbol ban, HB6, commercial reference breakdown.
- `design/`: `design-system-architecture.md` (8 sections + Research Log + gap ledger), 12 Layer A skills, 70 Layer B brands, `_INDEX.md` (83 files), `README.md` (`DESIGN.md` gate, routing, stacking, Phase Final).

Layer A (AT MOST ONE style skill; opposing philosophies):

| File | Read when brief says |
|---|---|
| `taste-skill.md` | Operational/neutral UI: internal tools, dashboards, admin, "just make it usable" (default). |
| `minimalist-skill.md` | "minimal", "clean", "Notion-like", "Linear-like", "editorial". |
| `soft-skill.md` | "premium", "luxury", "calm", "elegant", glass/glossy; pair with Layer B (`supabase`, `linear.app`, `vercel`, `stripe`). |
| `gpt-tasteskill.md` | "Awwwards-tier", "wow factor", "cinematic", "scroll-triggered" marketing; stacks `ambience-skill.md`. |
| `brutalist-skill.md` | "brutalist", "raw", "Swiss", "experimental", "anti-design". |
| `redesign-skill.md` | Improving EXISTING UI; audit first; never greenfield. |
| `image-to-code-skill.md` | Supplied or generated image is the contract. |
| `output-skill.md` / `stitch-skill.md` (`stitch-design-example.md`) | Stack on any style skill: output completeness; Stitch compatibility or `DESIGN.md` export. |
| `layout-skill.md` / `interaction-skill.md` / `ambience-skill.md` | Stack on any style skill; mechanics only. |
| `imagegen-frontend-web.md` / `imagegen-frontend-mobile.md` / `imagegen-brandkit.md` | Image-only output; never code. |

Layer B: named brand/site (`aside`, `apple`, `stripe`, `linear.app`, `notion`, `vercel`, `claude`, `figma`, `airbnb`, `nike`, `tesla`, `spotify`, `raycast`, `revolut`, + ~56 in `_INDEX.md`) -> load `references/design/<brand>.md` for tokens; never copy logos/trademarks. Missing brand -> Layer A mood or `nexu-io/open-design`.

`perfection/`: `README.md` (7 tenets, Lighthouse 100) + `react-perf-tooling.md` (Playwright + `playwright-lighthouse` + `react-scan/lite`). Production build, mobile & desktop, 3–5 runs, median:
```bash
uv run $SKILL_DIR/scripts/perfection/lighthouse-audit.py https://localhost:3000
```

`ui-ux-db/` v2: one optional seed, dials 1–10, `--tokens dtcg|css`. Add `--persist --output-dir "<project-root>"` only to save candidates under `design-system/<slug>/`. Design mode ignores `--stack`; query separately (23 stacks incl. `jetpack-compose`; see `--help`).
```bash
db="$SKILL_DIR/references/ui-ux-db/scripts/search.py"
python -B "$db" "<query>" --design-system -p "Project" --variance 5 --motion 3 --density 7 --tokens css
python -B "$db" "<query>" --stack jetpack-compose
python -B "$db" "<query>" --domain ux
```

`designpowers/`: `README.md` routes pinned `Owl-Listener/designpowers` (personas, a11y/cognitive constraints, critique, debt, handoff, synthetic testing, motion) into `DESIGN.md`.

## When to load something else instead

| Situation | Load |
|---|---|
| Brand/style absent from `references/design/`, or "Open Design" | `nexu-io/open-design` (https://github.com/nexu-io/open-design) |
| Browser captures | `visual-qa` skill: omowright from js eval |
| Pure TypeScript/logic, zero visual surface | `programming` skill alone |

## Activation

Use for any web, mobile, or Compose UI, UX, visual, design, styling, layout, animation, performance, accessibility, or SEO work, and every HTML/CSS/SVG artifact rendered to PDF, print, report, figure, diagram, slide, or image. Not for backend, CLI, or pure-logic tasks with no visual surface.
