# Mobile, Compose & Korean Craft Reference (v5.0 SSOT)

Canonical mobile, Android Jetpack Compose / Material 3, dense Korean (`1.3×`), and commercial-reference breakdown rules routed from `../SKILL.md` and `../../../extensions/design-workflow/WORKFLOW.md` Step 3->4. Lock the archetype, spatial budget, and owner-approved mockup or pinned latest shipping/installed BEFORE baseline before coding.

## 1. App Archetypes & Viewport Budgets

Measure occupancy, obstruction, and regression in **native px** with half-open **`[start, end)`** intervals and **unrounded** arithmetic until final comparison. Declare one primary archetype per screen in `DESIGN.md` or the brief before coding.

| Archetype | Minimum Hero / Live Union | Hard Floor & Structural Guard | Allowed Chrome & Banned Patterns |
|---|---|---|---|
| **Map-First** (delivery, nav, mobility) | Solo: **`>= 60%`** (**`65%`** pref)<br>Coexist (offer/panel+sheet): **`>= 45%`** | Hard fail: **`< 40%`** map.<br>Drop: `100*(base-cand)/base > 15`.<br>Corridor: `100*(bottomSheetTop - lowestCentralTopOverlayBottom)/viewportHeight`. | Allow floating guidance/status pills, slim edge rail, collapsible sheet. Ban top 3-tab walls, fixed giant summary cards, shrinking map below floor. |
| **HUD / Cockpit** (vehicle, exhaust, telemetry) | **`>= 70%`** vertical union of live operational bands | **NOT dial-only**: live status strip, primary dial/instrument, live meters/values, active controls; excludes static branding banners, dead gaps, decorative bands, unrelated nav. **`0` scroll wall** on main cockpit. | High-contrast single visual focus with compact quick controls. Ban scrollable settings walls, decorative phone frames, stacked modals on HUD. |
| **Compact Tabbed Settings** | **`2–3`** pref (**`<= 4`** max) | **Selected body scroll only**: header/close and tab strip stay fixed; never scroll all tabs together. | Purpose-split tabs with inline disclosure for secondary tuning. **Ban 9-section wall** (unsegmented scroll dumps). |
| **Dashboard** (admin, ops, telemetry) | **`>= 60%`** live data union | Live charts, tables, and actionable metrics carry the viewport; no empty scaffolding. | Pro-tool density. Ban decorative badge grids, empty stat-tile walls, debug dumps. |
| **Landing** (marketing, product intro) | **Single CTA** above fold | One dominant primary action and clear narrative order. | Ban multi-CTA header clutter and 3-column generic card grids. |

### Interval & Formula Discipline

- Represent vertical bands as half-open `[top, bottom)` in native px (`height = end - start`). Merge overlapping intervals before summing live unions (HUD/Cockpit, Dashboard) so shared borders or overlays are never double-counted.
- Measure `lowestCentralTopOverlayBottom` excluding thin edge-anchored side rails; compare **Before/After** against the pinned latest shipping/installed baseline (`base`) without intermediate rounding.

## 2. Android Jetpack Compose Edge-to-Edge & Window Insets

1. **Activity opt-in**: Call **`enableEdgeToEdge()`** in **`Activity.onCreate()`** before `setContent { ... }` so system bars draw transparently.
2. **Ban root `Column.safeDrawingPadding()` on full-bleed canvases**: Never apply `Modifier.safeDrawingPadding()` or full-window system-bar padding to the outer root of `Map-First` or full-bleed `HUD/Cockpit` screens (prevents dead top/bottom letterbox bands).
3. **Per-overlay inset ownership**:
   - Let the map or instrument background fill the window (`Modifier.fillMaxSize()`).
   - Apply **`statusBarsPadding()`** only to top overlays, **`navigationBarsPadding()`** only to bottom overlays/docks/sheet footers, and **`displayCutoutPadding()`** near cutouts or landscape edges.
   - On standard scrollable screens, pass `Scaffold`'s `innerPadding` cleanly to the scrollable body without stacking extra outer system-bar padding.
4. **`ModalBottomSheet` inset contract (no double-count)**:
   - Set **`contentWindowInsets = { BottomSheetDefaults.modalWindowInsets }`** AND apply inner bottom **`navigationBarsPadding()`** inside sheet content so footers clear system bars without double-counting inset height.
   - Verify alignment across **gesture navigation** (pill clearance without floating gap), **3-button navigation** (actions clear system keys), and **IME** (keyboard open/closed without clipping or detached gaps).

## 3. 1.3× Korean Text Rhythm & Platform Touch Targets (`360×800dp @ 1.3×`)

Validate every mobile/Korean screen at **`360×800dp @ 1.3×`** font scale before handoff:

