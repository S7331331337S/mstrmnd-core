# MSTRMND design layer

Reusable tokens, effects, and primitives for the OS shell (`core.mstrmnd.dev`) and any future surface (including the public design-lab). Dark-mode first: true black, graphite, liquid chrome. Rainbow refracted-light and oil-slick iridescence are a signature on heroes, CTAs, active and streaming states, cards and dividers. The chat reading surface stays calm.

OKLCH is the source of truth. Hex values are sRGB mappings for older engines, canvases, OG images, and shaders. Display-P3 raises chroma at the same lightness, behind `@media (color-gamut: p3)`.

Platinum / obsidian are token names only, never user-facing copy. Editorial PRESS issue kits stay the separate Platinum system documented in the root `AGENTS.md`.

## Where it lives

| Path | Role |
|---|---|
| `mstrmnd-os/app/design-layer/tokens.css` | CSS custom properties (OKLCH + hex fallbacks + P3) |
| `mstrmnd-os/app/design-layer/effects.css` | Chrome fill, oil-slick, prism cards/rails, hover/focus/active/disabled/pending |
| `mstrmnd-os/app/design-layer/tokens.ts` | The same tokens for TS (shaders, OG, docs) |
| `mstrmnd-os/app/design-layer/*.tsx` | UI SDK wrappers (`ChromeButton`, `ThemeToggle`, `PrismColorPicker`) |
| `mstrmnd-os/app/_components/os/chrome-field/` | Hero shader: shared `lib/shader` runtime via `ShaderCanvas` |
| `mstrmnd-os/app/globals.css` | Typography, type roles, shell motion; imports the design layer |

The public demo (`mstrmnd-design-lab`) mirrors this module so it can ship as its own Vercel project with no secrets or env vars.

## Tokens (dark, default)

| Token | OKLCH | Hex |
|---|---|---|
| `--background` | `oklch(0.115 0 0)` | `#050505` |
| `--surface` | `oklch(0.164 0 0)` | `#0E0E0E` |
| `--surface-2` | `oklch(0.222 0 0)` | `#1B1B1B` |
| `--surface-3` | `oklch(0.286 0 0)` | `#2B2A2B` |
| `--foreground` | `oklch(0.931 0 0)` | `#E8E8E8` |
| `--muted` | `oklch(0.634 0 0)` | `#8A8A8C` |
| `--muted-strong` | `oklch(0.821 0 0)` | `#C4C4C5` |
| `--faint` | `oklch(0.454 0 0)` | `#565659` |
| `--chrome` / `--accent` | `oklch(0.882 0 0)` | `#D8D8D8` |
| `--chrome-hi` | `oklch(0.961 0 0)` | `#F2F2F2` |
| `--chrome-mid` | `oklch(0.745 0 0)` | `#ACACAD` |
| `--steel` | `oklch(0.575 0 0)` | `#7A7879` |
| `--signal` / `--ok` | `oklch(0.881 0.205 158)` | `#00FFA3` |
| `--warn` | `oklch(0.727 0.115 84)` | `#C9A04A` |
| `--danger` | `oklch(0.633 0.102 20)` | `#C07070` |

Foreground on canvas is 16.6:1; muted is 5.9:1; muted-strong is ≥9:1; signal mint is 15.4:1. Light theme inverts to graphite on cool off-white `#F5F5F5` / `oklch(0.97 0 0)`, with signal darkened to `oklch(0.491 0.108 162)` / `#00734D` so links stay AA.

### Spectrum (shared lightness L = 0.74)

Stops share lightness so the rainbow stays even. Gradients interpolate `in oklch increasing hue` (the prism path from red through mint to violet). P3 raises chroma at the same L.

| Stop | OKLCH (sRGB) | Hex | P3 OKLCH |
|---|---|---|---|
| red | `oklch(0.74 0.147 18)` | `#F98187` | `oklch(0.74 0.19 18)` |
| amber | `oklch(0.74 0.144 75)` | `#DF9C2A` | `oklch(0.74 0.18 75)` |
| mint | `oklch(0.74 0.159 158)` | `#31C883` | `oklch(0.74 0.2 158)` |
| cyan | `oklch(0.74 0.124 220)` | `#30BCE1` | `oklch(0.74 0.16 220)` |
| violet | `oklch(0.74 0.129 285)` | `#A39EF9` | `oklch(0.74 0.18 285)` |

`--signal` stays the brighter mint `oklch(0.881 0.205 158)` so links and success keep punch and contrast. The equal-L stops are for gradients only.

## Effects

- `.chrome-fill` — metallic gradient with a prism border, hover sheen (160ms), press scale 0.98, disabled mutes it.
- `.oil-slick` — CSS fallback and first paint for the hero shader; slow drift, respected by `prefers-reduced-motion`.
- `.prism-card`, `.prism-rule`, `.prism-edge`, `.spectrum-rail`, `.chip`, `.nav-item`, `.icon-btn`, `.sweep`.
- `.reading-surface` — true black, no rainbow fill, for chat transcripts.
- Focus-visible uses a chrome + mint ring. Inputs pick up a prism border on focus and a brighter hairline on hover.

All interactive transitions are 160ms with `--ease-os`. Reduced-motion disables sheen, drift, sweep, and press scale.

## Hero shader

`ChromeField` reuses the `show_shader` runtime from PR #99 (`lib/shader/spec.ts`, `lib/shader/doc.ts`, `ShaderCanvas`). The hero is a fragment-only WGSL + GLSL ES 3.00 pair on the shared uniform contract (`u.time`, `u.resolution`, `u.mouse`). Thin-film bands walk the equal-L spectrum (red, amber, mint, cyan, violet) over chrome and black:

1. WebGPU (WGSL) when the device has it.
2. The handwritten WebGL2 path (GLSL) otherwise — this is what we verify on the box, which has no WebGPU.
3. CSS `.oil-slick` if WebGL is missing or `prefers-reduced-motion` is on.

The sandboxed iframe already caps FPS (30), DPR (2) and canvas side, and pauses when off-screen or the tab is hidden. `film` and `speed` are baked as constants (defaults 1.85 / 1) so live controls don't extend the uniform block. No three.js, and the hero no longer has its own vgpu host.

## UI SDK (`@ui-sdk/react` / `@ui-sdk/core`, Apache-2.0, beta)

Unstyled, App Router compatible (modules already have `"use client"`). It overlaps shadcn as a headless primitive layer; this app does not use shadcn, and we do **not** import `@ui-sdk/core/web.css` so our chrome theme is the only look.

Adopted:

- `Button` → `ChromeButton` (pending, disabled-but-focusable, form submit).
- `Toggle` → `ThemeToggle`.
- `ColorPicker` (and area, slider, swatch, input, presets) → `PrismColorPicker`, the behavior behind Chris Tate’s prism picker, styled in our language.

To adopt more later: wrap a primitive in `design-layer/`, style it with tokens/effects, export it from `index.ts`. Do not add a second visual system.

## Quality bar

Geist typography (already in the stack), 1px hairlines, no leftover radii, tabular numbers on numeric/hex UI, WCAG AA text, dark first, beautiful materials on chrome and heroes, calm reading surfaces. Taste skills and [vercel.com/design](https://vercel.com/design) inform restraint, not a Vercel clone.
