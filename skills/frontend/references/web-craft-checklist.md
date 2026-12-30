# Web Craft Checklist (Draft Guard & WCAG 2.2 AA)

Companion checklist from `../SKILL.md` for web surfaces (390/1440 viewports, light and dark themes). Apply Draft-guard tells and lint/detect during `## 2. Build`, then complete the WCAG 2.2 AA table in `## 4. Verify` before `/visual-qa`. For mobile native, Jetpack Compose, or Korean 1.3× surfaces, also apply `./mobile-craft-v5.md`.

## Draft guard: tells kept out of the first draft

Keep recurring generated tells out of the first draft instead of deferring them to QA:

- **No coloured side bar on a box (rounded or square) and no accent outline on a rounded card (decorative or state).** Never put a coloured one-side stripe (`border-left: 4px solid <accent>`, `border-l-4 border-indigo-500`, coloured `::before`/`::after` bar, inset `box-shadow` stripe, hard-stop gradient band, or gradient `border-image`) on a card, callout, warning, cover block, stat tile, testimonial, alert, or list row, nor a `>= 2px` accent outline (`border: 2px solid var(--primary)`, `ring-2 ring-indigo-500`, inset ring) on a rounded card, nor an accent underline under a heading, tab, or link (use a neutral 1px rule or accent-ink text). Differentiate cards via tonal surface (low-alpha ink or next surface ramp step), accent-ink heading, leading glyph, or spacing; encode hover/selected/active with multi-alpha washes, check glyph for selection, and tonal layering for focus. Allowed coloured edges: keyboard `focus-visible` rings, form validation states, neutral 1px hairlines/dividers, table rules, and blockquote neutral rules. Applies to pre-existing instances on touched surfaces.
- **Lint before visual QA.** Run `bun $SKILL_DIR/scripts/perfection/check-draft-guard.ts <changed files or dirs>` on every stylesheet, component, HTML file, report, or figure you write (CSS/SCSS/Less, HTML, JSX/TSX, Vue, Svelte, Astro, Tailwind `@apply`/`cva`/`cn`, inline styles, styled-components). Flags stripes above, promotional copy, emoji icons, hype badges, and hard-coded vanity stat numbers. Exit 1 = tell present: remove it.
- **Detect after render.** Run detect at 1440 and 390 with reflow (`references/perfection/detect.md`): `detectPage({ kind: "url", url }, { reflow: true })` or `bun $SKILL_DIR/scripts/detect/cli.ts --reflow <url-or-html-files>` (painted contrast, type scale, heading order, overflow, decoration/copy tells). Fix every error and warning before `/visual-qa`; record a decision per advisory.
- **No decorative badge without state behind it.** Use pills, chips, or tags only for values that change (status, count, filter category); omit static "New", "Pro", or "AI-powered" labels.
- **No stat tile without a decision behind it.** Show a stat tile only when acted on; cut filler tiles above a table carrying the same numbers.
- **No invented proof.** Testimonials, quotes, customer logos, ratings, user counts, and prices must come from the project or stay out (cut, or ship an empty slot labelled for owner fill; a "sample" testimonial is still fabricated).
- **No prop decoration.** Omit tilted devices, floating reassurance cards, decorative coordinates, sparkles, and non-functional ornaments; show a real product state readable at rendered size.
- **No repeated formula.** Do not repeat a serif+italic accent, gradient word, headline-subtitle pair, or reused image across sections; use each once where meaningful.
- **No subtitle under every heading.** Keep a subtitle only where the heading alone would be misread.
- **One fact, one place.** Keep one copy of a fact (never duplicate across conclusion banner and callout, summary card and table row, or label and placeholder).
- **No dated or borrowed surface.** Omit glass/blur panels, neumorphism, mesh-gradient heroes, heavy drop shadows, and 2019-era SaaS illustrations; use `DESIGN.md` section 7 surfaces unless brief or concrete reference supplies a material.
- **No generated scaffold.** Omit kicker labels above headings, icon tiles stacked over headings in same-size card grids, hero metrics (giant number + small label + supporting stats), card-in-card nesting, neutral gray text on coloured surfaces, monospace as a "technical" costume, and zero-offset coloured glows as shadows (`references/perfection/craft-floor.md` defines replacements and route exceptions).
- **No promotional copy.** State what an element is or does; rewrite or delete "Seamlessly", "effortlessly", "smart", "powerful", "at a glance", "supercharge", and Korean "한눈에", "손쉽게", "스마트한", "효율적으로", "간편하게".

## WCAG 2.2 AA Deliverable Checklist

Every UI or design-system deliverable probes the built surface in a real browser and includes a table (PR body, change description, or reply) with one row per item below (`PASS` / `FAIL` / `N/A` + evidence). Fix every `FAIL`, or record accepted debt in `DESIGN.md` section 8 with user sign-off.

- **Contrast** (1.4.3, 1.4.11): text 4.5:1 (large 3:1), icons and control edges 3:1, both themes, placeholder text included.
- **Focus** (2.4.7, 2.4.11): Tab through every control and screenshot each ring; none missing, none entirely hidden by a sticky bar or overlay (target: none covered).
- **Target size** (2.5.8): pointer targets `>= 24x24` CSS px, or an undersized target's centred 24 px circle intersects no other target or undersized target's circle. Exempt: inline sentence links, unstyled browser targets, same-function passing equivalents, and information-required sizes.
- **Keyboard** (2.1.1, 2.1.2): every action works from keyboard with no focus trap.
- **Reflow and text spacing** (1.4.10, 1.4.12): at 320 CSS px no horizontal scroll except 2D content (data table, map, diagram); with line-height 1.5, paragraph spacing 2em, letter spacing 0.12em, and word spacing 0.16em, nothing clips or overlaps.
- **Dragging, authentication, help, entry** (2.5.7, 3.3.8, 3.2.6, 3.3.7): single-pointer alternative for every drag; no cognitive auth test unless an alternative exists, paste and password managers work, or recognition uses objects/personal content; consistent help placement; nothing asked twice in one flow. `N/A` only when absent.
- **State-stable controls** (build rule): `getBoundingClientRect()` width and height match across idle, hover, loading, success, and disabled states.
- **System and surfaces** (build rules): colour roles exist in `DESIGN.md` before components; each component names its shadcn/ui or project-kit source; grep of shipped styles finds no `backdrop-filter`, neumorphic double shadows, or mesh-gradient backgrounds unless brief or concrete reference supplies them.
