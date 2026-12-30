# Commercial Visual Quality Rubric (v5)

Both independent passes apply **every** HB, Major check and `tastecheck` to every required capture and state. Also run the [82 HIG items](hig-checklist-v5.md): A owns G–J (33) and preservation; B owns A–F (49) and CJK. See [WORKFLOW §4, §6](../../../extensions/design-workflow/WORKFLOW.md) and [mobile craft §§1–4](../../frontend/references/mobile-craft-v5.md) for grading, asset and layout contracts.

## 1. Hard blockers

Never waive, downgrade or offset a blocker. Test each trigger independently, even after another has fired. Measure occupancy in half-open native px `[start,end)` intervals; merge overlapping bands before summing. Never round before comparison.

| ID | Hard defect if any listed trigger occurs |
|---|---|
| HB1 | At any target viewport, including `360×800dp @ 1.3×`, a required maneuver verb (`좌회전`, `우회전`), primary CTA verb or operational label is truncated/ellipsized, clipped or missing. |
| HB2 | Stop/cancel takes the filled primary style from the forward action, or at least three stop/cancel actions compete on the same screen or sheet. |
| HB3 | Visible map/live primary canvas `< 40%`; relative visibility drop `100*(base-candidate)/base > 15` vs pinned latest shipping/installed build; **or** opaque/stacked chrome obstructs a route, marker or core live content. Test all three: equality at 40% or 15% is not that defect. Missing/zero base leaves the drop UNVERIFIED. |
| HB4 | Controls jump between top and bottom bars across states, or an intended single-line action collapses to cramped two-line or borderless text. |
| HB5 | An approved baseline metric or affordance silently disappears (earnings, delay safety, expandable list, slim zoom rail); mode labels contradict each other or reality; or poor dark/night contrast makes controls blend into the background or look disabled. |
| HB6 | An approved visual asset named by owner or brief is omitted, substituted or flattened. Check each by name, identity and depth: cockpit WebPs, tactile bezels, brand marks, pinned art. |
| HB7 | Vertical gap `<= 6dp` between handle/header, header/info, info rows/blocks or content/primary action bar (especially Korean 1.3×). Independently, **any positive intersection** of a hit area with unrelated content (even a non-interactive row) or another control is hard. Include expanded targets. Edge contact alone is not overlap. |
| HB8 | **Cross-Screen Component & Style Consistency:** Across sibling tabs or screens of the same app (e.g. Home vs Explore/Discovery/Favorites), an identical-role UI element (search bar, filter chips, section header, content card, bottom bar, or corner-radius/border/spacing/color tokens) uses a divergent shape, raw primitive (`OutlinedTextField`, `<input>`, ad-hoc card, or hardcoded `Color(0x...)`/`#RRGGBB` outside theme/allowlisted brand files) instead of the single shared component/token system. **Never waive or downgrade to `minor`.** |

Keep outer, painted and actual hit bounds separate. For annular controls check the dispatched perimeter and shortest separation, not enclosing rectangles. Missing dispatch evidence is UNMEASURED → UNVERIFIED, not an exemption.

## 2. Major checks

