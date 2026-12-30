# HIG Checklist v5 (A–J, 82 items)

Platform baseline distilled from Apple's Human Interface Guidelines and `frontend`. Check the entire capture matrix and fix issues before dispatch; independent reviewers repeat their sections: Pass B A–F (49), Pass A G–J (33). Both apply the [commercial rubric](commercial-rubric-v5.md).

For every condition cite a named capture and observation: PASS or FAIL. No instance: N/A with reason **and observed evidence**. Cannot produce or observe: UNVERIFIED with reason, never PASS or N/A. Use [state and flow evidence](behaviour-evidence.md) for H12–H19. `(mac)` means macOS desktop; `(phone)` means compact phone (390 web captures); unmarked checks apply everywhere unless scoped.

**A. Layout and alignment**
- A1 Center content intentionally or anchor to a grid; no isolated top-left content on an otherwise empty canvas.
- A2 Backgrounds and scrolling layouts reach display edges, without stray insets.
- A3 Symmetric margins; prose measure 65–75 characters on desktop, at least 45 on phone.
- A4 (phone) Inset bars and content clear of the home indicator, notch and status bar.
- A5 (phone) Overlay scrollbars; no reserved right gutter.
- A6 One scroll owner per region, no nested same-direction scrolling. Sticky/floating bars stay legible over all underlying content through scroll end.
- A7 Align related edges; use the spacing scale for gaps.
- A8 Visibly group related items; keep clear space around and between controls.
- A9 At 390, one readable column with no horizontal scroll of primary content. No clipping or overlap at 1440/1920 or with empty content, long labels or unbroken strings. In narrow and Korean frames hints and badges clear labels; actions stay beside associated controls.
- A10 Signal more content beyond the viewport (partial item, fade, chevron).
- A11 (mac) Nothing important only at the bottom edge. At minimum window size toolbar and content stay legible; collapse the sidebar as the window narrows.
- A12 Web/app only (TUI, print, figure N/A). For each changed screen or region require a `Layout:` line in `DESIGN.md`, or in the change description if that file is absent. Capture must match the named structure. Probe actual scrollers per viewport, even after a logged skip. The logged owner must be the main scroller; others must be nested for their own content (code, dropdown, composer) or explicitly named. Missing line, wrong pattern/owner, unexplained sibling or declared anti-pattern present = FAIL.
- A13 Computed spacing above a section heading ≥1.5× below it; between groups ≥2× within a group. If the chosen style route sets another rhythm and the deviation is recorded in the brief or `DESIGN.md`, enforce that value.

**B. Hierarchy**
- B1 Exactly one prominent primary action per view, accent on background not glyph; distinguish peers by style, never size.
- B2 Use destructive styling for destructive actions; neither destructive nor Cancel is the Enter default.
- B3 Plain descriptive title on every screen/window, not the app name; toolbar title around 15 characters.
- B4 Most important content leads reading order at top/leading; secondary detail does not crowd it.
- B5 One or two accents per screen, never decorative. Toolbars and tab bars stay monochrome over colorful content.
- B6 Use weight, size and color for hierarchy in both themes; at most two typefaces.
- B7 Web/app only (TUI, print, figure N/A). Match the brief: named primary is the sole prominent control, priorities 1–3 all appear in that reading order within the first viewport, nothing "left out on purpose" appears. Missing brief on a new/changed screen = FAIL; unchanged audit without brief = N/A.
- B8 Computed type: each used heading step (display through h3 and smallest heading to body) differs by ≥1.25×. Closer body-family roles (lead, body, small, caption, label) differ by weight, color or case. Display ≤6rem; tracking ≥-0.04em. Enforce the brief's chosen route scale or tracking instead where specified.

