# Mobile, Compose & Korean Craft Reference (v4.0 SSOT)

Canonical mobile, Android Jetpack Compose / Material 3, and dense Korean (`1.3×`) UI rules routed from `../SKILL.md` and `../../../extensions/design-workflow/WORKFLOW.md` Step 3->4. Lock the app archetype and spatial budget here before writing any UI code, alongside an owner-approved mockup or the pinned latest shipping/installed BEFORE baseline.

## 1. App Archetypes & Viewport Budgets

Measure all occupancy, obstruction, and regression ratios in **native px** using half-open vertical/horizontal intervals **`[start, end)`** and **unrounded** arithmetic until final comparison against thresholds. Declare exactly one primary archetype per screen in `DESIGN.md` or the change brief before coding.

| Archetype | Minimum Hero / Live Union | Hard Floor & Structural Guard | Allowed Chrome & Banned Patterns |
|---|---|---|---|
| **Map-First** (delivery, navigation, mobility) | Solo map: **`>= 60%`** (**`65%`** preferred)<br>Coexist (live offer/panel + sheet): **`>= 45%`** | Hard fail: **`< 40%`** visible map.<br>Baseline drop: **`> 15%`** relative drop (`100 * (base - cand) / base > 15`).<br>Central corridor formula: `100 * (bottomSheetTop - lowestCentralTopOverlayBottom) / viewportHeight`. | Allow floating guidance/status pills, slim edge rail, and collapsible peek/bottom sheet. Ban top 3-tab walls, fixed giant summary cards, and shrinking the map below floor. |
| **HUD / Cockpit** (vehicle, exhaust, live telemetry) | **`>= 70%`** vertical union of live operational bands | **NOT dial-only**: union includes live status strip, primary dial/instrument, live telemetry meters, live values, and active controls; excludes static branding banners, dead empty gaps, decorative background bands, and unrelated navigation chrome. **`0` scroll wall** on main cockpit. | High-contrast single visual focus with compact quick controls. Ban scrollable settings walls, decorative outer phone frames, and stacked modals on the live HUD. |
| **Compact Tabbed Settings** | **`2–3`** preferred tabs (**`<= 4`** max) | **Selected body scroll only**: header/close control and tab strip stay fixed; never scroll all tabs together. | Purpose-split tabs with inline disclosure for secondary tuning. **Ban 9-section wall** (long unsegmented vertical scroll dumps). |
| **Dashboard** (admin, ops, telemetry overview) | **`>= 60%`** live data union | Live charts, tables, and actionable metrics carry the viewport; do not dilute data with empty scaffolding. | High-density pro-tool hierarchy. Ban decorative badge grids, empty stat-tile walls, and developer-debug summary dumps. |
| **Landing** (marketing, product intro) | **Single CTA** above the fold | Clear focal hierarchy with one dominant primary action and narrative ordering. | Ban multi-CTA header clutter and recycled 3-column generic card grids. |

### Interval & Formula Discipline

- Represent every vertical band as a half-open pixel span `[top, bottom)` in native px (`height = end - start`). When computing a union of live bands (HUD/Cockpit or Dashboard), merge overlapping `[start, end)` intervals before summing so shared borders or overlays are never double-counted.
- For **Map-First** central unobstructed height, measure `lowestCentralTopOverlayBottom` (bottom edge of the lowest central top overlay, excluding thin edge-anchored side rails) and `bottomSheetTop` (top edge of the bottom sheet), then evaluate `100 * (bottomSheetTop - lowestCentralTopOverlayBottom) / viewportHeight` without rounding intermediate terms.
- For **Before/After** baseline comparisons against the pinned latest shipping/installed baseline (`base`), flag any map-visibility regression where `100 * (base - cand) / base > 15`.

## 2. Android Jetpack Compose Edge-to-Edge & Window Insets

Full-bleed mobile canvases fail when system bar insets are stacked twice or applied to the wrong container. Follow this contract on every Compose / Material 3 screen:

1. **Activity opt-in**: Call **`enableEdgeToEdge()`** in **`Activity.onCreate()`** before `setContent { ... }` so system bars draw transparently over app content.
2. **Ban root `Column.safeDrawingPadding()` on full-bleed canvases**: Never apply `Modifier.safeDrawingPadding()` (or full-window system-bar padding) on the outer root container of `Map-First` or full-bleed `HUD/Cockpit` screens. Doing so traps the map or cockpit inside dead top/bottom letterbox bands (such as empty 128px status and 63px nav strips).
3. **Per-overlay inset ownership**:
   - Let the map or full-bleed instrument background fill the entire window (`Modifier.fillMaxSize()`).
   - Apply **`statusBarsPadding()`** only to top floating overlays (guidance banners, top status bars, top action pills).
   - Apply **`navigationBarsPadding()`** only to bottom overlays, docks, and bottom sheet interior footers.
   - Apply **`displayCutoutPadding()`** (cutout handling) on overlays that sit near camera cutouts or landscape display edges.
   - On standard scrollable non-full-bleed screens, pass `Scaffold`'s `innerPadding` cleanly to the scrollable body and do not stack extra outer system-bar padding on top of it.
