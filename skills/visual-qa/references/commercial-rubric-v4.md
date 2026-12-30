# Commercial Visual Quality Rubric (v4.0 SSOT)

Single source of truth for commercial UI visual grading, hard blockers (`HB1`–`HB7`), Major checks, the `tastecheck` Craftsmanship Preservation Guard, and the Unified Grading Schema reconciled with [`WORKFLOW.md`](../../../extensions/design-workflow/WORKFLOW.md) §4 & §6. Routed from [`../SKILL.md`](../SKILL.md); **BOTH Pass A and Pass B** evaluate every build against this rubric alongside their split halves of [`hig-checklist-a-j.md`](hig-checklist-a-j.md) (Pass A: 33 G–J + preservation; Pass B: 49 A–F + CJK). Archetype spatial definitions and Compose/Korean layout budgets stay owned by [`mobile-craft-v4.md`](../../frontend/references/mobile-craft-v4.md) (referenced here, never duplicated).

## 1. Canonical Hard Blockers (`HB1`–`HB7`)

Hard blockers are **never downgraded to `minor`**, never waived, and never offset by positive remarks. Any single cited `HB1`–`HB7` defect increments `hard` by `1` (`hard > 0` -> pass `FAIL` / `BLOCKED` -> `overall: "NEEDS WORK"`).

| ID | Hard Blocker Rule | Concrete Trigger & Citation Basis |
|---|---|---|
| HB1 | Required action or maneuver text lost or ellipsized | Essential driving/direction verbs (e.g., `좌회전`/`우회전`), primary CTA verbs, or required operational labels truncated (`...`), clipped, or dropped at `360×800dp @ 1.3×` or any target viewport. |
| HB2 | CTA hierarchy inversion or stop-verb conflict | A stop/cancel action steals the Primary filled treatment from the forward-progress action, or 3+ competing stop/cancel actions appear on the same sheet/screen. |
| HB3 | Map or primary canvas crush | Visible map/live canvas `< 40%`, `> 15%` relative visibility drop vs the pinned latest shipping/installed baseline (`100 * (base - cand) / base > 15` in unrounded native px `[start, end)` intervals), or opaque/stacked chrome obstructing route paths, markers, or core live content. |
| HB4 | State-triggered button teleportation or 2-line collapse | Controls jump between top and bottom bars across UI states, or single-line action buttons collapse into cramped 2-line or borderless text. |
| HB5 | Baseline telemetry loss, mode contradiction, or night contrast failure | Silently dropping approved baseline metrics/affordances (e.g., earnings, delay safety, expandable list, slim zoom rail), showing contradictory mode labels, or failing dark/night surface contrast so controls blend into the background or appear disabled. |
| HB6 | Approved visual asset omitted, substituted, or flattened | Dropping, replacing, or flattening any owner- or brief-named approved visual asset (e.g., verified cockpit WebPs, tactile bezels, pinned reference art) in violation of [`WORKFLOW.md` §6](../../../extensions/design-workflow/WORKFLOW.md). |
| HB7 | Vertical breathing-room collapse or hit/content overlap | Vertical gap `<= 6dp` between drag handle, header, info blocks/rows, or primary action bar (especially at `1.3×` Korean font scale), OR any positive hit/content overlap (including expanded control hit bounds intruding into a non-interactive row or adjacent control). |

## 2. Major Checks

Each cited Major finding increments `major` by `1` (`hard == 0 && major > 0` -> pass `REVISE` / `REVISE` -> `overall: "NEEDS WORK"`).

1. **Archetype budget miss above hard floor** (thresholds owned by [`mobile-craft-v4.md`](../../frontend/references/mobile-craft-v4.md) §1, evaluated in unrounded native px `[start, end)` intervals):
   - Map-First coexist visible map `40% <= pct < 45%`, or Map-First solo `< 60%`.
   - HUD / Cockpit live operational band union `< 70%` (NOT dial-only; excludes static branding banners and dead gaps) or scrollable main cockpit wall.
   - Compact Tabbed Settings `> 4` tabs or scrolling all tabs together; Dashboard live data union `< 60%`; Landing lacking a single clear above-the-fold CTA.
2. **Vertical rhythm & touch floor shortfall above hard floor** (per [`mobile-craft-v4.md`](../../frontend/references/mobile-craft-v4.md) §3):
   - Vertical gaps `> 6dp` and `< min` (`< 10dp` handle->header or inter-block; `< 12dp` content->action bar; `< 16dp` horizontal side margins).
   - Korean `line-height < 1.35×`, Android interactive touch target `< 48×48dp`, or interactive neighbour separation `< 8dp` (non-waivable by D4).
3. **Decorative action symbols on buttons**:
   - Unnecessary symbols across **all** mediums — **Unicode glyphs**, **SVG icons**, **bitmaps**, **Canvas drawings**, and **drawn strokes** — attached to buttons whose text is already clear (e.g., `✓ 픽업 완료`, `↗ 외부 내비`).
   - **Exemptions (do NOT flag):** icon-only controls with accessible names (`•••`, close, back, mute), directional maneuver arrows paired with guidance text (`↰`/`↱` + text), WCAG E3 non-color-alone status indicators (`✓ 지연 안전`), and disclosure chevrons (`▾`/`▸`).