**C. Text and copy**
- C1 At 390, body ≥17 pt-equivalent, secondary ≥15 pt. Desktop body ≥14 px; no thin weights at small sizes.
- C2 No raw ISO timestamps, internal IDs, enums or engine strings where a sentence belongs. Times are relative and local.
- C3 Outcome verbs for actions; nouns for tabs and segments; consistent capitalization. Never default a question to "OK". (mac) Append an ellipsis when more input is needed.
- C4 Deliberate wrapping or ellipsis only where allowed (HB1). No clipped glyphs or descenders, no overlap at large text or 200% zoom; headings stay under four lines.
- C5 Inspect every CJK page: no stranded particle/ending, short clause split from predicate, broken word, connective, auxiliary, citation or English parenthetical. No orphaned final syllables, detached labels, clipped descenders or tofu under stress. TUI wide columns and box borders align.
- C6 Empty/error messages explain what happened and what to do next, near the affected object and without blame.
- C7 Every field has a visible label. Placeholder shows expected format and is never the only label.
- C8 Useful labels (IDs, errors, addresses, paths) are selectable.

**D. Touch and pointer targets**
- D1 iOS ≥44×44pt, default neighbor spacing 8–12pt. Web touch ≥44×44 CSS px; pointer-only ≥24×24 CSS px with ~10 px beyond the glyph. For iOS/Web adjacent bar buttons see D4. Android **≥48×48dp and ≥8dp separation** on actual dispatched hits, zero exceptions. Never overlap unrelated content or controls.
- D2 (phone) Tab bar ~49 pt plus safe area; icon above one-word label; every tab visible and enabled, active tab matches route.
- D3 Toolbar: at most three groups, standard back/close glyphs, one prominent primary action at trailing end. Group text actions apart from glyph actions.
- D4 Adjacent bar buttons on **iOS/Web MAY** have continuous hit areas; permission, not obligation. Touching without overlap and separated both pass; overlap always fails (HB7). D4 is **not a density mode**. Android still requires **≥48×48dp and ≥8dp separation**, no exceptions.

**E. Contrast, color and themes**
- E1 Capture light/dark as a pair. Both render correctly with legible icons; no light-only asset glows in dark.
- E2 WCAG AA both themes: ≥4.5:1 body, ≥3:1 large text, icons and control edges, including placeholders and disabled states.
- E3 No meaning by color alone. Pair status color with a glyph, label or shape; focus has a non-color cue.
- E4 No color has two meanings; keep status colors consistent across surfaces.
- E5 Translucent surfaces keep text legible over all scrolled content; use blur or vibrancy, not plain alpha fill.
- E6 Follow system theme; an in-app theme selector also offers System.
- E7 On tinted or colored surfaces, secondary text uses that hue's shade or reduced-alpha foreground, never neutral gray. Shadows have nonzero y-offset and soft blur, not zero-offset colored glow unless the brief requests glowing-border cards.