- **Android 14+ nonlinear font metrics**: API 34+ scales `sp` nonlinearly; measure actual rendered text bounds and line boxes at `1.3×`, never `sp * 1.3`.
- **Korean line height**: Keep **`line-height >= 1.35×`** on Korean body, metadata, and multi-line labels so Hangul strokes and numeric/diacritic pairs never collide.
- **Vertical & horizontal rhythm floors (`dp`)**: drag handle -> header **`>= 10dp`** (**`12dp`** pref); inter-block gap **`>= 10dp`** (**`12dp`** pref); content -> primary action bar **`>= 12dp`** (**`14dp`** pref); horizontal side margins **`16dp`**.
- **Touch targets & HIG:D1/D4 platform authority**:
  - **Android (mandatory, zero exceptions)**: interactive targets **`>= 48×48dp`** AND adjacent interactive separation **`>= 8dp`** on actual touch-dispatch bounds. Compact layouts never waive these floors; bounding-box shortcuts never exempt annulus/perimeter hit checks.
  - **iOS & Web (`HIG:D1` / `HIG:D4`)**: **`HIG:D4` is NOT a density mode.** On iOS (`>= 44×44pt`, `8–12pt` default separation) and Web (`>= 44 CSS px` touch; `>= 24×24 CSS px` pointer per WCAG 2.5.8), `HIG:D4` is a **permission, not an obligation**, for adjacent bar buttons only: adjacent bar buttons **MAY** touch with continuous, non-overlapping hit areas OR stay separated. Both touching non-overlapping and separated compliant bars pass; overlapping hit areas always fail. `HIG:D4` never waives Android's `>= 48×48dp` target and `>= 8dp` separation mandate.
- **Outer / Ink / Hit bounds discipline**: Track **outer** layout box, **ink** painted fill/glyph bounds, and **hit** touch-dispatch bounds. Any positive hit/content or hit/control overlap (including expanded `48dp` hit bounds intruding into a non-interactive row) is an **HB7** defect; give the control a dedicated band or taller row.

## 4. Decorative Button Symbol Ban

Governs **all** symbol mediums: **Unicode glyphs**, **SVG icons**, **bitmaps**, **Canvas drawings**, and **drawn strokes**.

- **FORBIDDEN** when button text is already clear and the symbol adds no live state, disclosure, or maneuver affordance (e.g., **`✓ 픽업 완료`** -> `픽업 완료`, **`↗ 외부 내비`** -> `외부 내비`), preventing clutter and `360dp @ 1.3×` horizontal waste.
- **ALLOWED** only when carrying meaning text alone does not supply:
  - **Icon-only controls** with accessible names (`contentDescription` / `aria-label`): e.g., **`•••`**, close, back, mute.
  - **Directional maneuver arrows paired with guidance text**: e.g., **`↰` / `↱` + text**.
  - **WCAG E3 non-color-alone status indicators**: e.g., **`✓ 지연 안전`**.
  - **Disclosure chevrons** (`▾` / `▸`) signalling expand/collapse or drill-in.

## 5. Asset Preservation & Hard-Gate Linkage

Resolve canonical enforcement through the hub and active visual-qa rubric without duplicating hard blockers:

- **Approved Asset Preservation**: Follow [`WORKFLOW.md` §6](../../../extensions/design-workflow/WORKFLOW.md) and canonical **HB6** routed via [`../../visual-qa/SKILL.md`](../../visual-qa/SKILL.md). Every owner- or brief-named approved visual asset (verified cockpit WebPs, bezels, pinned reference art) ships verbatim — never omit, substitute, or flatten.
- **Asset provenance & baseline lock**: Log assets in `DESIGN.md` `Assets` per `WORKFLOW.md` §2; lock an owner-approved mockup or pinned latest shipping/installed BEFORE baseline per `WORKFLOW.md` Step 3->4.

## 6. Commercial & Mobile Reference Breakdown -> 5-Line Brief

When analysing a shipped mobile or commercial reference (replacing memory-repo reference-app skills), break it into five observable dimensions before coding and funnel each into the 5-line brief's **`reference disposition` (`adopt` / `modify` / `exclude` + cited evidence)** (`WORKFLOW.md` Step 3, `../SKILL.md` §1):

| Dimension | Inspect & Cite | Brief Disposition Target |
|---|---|---|
| **Hierarchy** | Primary CTA prominence, reading order, archetype live-union occupancy | `adopt` / `modify` / `exclude` + viewport/archetype evidence |
| **Typography** | Scale steps, Korean `line-height >= 1.35×`, single-line/wrap bounds at `360×800dp @ 1.3×` | `adopt` / `modify` / `exclude` + text-box/HB1/HB4 evidence |
| **Spacing** | Side margins (`16dp`), handle/inter-block/action-bar floors, concentric radii | `adopt` / `modify` / `exclude` + dp token evidence |
| **States** | Default/pressed/disabled/loading/error, gesture/3-button/IME insets, platform hit bounds | `adopt` / `modify` / `exclude` + state/hit-box evidence |
| **Assets** | Owner/brief-approved renders/bezels/icons (HB6) vs decorative slop/badges | `adopt` (HB6) / `modify` / `exclude` (Left out on purpose) |

Never paste raw HTML/CSS or external templates from a reference; keep `required content` and HB6 assets intact.