4. **Redundant chips & filler cards**:
   - Decorative static badges/pills without live state, duplicate summary cards repeating table/sheet facts, empty stat-tile walls, or nested wrapper boxes where whitespace suffices.
5. **App-owned dead inset bands**:
   - Empty top/bottom system-bar letterbox bands on full-bleed canvases (e.g., root `Column.safeDrawingPadding()` traps), or double-counted/clipped `ModalBottomSheet` bottom insets across gesture navigation, 3-button navigation, or IME states (per [`mobile-craft-v4.md`](../../frontend/references/mobile-craft-v4.md) §2).
6. **Developer-dashboard wall**:
   - Top 3-tab wall plus giant fixed summary card, 9-section unsegmented scroll dump, or developer-debug scaffolding shipped on a commercial consumer or pro surface.
7. **Geometric precision (arc/dial centering & concentric radii)**:
   - **With programmatic/layout metadata:** arc or dial center offset `> 1 native px`, OR nested parallel rounded corners violating `|r_inner - max(0, r_outer - inset)| > 1 native px` (exempt intentionally cut/chamfered corners).
   - **Vision-only inspection (no coordinate metadata):** flag visibly misaligned arc/dial centers or visibly broken nested concentricity (exempt cut corners).

## 3. `tastecheck` Craftsmanship Preservation Guard

Before flagging density, material detail, or visual richness, distinguish **pro-tool craftsmanship** from **AI slop**:

- **Preserve (never flag for removal):**
  - Required content listed in the screen brief or pinned shipping baseline.
  - Approved visual assets protected under **HB6** / [`WORKFLOW.md` §6](../../../extensions/design-workflow/WORKFLOW.md) (verified cockpit renders, tactile bezels, instrument depth, brand marks).
  - High-density operational telemetry and purposeful compact controls on pro tools, dashboards, or cockpits when legibility, contrast, touch floors, and archetype spatial budgets hold.
- **Flag (genuine slop/noise):**
  - Empty decorative wrappers, static vanity badges, repeated summary boxes, decorative button symbols, dead inset bands, and unrequested developer-debug walls.

## 4. Unified Grading Schema (`WORKFLOW.md` §4 Reconciled)

No subjective 100-point numeric scores, no arbitrary taste rankings, and no relaxation of any of the 82 HIG items in [`hig-checklist-a-j.md`](hig-checklist-a-j.md).

### Citation, Deduplication & Non-Offset Rules

- **Cited defects only:** Every `[product]` defect (`HB1`–`HB7`, Major check, or HIG `[product] [defect]`) must cite `(capture, state, rule, component/region)` with concrete observed evidence. Each unique cited defect adds `1` to `(hard, major)`.
- **Deduplication:** Merge identical findings across Pass A and Pass B by the exact 4-tuple **`(capture, state, rule, component/region)`** before computing final totals.
- **Uncited observations -> `[evidence]`:** Any claim lacking a concrete capture/region/rule citation is classified as `[evidence]` (never counted as a product pass or product defect; requires citation or re-capture).
- **Zero offset:** Positive observations (`WHAT IS GOOD` / preservation confirmations) **never offset**, cancel, or downgrade any `hard` or `major` defect.
- **HIG linkage:** A HIG `[product] [defect]` that matches `HB1`–`HB7` increments `hard`; any other HIG `[product] [defect]` increments `major`; pure `[taste]` findings (when no concrete reference forbids deviation) add `0` to `(hard, major)` and are recorded without blocking `PASS`.

### Deterministic Per-Pass & Overall Mapping

Each pass emits `{ "verdict": "PASS" | "REVISE" | "FAIL", "band": "CLEAR" | "REVISE" | "BLOCKED" | "INCOMPLETE" }` alongside `(hard, major)` counts. Synthesis maps the merged result to `overall: "GOOD" | "NEEDS WORK" | "NEEDS HUMAN REVIEW"`:

| Condition (after deduplication) | Per-Pass `verdict` | Per-Pass `band` | `overall` |
|---|---|---|---|
| `hard > 0` (any cited `HB1`–`HB7` or hard HIG defect) | `FAIL` | `BLOCKED` | `NEEDS WORK` |
| `hard == 0` and `major > 0` (any cited Major or HIG `[product] [defect]`) | `REVISE` | `REVISE` | `NEEDS WORK` |
| Incomplete evidence (missing capture/baseline, failed inline probe, refused read, unverified changed flow, or blocking `[evidence]`) | `REVISE` or `FAIL` | `INCOMPLETE` | `NEEDS HUMAN REVIEW` |
| `hard == 0`, `major == 0`, complete fresh evidence, and **both** Pass A and Pass B return `PASS` | `PASS` | `CLEAR` | `GOOD` |

- `REVISE`, `FAIL`, `BLOCKED`, or `INCOMPLETE` on **either** pass never produces `overall: "GOOD"`.
- Self-critique (`frontend` §3) may block handoff using this rubric, but **never grants `PASS` or `GOOD`** — only independent Pass A + Pass B (`omo-native-qa-executor`) on the same fresh build own `GOOD`.