1. **Archetype budget miss above the hard floor.** Map-First coexist `40% <= visible < 45%`, solo `< 60%`; HUD/Cockpit live operational band union `< 70%` (not dial-only; exclude static branding and dead gaps) or a scrollable main wall. Compact Tabbed Settings over four tabs or scrolling all tabs together; Dashboard live data union `< 60%`; Landing without exactly one clear primary CTA above the fold.
2. **Rhythm and touch.** Above HB7's 6dp floor, vertical gap `< 10dp` handle to header or between blocks, `< 12dp` content to action bar. Either side margin `< 16dp`; Korean `line-height < 1.35×`. Android requires actual hit width and height each `>= 48dp` and interactive separation `>= 8dp`, **zero exceptions**, including bar buttons. D4 is not a density mode.
3. **Decorative action symbols.** Flag unnecessary symbols on already clear text buttons (`✓ 픽업 완료`, `↗ 외부 내비`), whether Unicode, SVG, bitmap, Canvas or drawn strokes. Do **not** penalize accessible named icon-only controls (`•••`, close/back/mute), directional maneuver arrows with guidance (`↰`, `↱`), E3 non-color status cues (`✓ 지연 안전`) or meaningful disclosure chevrons (`▾`, `▸`).
4. **Redundant chips and filler.** Static vanity badges/pills without live state, summary cards repeating sheet/table facts, empty stat-tile walls, empty wrappers or nested boxes where spacing suffices.
5. **Dead insets.** App-owned empty top/bottom system-bar bands on full-bleed canvases (e.g. root `Column.safeDrawingPadding()`), or double-counted bottom insets or clipped `ModalBottomSheet` footers. Check gesture, 3-button and IME states separately.
6. **Developer-dashboard wall.** Top three-tab wall plus giant fixed summary card, nine-section unsegmented scrolling dump, or debug scaffolding shipped on a consumer or pro surface.
7. **Geometric precision.** With layout metadata, flag arc/dial center offset `> 1 native px` or nested parallel rounded corners with `abs(r_inner - max(0, r_outer - inset)) > 1 native px`. Use effective radii after clamping; also check corner centers in common coordinates within 1px (F2). Without coordinate metadata flag visibly misaligned arc/dial centers or visibly broken concentricity. Exclude intentional cut/chamfered corners.

## 3. `tastecheck` — Craftsmanship Preservation Guard

Before flagging richness, detail or density:

- **Preserve** every required item in the brief or pinned shipping baseline. Keep HB6 assets, instrument depth, brand elements and HB5 telemetry/affordances intact. Never merge away named content. Do not strip dense operational telemetry or purposeful compact controls from pro tools, dashboards or cockpits when legibility, contrast, touch floors and spatial budgets hold.
- **Flag** genuine noise: empty decorative wrappers, static vanity badges, repeated summaries, ornamental button symbols, dead inset bands and unrequested debug walls. A model preference alone never authorizes deletion.

## 4. Unified Grading Schema

No numeric scores or taste rankings; no HIG relaxation. Record every applicable atom per pass, case, region and state, with named capture and concrete observation. No instance: N/A only with reason **and observed evidence**. Unproduced, unobservable or unmeasured: UNVERIFIED with reason. Missing obligation or missed required detection: MISS even if another blocker fired.

- Cite `(capture, state, rule, component/region)` for every `[product]` defect. **Only the report** merges identical four-tuples across passes; retain links to all contributing atoms and pass evidence. Count each unique cited defect once. HB or a matching HIG defect adds 1 hard; Major or other HIG defect adds 1 major. Never cancel a defect with praise.
- Missing citation: `[evidence]`, neither product pass nor defect; cite or recapture. Record pure `[taste]` separately, zero weight, non-blocking. No taste exemption for deviations from a concrete reference.

| Condition | Pass verdict | Band | Overall |
|---|---|---|---|
| `hard > 0` | FAIL | BLOCKED | NEEDS WORK |
| `hard == 0 && major > 0` | REVISE | REVISE | NEEDS WORK |
| Missing capture/baseline, failed inline probe, refused read, unverified changed flow, coverage gap or blocking evidence issue | REVISE or FAIL | INCOMPLETE | NEEDS HUMAN REVIEW |
| Zero hard and major, complete fresh evidence and both passes clear | PASS | CLEAR | GOOD |

Keep confirmed hard FAIL/BLOCKED alongside any HOLD, timeout or INCOMPLETE; never erase it. Neither incomplete evidence nor a non-clear pass can yield GOOD. Self-critique may block handoff but never grant PASS or GOOD. Only independent Pass A and Pass B (`omo-native-qa-executor`) on the same fresh build can establish GOOD.
