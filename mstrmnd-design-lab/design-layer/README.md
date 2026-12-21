# MSTRMND design layer

Reusable tokens, effects, and primitives for the OS shell (`core.mstrmnd.dev`) and any future surface (including the public design-lab). Dark-mode first: true black, graphite, and monochrome liquid chrome (the Vercel X promo look: mercury metaballs, sharp speculars and dark studio reflections on pure black, mostly empty frame). Colour is not the default; the equal-L spectrum is kept as a faint *dispersion* fringe (hovered edges, the hero's `dispersion` knob, the colour picker). The chat reading surface stays calm.

OKLCH is the source of truth. Hex values are sRGB mappings for older engines, canvases, OG images, and shaders. Display-P3 raises chroma at the same lightness, behind `@media (color-gamut: p3)`.

Platinum / obsidian are token names only, never user-facing copy. Editorial PRESS issue kits stay the separate Platinum system documented in the root `AGENTS.md`.

## Where it lives

| Path | Role |
|---|---|
| `mstrmnd-os/app/design-layer/tokens.css` | CSS custom properties (OKLCH + hex fallbacks + P3) |
| `mstrmnd-os/app/design-layer/effects.css` | Chrome fill, silver edges, chrome still, dispersion edge, hover/focus/active/disabled/pending |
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

### Silver ramps (resting edges)

`--silver-linear` (`135deg in oklch`: chrome-hi → steel → chrome → steel → chrome-hi) and `--silver-hairline` (transparent → chrome-mid → chrome-hi → chrome-mid → transparent) are achromatic and built from the chrome tokens, so they follow the theme. Button borders, card edges, rails, rules and the sign-in card use them at rest.

### Dispersion spectrum (shared lightness L = 0.74)

Not the default look. Stops share lightness so a fringe stays even; gradients interpolate `in oklch increasing hue` (red through mint to violet). It appears only as `.dispersion-edge` (a 1px fringe on hover or selection, opacity 0.55), the hero's `dispersion` knob, the colour picker and the lab `/gradients` page. P3 raises chroma at the same L.

| Stop | OKLCH (sRGB) | Hex | P3 OKLCH |
|---|---|---|---|
| red | `oklch(0.74 0.147 18)` | `#F98187` | `oklch(0.74 0.19 18)` |
| amber | `oklch(0.74 0.144 75)` | `#DF9C2A` | `oklch(0.74 0.18 75)` |
| mint | `oklch(0.74 0.159 158)` | `#31C883` | `oklch(0.74 0.2 158)` |
| cyan | `oklch(0.74 0.124 220)` | `#30BCE1` | `oklch(0.74 0.16 220)` |
| violet | `oklch(0.74 0.129 285)` | `#A39EF9` | `oklch(0.74 0.18 285)` |

`--signal` stays the brighter mint `oklch(0.881 0.205 158)` for links, focus and success. The equal-L stops are for the dispersion fringe and the picker only.

## Effects

- `.chrome-fill` — metallic gradient with a silver border, white hover sheen (160ms, with a trace of cyan at its middle), press scale 0.98, disabled mutes it.
- `.chrome-still` — pre-rendered still of the hero (`public/chrome/field.webp`, `field-right.webp`): first paint, no-WebGL and `prefers-reduced-motion` fallback.
- `.prism-card`, `.prism-rule`, `.prism-edge`, `.silver-rail`, `.chip`, `.nav-item`, `.icon-btn`, `.sweep` — silver edges that brighten on hover, selection or focus.
- `.silver-glow` — silver 1px edge with a faint cool halo (sign-in card).
- `.dispersion-edge` — spectral hairline, hover/selected only.
- `.reading-surface` — true black, no colour fill, for chat transcripts.
- Focus-visible uses a chrome + mint ring. Inputs pick up a silver border on focus and a brighter hairline on hover.

All interactive transitions are 160ms with `--ease-os`. Reduced-motion disables sheen, sweep, press scale and the live shader.

## Hero shader — liquid chrome

Reference: the Vercel X promo video (monochrome mercury on black, viscous blobby tendrils and droplets, sharp white speculars, dark environment reflections, 60–70%+ of the frame black).

`ChromeField` reuses the `show_shader` runtime from PR #99 (`lib/shader/spec.ts`, `lib/shader/doc.ts`, `ShaderCanvas`). The hero is a fragment-only WGSL + GLSL ES 3.00 pair on the shared uniform contract (`u.time`, `u.resolution`, `u.mouse`); the two produce the same picture (checked pixel for pixel in software WebGPU vs WebGL2). It is a small sphere-traced scene:

- **Metaballs**: beads on two crossing strands, each with three trailing droplets, fused with a polynomial smooth-union (`smin`) so neighbours stretch into tendrils. A small ripple displaces the field for rippled mercury surfaces. A droplet follows the pointer.
- **Studio HDRI (fake)**: a near-black room with a top soft box, two tall strip lights, a low bar and thin rim lights behind, looked up by the reflection vector.
- **Shading**: Fresnel mirror (F0 0.72), cheap ambient occlusion from the SDF, two sharp point speculars, soft tone curve, dither. Background is exactly the canvas colour `#050505`.
- **Dispersion** (default 0): splits the environment lookup per colour channel along the surface tangent, so a faint chromatic fringe appears only where the mirrored light has hard edges.
- **Coalesce** (`mark` 0..1, default 0): after ~3 s the beads gather onto the strokes of an "M" (our own mark, built from four capsules, not the Vercel X) and settle.

Knobs are live uniforms on the running program (changing one updates `values` without recompiling or remounting): `blobs` 2..12 (default 12), `viscosity` 0..1 (0.65), `speed` (1), `specular` 0..2 (1), `dispersion` 0..1 (0), `anchor` -1..1 (0; shifts the liquid sideways, sign-in uses 0.6 to keep the text side black), `mark` (0). The lab `/shader` page exposes blob count, viscosity, speed, specular and dispersion as live knobs, plus pointer and coalesce toggles.

Paths: WebGPU (WGSL) when the device has it; the handwritten WebGL2 path (GLSL) otherwise (what we verify on the box); the static chrome still if WebGL is missing or `prefers-reduced-motion` is on. The sandboxed iframe supports 30/60/120 FPS targets (default 60), selectable pixel density (default 1×, maximum 2×) and an aspect-preserving 2048px canvas-side cap. It pauses off-screen and in a hidden tab. The workspace toolbar shows sampled **submitted frames**, backend and canvas dimensions—not GPU execution time or guaranteed display FPS. Lower density reduces fragment work; 120 FPS still needs a compatible display and hardware that can sustain an 8.33ms frame budget. A ray that misses the bounding sphere exits immediately, and march steps are capped at 52. No three.js, and the hero has no private vgpu host.

## UI SDK (`@ui-sdk/react` / `@ui-sdk/core`, Apache-2.0, beta)

Unstyled, App Router compatible (modules already have `"use client"`). It overlaps shadcn as a headless primitive layer; this app does not use shadcn, and we do **not** import `@ui-sdk/core/web.css` so our chrome theme is the only look.

Adopted:

- `Button` → `ChromeButton` (pending, disabled-but-focusable, form submit).
- `Toggle` → `ThemeToggle`.
- `ColorPicker` (and area, slider, swatch, input, presets) → `PrismColorPicker`, the behavior behind Chris Tate’s prism picker, styled in our language.

To adopt more later: wrap a primitive in `design-layer/`, style it with tokens/effects, export it from `index.ts`. Do not add a second visual system.

## Quality bar

Geist typography (already in the stack), 1px hairlines, no leftover radii, tabular numbers on numeric/hex UI, WCAG AA text, dark first, beautiful materials on chrome and heroes, calm reading surfaces. Taste skills and [vercel.com/design](https://vercel.com/design) inform restraint, not a Vercel clone.

## Console & Studio

The landing is a static chrome study with three entry points, so no background GPU work competes with navigation. `/console` groups the existing tools into Create, Components and Systems. `/studio` gives Light Field a dedicated canvas and separate inspector; `/lab/light-field` remains supported with the same query links. Existing tools keep their original routes in the workspace rail.

Studio keeps its presets, Knobs/Sliders preference, reset, shareable looks and component export. Exported WebGL2 components bake in the selected rendering targets and update knob uniforms without rebuilding their program. Renderer settings are session controls, not part of a shared look URL. Reduced-motion users still get a static field. This reuses the lab's tactile knobs and tokens; it does not add a DialKit dependency or change the separate DialKit project.

Frame pacing preserves timing remainder rather than resetting its clock on each submitted draw. Resize work is observer-driven instead of reading layout on every frame. The runtime tests exercise cadence at 60/120/144Hz, visibility/pause, live settings and aspect-preserving resolution limits with a mocked GPU—not a hardware benchmark.

Performance references: [vgpu frames](https://vgpu.sh/docs/concepts/frames), [performance playbook](https://vgpu.sh/docs/guides/performance-playbook), [measuring](https://vgpu.sh/docs/guides/measuring). This app uses its existing raw WebGPU/WebGL runtime, not the vgpu package. Pipeline creation and bind groups stay outside the render loop; GPU timestamp profiling remains separate from the submitted-FPS readout.