4. **`ModalBottomSheet` inset contract (no double-count)**:
   - Configure `ModalBottomSheet` with **`contentWindowInsets = { BottomSheetDefaults.modalWindowInsets }`** AND apply inner bottom **`navigationBarsPadding()`** inside the sheet content so interactive footers clear the system bar **without double-counting** bottom inset height.
   - Verify rendered sheet alignment across all three Android system states: **gesture navigation** (pill clearance without floating gap), **3-button navigation** (actions never hidden behind system keys), and **IME** (software keyboard open/closed without clipping or detached white gaps).

## 3. 1.3× Korean Text Rhythm & Android Touch Targets (`360×800dp @ 1.3×`)

Korean dense mobile surfaces break first at narrow width with accessibility font scaling enabled. Validate every mobile/Korean screen at **`360×800dp @ 1.3×`** font scale before handoff:

- **Android 14+ nonlinear font metrics**: Android 14 (API 34+) applies nonlinear `sp` scaling (smaller text scales aggressively while large display text caps earlier). Never estimate line heights by multiplying nominal `sp * 1.3`; measure actual rendered text bounds and line boxes at `1.3×`.
- **Korean line height**: Keep **`line-height >= 1.35×`** on Korean body, metadata, and multi-line labels so Hangul syllables, bold strokes, and diacritic/numeric pairs never collide vertically.
- **Vertical & horizontal rhythm floors (`dp`)**:
  - Sheet drag handle -> header: **`>= 10dp`** (**`12dp`** preferred)
  - Inter-block vertical gap (between distinct info rows/blocks): **`>= 10dp`** (**`12dp`** preferred)
  - Content -> primary action bar: **`>= 12dp`** (**`14dp`** preferred)
  - Horizontal side margins: **`16dp`**
- **Touch targets & separation**:
  - Android interactive touch target floor: **`>= 48×48dp`**.
  - Adjacent interactive target separation floor: **`>= 8dp`**.
  - **D4 cannot waive separation**: compact/high-density layout modes (such as D4) may tighten non-interactive vertical rhythm or chrome, but **never waive** the `>= 8dp` separation between interactive controls.
- **Outer / Ink / Hit bounds discipline**:
  - Track three distinct rectangles per control: **outer** layout box, **ink** (painted fill/glyph) bounds, and **hit** (touch-dispatch) bounds.
  - **Hit overlap with a non-interactive row is a defect**: never expand a compact control's `48dp` hit box via negative offsets or oversized padding so it intrudes into an adjacent non-interactive telemetry or info row. Give the control a dedicated band or adjust row height so hit bounds stay isolated and clean.

## 4. Decorative Button Symbol Ban

This rule governs **all** visual symbol mediums on buttons and controls: **Unicode glyphs**, **SVG icons**, **bitmaps**, **Canvas drawings**, and **drawn strokes**.

- **FORBIDDEN** whenever the button text alone is already clear and the symbol adds no live state, disclosure, or directional maneuver affordance.
  - Banned examples: **`✓ 픽업 완료`** (use plain `픽업 완료`), **`↗ 외부 내비`** (use plain `외부 내비`). Adding decorative checkmarks or arrows to self-explanatory Korean action verbs creates visual noise and wastes horizontal space at `360dp @ 1.3×`.
- **ALLOWED** only when the symbol carries functional meaning the label alone does not supply:
  - **Icon-only controls** with an explicit accessible name (`contentDescription` / `aria-label`): e.g. **`•••`** (overflow/more), **close**, **back**, **mute**.
  - **Directional maneuver arrows paired with guidance text**: e.g. **`↰` / `↱` + text** for turn-by-turn navigation cues.
  - **WCAG E3 non-color-alone status indicators**: e.g. **`✓ 지연 안전`**, where the symbol reinforces semantic status alongside text and color so color is never the sole carrier of meaning.
  - **Disclosure chevrons** (`▾` / `▸`) that signal expandable/collapsible state or navigation drill-in.

## 5. Asset Preservation & Hard-Gate Linkage

Do not duplicate hard-blocker definitions here; resolve canonical enforcement through the hub and rubric SSOTs:

- **Approved Asset Preservation**: Follow [`WORKFLOW.md` §6](../../../extensions/design-workflow/WORKFLOW.md) and canonical **HB6** in [`commercial-rubric-v4.md`](../../visual-qa/references/commercial-rubric-v4.md). Every owner- or brief-named approved visual asset (such as verified cockpit WebPs, bezels, or pinned reference art) must ship verbatim — never omit, substitute, or flatten it.
- **Asset provenance**: Log added, reused, or stand-in assets in the `DESIGN.md` `Assets` table per [`WORKFLOW.md` §2](../../../extensions/design-workflow/WORKFLOW.md).
- **Pre-coding baseline lock**: Follow [`WORKFLOW.md` Step 3->4](../../../extensions/design-workflow/WORKFLOW.md) and pair every UI revision against either an owner-approved mockup or the pinned latest shipping/installed BEFORE baseline.