**F. Consistency and brand**
- F1 One icon family, consistent stroke, weight and size; match adjacent text weight; no emoji icons.
- F2 Use token scales for spacing and radii. Nested round corners share centers within 1px; check effective radii separately (Major #7).
- F3 Shared components look alike across consumers. Verify the fix on every sibling route or app.
- F4 Preserve all owner brand elements (logo, wordmark, stage badge) untouched. No extra branding, persistent logo in content or branding-only launch screen.
- F5 Selected/active = background wash plus glyph. Focus-visible ring for fields, row highlight for lists. No colored accent side border to mark state.
- F6 Standard glyphs in standard places for share, close, back, search, more and other standard actions.
- F7 System shapes for windows, sheets and popovers; one sheet or popover at a time. Popover arrow points to its source; only alerts may overlay it.
- F8 Both web themes: design selection, caret, visible scrollbar, focus ring, link underline offset and tabular numerals for changing/aligned numbers. No browser defaults. Capture selected text and a focused field.
- F9 No generated scaffolds: kicker above heading, icon tile over heading in equal-size card grids, decision-free hero metric, nested card or monospace as a technical costume. Only explicit requests recorded in the brief or chosen route exempt that scaffold.

A13, B8, E7, F8 and F9 are adapted from the craft floor of [pbakaus/impeccable](https://github.com/pbakaus/impeccable) (Apache-2.0, Copyright 2025 Paul Bakaus); the license and the list of changes are in the `frontend` skill's `ATTRIBUTION.md` section 6. v5 condenses the checks and clarifies platform boundaries.

**G. Motion and feedback**
- G1 Animate for interaction, state change or arrival. No motion on non-interactive elements, meaningless hover or permanent loops. Only a brief-requested ambience background may loop on its decorative layer while visible: start via IntersectionObserver, stop off-screen or on visibility loss (`visibilitychange`), show one static frame under reduced motion.
- G2 Interpolate moving/resizing surfaces from old geometry to new. Exit mirrors entry; no reflow under the pointer.
- G3 Interruptible motion: mid-flight input retargets smoothly without snapping. Never gate input on animation.
- G4 Under `prefers-reduced-motion` replace position, scale and depth movement with cross-fades. Keep fades, progress and gesture tracking; never animate blur.
- G5 Acknowledge presses in the same frame; spinner only past ~1s. Progress moves evenly; no spinner-to-bar swap or early jump to 90%.
- G6 First paint is the real first screen, not a branded splash. No layout shift after load.
- G7 No flashes, strobes, viewport-filling slow oscillation (~0.2 Hz) or motion interfering with reading.

**H. States**
- H1 Each view has empty, loading, error and offline states. Empty offers the next action.
- H2 Show loading feedback immediately (placeholder/skeleton); spinner only past ~1s with a short specific description. Stalled indicator = FAIL.
- H3 Report failure and cause beside the object. Success shows in changed state; toast only outcomes invisible in place. No alerts for routine/undoable actions or at launch.
- H4 Non-scrolling alerts: title states situation, message ≤2 short sentences, outcome verbs not "OK". Destructive choice uses destructive styling and always offers Cancel.
- H5 Every control shows hover (pointer), pressed, focused and disabled states. Disabled is dimmed but legible. Toggle on/off differ beyond color.
- H6 One sheet/modal at a time; visible Cancel or Back beside Done. Grabber on resizable sheets. Confirm unsaved changes before dismissal.
- H7 Allow cancellation of long operations when safe; warn before consequential cancellation.
- H8 Ask permission/consent in context, at launch only if core. Explain data use. Pre-prompt has one button opening the system prompt and no bypass.
- H9 Defer sign-in until needed; state benefit and name authentication method. No license text in onboarding. Mask passwords and never prefill them.
- H10 One search location, scope in placeholder or scope bar, recents or suggestions.
- H11 Settings labels say what ON does. No duplicate system-wide settings. (mac) Title names visible pane.
- H12 Held and failed reads show unknown with retry, never false empty, zero, signed out or "none".
- H13 On settlement header, row, badge, count, button and toast agree. Prior spinner/loading text, error, notice, form and dialog are gone, not covered. No late reopening.
- H14 Pending ends in success, failure or a deadline message with a way out.
- H15 Switch: hold A, select and load B, release A last. Response applies only to its requesting target. B retains its data and selection; no A data, dialog or error.
- H16 Re-entry restores state, data and controls; saved results persist and discarded ones stay gone. Check reload/restart, reopen, back, forward, cold deep link and synced second window/device.
- H17 Repeat while held: exactly one request; show reason for refusal. Retry after refusal sends a fresh request. Navigate away, close dialog or close window mid-request: complete or report non-completion on return, never silent loss.
- H18 Across refetch and state change compare selection, input, focus, scroll and working-region box before, while held and after. No unintended change. Requested moves land in layout without resetting input or selection.
- H19 First-use walk at every changed step: identify next task and first apparent control, predict outcome from label, activate, verify visible result. Actionable-looking controls must work.

**I. Keyboard and accessibility**
- I1 Visible focus ring on every interactive element, tab order follows reading order. No unrequested focus moves or default destructive/approve focus.
- I2 Escape closes topmost modal, popover or menu. Enter invokes non-destructive default. Preserve standard shortcuts (Cmd-, settings; Cmd-Z undo).
- I3 Accessibility tree: name inputs, name and tooltip icon-only controls, describe meaningful images, provide landmarks.
- I4 Every gesture has a control alternative. Swipe-dismissable sheet has close; swipe actions also in a menu.
- I5 Autoplay media shows pause and stop. No autoplay audio.

**J. Platform specifics**
- J1 (mac) System window chrome, every toolbar action also in menu bar, Cmd-, opens settings titled by pane. Split dividers 1 pt; sortable headers for value columns. Reveal controls after hover intent, hide on pointer exit.
- J2 (phone) Sheet instead of popover at compact width. Large title collapses on scroll. Match `inputmode` to data (numeric, email, URL).
