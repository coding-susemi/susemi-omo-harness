# 2.5D Scroll Parallax Recipe (On-Demand)

> Ideas adapted from `google-gemini/demolab` and `google-labs-code/stitch-skills` (Apache-2.0).
> Independent recipe; zero vendored code, zero paid API keys, zero external npm image packages.

On-demand recipe for scroll-driven 2.5D parallax pages using `--provider flow` only (zero-dep Node ESM) and `agent-browser-local 0.45.1`.

## 1. 3-Plane Depth Budget

- **`z-scene` (far backdrop):** Full-bleed opaque `16:9` plate moving slowest (`0.15x-0.30x`), kept calm behind text zones.
- **`z-mid` (midground / subject):** Primary subject moving `0.50x-0.75x`, anchored to ground or a clear frame edge.
- **`z-near` (foreground framing):** Near-lens framing (portals, foliage, rails) moving fastest (`1.00x-1.35x`), leaving the upper center open.
- **Quiet copy pockets (`bg_std <= 0.20`):** Reserve low-variance luminance pockets before generating art so copy never crosses horizons or busy rims; keep unmasked linear WCAG luminance stddev `bg_std <= 0.20`.
- **Scene cap:** Budget **5-6 scenes max** for pacing and bounded raster memory.

## 2. `p = 0` Hidden Top Chrome & Z-Sandwiched Cover Title

- **Hidden top chrome at `p = 0`:** At scroll progress `p = 0`, keep top chrome hidden and non-interactive (`opacity: 0; visibility: hidden; pointer-events: none;` plus `inert`). Reveal and remove `inert` only past cover exit (e.g., `p >= 0.08`).
- **Z-Sandwiched cover title:** Place the cover title between `z-scene`/`z-mid` (behind) and `z-near` (in front) inside a quiet pocket so framing adds depth without colliding with text.
- **Fluid cover type:** Scale cover headings with `clamp(...)` (e.g., `font-size: clamp(2.25rem, 6vw, 5.5rem); line-height: 1.05;`) across `1440x900`, `1366x768`, and `390x844`.

## 3. Fixed Shared `16:9` Stack & Motion Hygiene

- **Fixed shared `16:9` stack:** Mount all three planes in one `position: fixed; inset: 0;` shared `16:9` viewport stack driven by `p in [0, 1]` using compositor-only `transform` and `opacity`.
- **`6-10%` overscan:** Apply `6-10%` overscan (`scale(1.06)`-`scale(1.10)`) to hide parallax travel edges.
- **Asymmetric edge clamps:** Clamp each plane toward its anchored border so floor-anchored `z-mid` and side-anchored `z-near` edges never detach.
- **Transition seam check (`start - 0.001`):** Inspect every scene boundary at `p = start - 0.001` and `p = start` for zero flash, alpha gap, or z-order pop.
- **`prefers-reduced-motion: reduce`:** Fall back to a static clean layout with zero parallax, visible interactive chrome, and direct section order.

## 4. 100% Subscription 2-Stage RGBA Pipeline ($0 API)

Use **`--provider flow` only** (zero paid API keys, zero external npm image packages; zero-dep Node ESM):

- `H="<USER_HOME>/.omo-stable-500/home/.omo/agent/skills/super-stitch/scripts/super-stitch-assets.mjs"`
- `REAUTH="<USER_HOME>/.omo-stable-500/home/.omo/agent/skills/gflow-cli/gflow-auto-reauth.mjs"` (`<USER_HOME>/.local/bin/gflow.exe`, `0.124.0`)

1. **`t2i` / `i2i` (`--provider flow --model nano3`):** Generate opaque `z-scene` separately via `node "$H" t2i "<prompt>" --provider flow --model nano3 --aspect 16:9 --resolution 2k --thinking-level high --out-dir <dir>`, and foreground plates via `t2i` or `node "$REAUTH" image i2i "<prompt>" --provider flow --model nano3 --ref <z-scene.png> --aspect 16:9 --resolution 2k --out <dir> --json`.
2. **0 Veo `layers`:** `node "$H" layers <src.png> --out-dir <layers-dir>` splits aligned RGBA PNGs at 0 Veo credits.
3. **`clean-rgba`:** `node "$H" clean-rgba --src <raw.png> --out <clean.png> --bleed 8,22,32 --flip-x --split-left <left.png> --split-right <right.png>` cleans fringe halo, fills bleed RGB, mirrors, and splits symmetrical doors offline.
4. **`inspect-alpha`:** `node "$H" inspect-alpha --src <clean.png>` - verify upper half open (`upperHalfOpenPct`), expected `anchoredBorders`, and `floatingIslandWarning: false` (no floating island).
5. **Optional 4K:** `node "$H" upscale <media-uuid> --scale 4k --out-dir <dir>`.

## 5. `agent-browser-local 0.45.1` Headless Contrast QA

Run isolated captures via `<USER_HOME>/.local/bin/agent-browser.cmd` (`agent-browser-local 0.45.1`):

- **Viewports:** `1440x900`, `1366x768`, `390x844` (`set viewport <w> <h>`, `eval`, `screenshot <png>`) across `p = 0`, active scenes, and `start - 0.001` seams.
- **Serving & `#hash`:** Serve via loopback `http://127.0.0.1:0` (or `--allow-file-access` for `file://`), pass state via URL `#hash` (e.g., `#state=cover`, `#p=0.499`; avoid `&` query strings on Windows), and re-render on `hashchange`.
- **Canonical `window.__QA_TEXT_BOXES__` schema:** `[...]` (or `{"boxes":[...]}`) in DPR=1 CSS px (or `[0, 1.05]` normalized when `imgW > 2 && imgH > 2`). Required: `label`, `color` (`#rgb`/`#rgba`/`#rrggbb`/`#rrggbbaa`/`rgb()`/`rgba()`), bounds (`x,y,w,h` with `w>0,h>0`, or optional `x0,y0,x1,y1`). Optional: `fontSize` (`16`), `fontWeight` (`400`), `minRatio`, `allowBusyBg`.

```json
[
  { "label": "hero-title", "color": "#FFFFFF", "fontSize": 48, "fontWeight": 700, "x": 96, "y": 120, "w": 640, "h": 140 },
  { "label": "scene-caption", "color": "rgba(241, 245, 249, 0.92)", "fontSize": 18, "fontWeight": 400, "x": 96, "y": 288, "w": 520, "h": 72, "minRatio": 4.5, "allowBusyBg": false }
]
```

- **Contrast check:** `node "$H" check-contrast --image <png> --boxes <boxes.json>` verifies WCAG 2.1 median (`>=4.5:1`/`>=3.0:1`), `worst-15%`, `3x2` subcell, `bottom-30%`, and `bg_std <= 0.20` (exits `1` on fail).
- **Cleanup:** Pass a unique `--session <unique-id>` on every call, close only your own named session in `finally` (`agent-browser.cmd --session <unique-id> close`), and verify absence via `agent-browser.cmd session list --json` without touching sibling sessions.
