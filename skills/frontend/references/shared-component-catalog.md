# Feed-Forward Shared Component Catalog & Reuse Contract

Before editing any existing UI or adding a new screen/tab, scan and pin the project's shared UI components and theme tokens **before** writing code or generating a mockup. Documentation alone fails because coding models default to raw primitives (`OutlinedTextField`, `<input>`, raw `Color(0x...)`/`#RRGGBB`, ad-hoc cards).

## 1. Mandatory Pre-Edit Inventory Scan

Scan existing screens, shared UI packages, and theme files and record a concise 1-page catalog in `DESIGN.md` (or the change brief) covering these 6 core roles:

| Role | What to scan & pin | Reuse rule |
|---|---|---|
| **Search / Discovery bar** | Existing shared or sibling-screen search/discovery bar (shape, height, border, icon, placeholder, `CircleShape` pill vs rounded) | **Single shared component.** If an anchor screen defines a `private` bar (e.g. `HomeDiscoveryBar`), promote/extract it to shared UI and reuse it; never roll a raw `OutlinedTextField` / `TextField` / `<input>` in a sibling tab. |
| **Filter / Category chips** | Shared chip composable/component, height, corner radius, selected/unselected token roles | Reuse the single shared chip component; ban ad-hoc raw `FilterChip` / `<button>` variants across sibling screens. |
| **Section headers** | Title typography scale, leading/trailing actions, vertical spacing tokens | Match exact typography role, action style, and spacing token across sibling tabs. |
| **Content / Item cards** | Shared card (e.g. `SharedBroadcastCard`, `*ItemCard`), corner radius, border stroke, inner padding | Reuse the shared card; ban ad-hoc `Card` / `ElevatedCard` / raw `<div class="card">` copies. |
| **Bottom / Navigation bar** | Shared shell navigation bar, active/inactive tokens, touch floor (`>=48dp` Android) | Keep one shared chrome shell; never diverge per tab. |
| **Theme & spacing tokens** | Project theme/token files (`UiTheme.kt`, `tokens.css`, `theme.ts`) | Reference semantic tokens only; ban raw `Color(0xFF...)` / `#RRGGBB` outside theme files (explicit brand marks require allowlist or `// hb8-allow-color: <reason>`). |

### Catalog entry format (1 line per component)
```markdown
- `<ComponentName>` | role: `<search-bar|filter-chip|section-header|content-card|bottom-bar|theme-token>` | path: `<rel/path:line>` | shape/tokens: `<key tokens>` | consumers: `<screens>`
```

## 2. Single Shared Component Reuse Mandate

1. **Zero duplicate primitives:** When a role exists in the catalog or on an approved sibling screen, every new or modified screen **must** import and call that single shared component.
2. **Promote before duplicating:** If the canonical component is currently `private` inside an anchor screen (e.g. `HomeScreen.kt`), extract it into a shared file first and wire both screens to it.
3. **Mockup alignment (`super-stitch`):** Pass the pinned component catalog (names, shapes, radii, borders, token names) into Stage 1 `DESIGN.md` and Stage 2 prompts so sibling mockups never invent conflicting shapes or raw primitives.
4. **Tier 1 pre-handoff self-check:** Before dispatching `/visual-qa`, run the deterministic 0-LLM gate:
   ```bash
   node "<USER_HOME>/.omo-stable-500/home/.omo/agent/skills/visual-qa/scripts/check-component-consistency.mjs" --root "<project-root>"
   ```
   Any `CROSS_SCREEN_COMPONENT_DIVERGENCE` or `HARDCODED_COLOR_LITERAL` finding is an **HB8** hard blocker (`commercial-rubric-v5.md`) and must be fixed before visual review.
