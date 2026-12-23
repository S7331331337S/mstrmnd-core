"use client";

import { useMemo, useRef, useState } from "react";
import {
  MONO_HIGHLIGHT_PRESETS,
  OPENTYPE_MAX_CHARS,
  OPENTYPE_MAX_LINE_LENGTH,
  OPENTYPE_MAX_ROWS,
  checkOpenTypeLimits,
  createLimitFallbackFixture,
  type MonoHighlightPreset,
} from "@/lib/lab/highlight-guard";
import "./mono-highlight.css";

type PaletteId = "mercury" | "fringe" | "builtin" | "plain";

interface PaletteMeta {
  id: PaletteId;
  label: string;
  cssRule: string;
  note: string;
  stops: readonly { index: number; role: string; hex: string }[];
}

const PALETTES: readonly PaletteMeta[] = [
  {
    id: "mercury",
    label: "Obsidian Mercury",
    cssRule: 'font-palette: --mstr-mercury; font-variation-settings: "THME" 1;',
    note: "Default monochrome tonal stops (chroma <= 0.02, all >= 5.2:1 on #0e0e0e).",
    stops: [
      { index: 0, role: "Comment", hex: "#858589" },
      { index: 1, role: "String", hex: "#c6c6ca" },
      { index: 2, role: "Number", hex: "#e4e4e8" },
      { index: 3, role: "Keyword", hex: "#ffffff" },
      { index: 4, role: "Type/Op", hex: "#a6a6aa" },
      { index: 5, role: "Function", hex: "#f0f0f4" },
      { index: 6, role: "Property", hex: "#b0b0b5" },
      { index: 7, role: "Punct", hex: "#8c8c91" },
    ],
  },
  {
    id: "fringe",
    label: "Prismatic Fringe",
    cssRule: 'font-palette: --mstr-fringe; font-variation-settings: "THME" 1;',
    note: "Platinum structure with restrained OKLCH-matched refracted accents (all >= 5.2:1).",
    stops: [
      { index: 0, role: "Comment", hex: "#858589" },
      { index: 1, role: "String", hex: "#4fd99a" },
      { index: 2, role: "Number", hex: "#5cc8ee" },
      { index: 3, role: "Keyword", hex: "#b2adff" },
      { index: 4, role: "Type/Op", hex: "#f0b254" },
      { index: 5, role: "Function", hex: "#f6969b" },
      { index: 6, role: "Property", hex: "#d4d4d8" },
      { index: 7, role: "Punct", hex: "#949499" },
    ],
  },
  {
    id: "builtin",
    label: "Built-in Dark",
    cssRule: 'font-palette: dark; font-variation-settings: "THME" 1;',
    note: "Native CPAL Palette 1 (Vercel Dark) shipped inside GeistMonoHighlight.woff2.",
    stops: [
      { index: 0, role: "Comment", hex: "#b5b5b5" },
      { index: 1, role: "String", hex: "#62c073" },
      { index: 2, role: "Number", hex: "#52a8ff" },
      { index: 3, role: "Keyword", hex: "#f75f8f" },
      { index: 4, role: "Type/Op", hex: "#f75f8f" },
      { index: 5, role: "Function", hex: "#bf7af0" },
      { index: 6, role: "Property", hex: "#52a8ff" },
      { index: 7, role: "Punct", hex: "#ededed" },
    ],
  },
  {
    id: "plain",
    label: "Plain Geist Mono",
    cssRule: "font-family: var(--font-geist-mono), monospace; font-palette: normal;",
    note: "A/B proof: disables the COLRv0 font to prove highlighting is 100% font-driven.",
    stops: [
      { index: 0, role: "All tokens", hex: "#e4e4e8" },
    ],
  },
] as const;

export function MonoHighlightClient() {
  const [presetId, setPresetId] = useState<MonoHighlightPreset["id"]>(MONO_HIGHLIGHT_PRESETS[0].id);
  const [paletteId, setPaletteId] = useState<PaletteId>("mercury");
  const [code, setCode] = useState<string>(MONO_HIGHLIGHT_PRESETS[0].code);
  const [fallbackTestActive, setFallbackTestActive] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const preFallbackRef = useRef<string>(MONO_HIGHLIGHT_PRESETS[0].code);

  const activePreset = useMemo(
    () => MONO_HIGHLIGHT_PRESETS.find((p) => p.id === presetId) ?? MONO_HIGHLIGHT_PRESETS[0],
    [presetId],
  );
  const activePalette = useMemo(
    () => PALETTES.find((p) => p.id === paletteId) ?? PALETTES[0],
    [paletteId],
  );

  const limits = useMemo(() => checkOpenTypeLimits(code), [code]);
  const isFallback = !limits.ok;

  function handleSelectPreset(preset: MonoHighlightPreset) {
    setPresetId(preset.id);
    setCode(preset.code);
    setFallbackTestActive(false);
    preFallbackRef.current = preset.code;
  }

  function handleToggleFallbackTest() {
    if (fallbackTestActive) {
      setCode(preFallbackRef.current);
      setFallbackTestActive(false);
      return;
    }
    preFallbackRef.current = code;
    setCode(createLimitFallbackFixture(code));
    setFallbackTestActive(true);
  }

  function handleResetPreset() {
    setCode(activePreset.code);
    setFallbackTestActive(false);
    preFallbackRef.current = activePreset.code;
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  const effectiveCssDeclaration = isFallback
    ? "font-family: var(--font-geist-mono), monospace; /* OpenType fallback */"
    : activePalette.cssRule;

  return (
    <main className="mono-hl-root mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
      {/* Header */}
      <header className="border-b border-[#2b2a2b] pb-6">
        <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-[0.12em] text-[#a6a6aa]">
          <span className="mono">Design Lab · OpenType Lexer</span>
          <span aria-hidden="true">·</span>
          <span
            data-testid="example-data-badge"
            className="mono border border-[#3a3a3d] bg-[#161618] px-2 py-0.5 text-[#e4e4e8]"
          >
            Example data
          </span>
          <span className="mono border border-[#2b2a2b] bg-[#0e0e0e] px-2 py-0.5 text-[#c6c6ca]">
            0 B highlighter JS
          </span>
        </div>

        <h1 className="mt-3 text-2xl font-medium tracking-tight text-[#f2f2f2] sm:text-3xl">
          Zero-JS Agent Trace &amp; Code Panel
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[#b0b0b5]">
          Editable native <code className="text-[#e4e4e8]">&lt;textarea&gt;</code> syntax-highlighted
          entirely inside <code className="text-[#e4e4e8]">GeistMonoHighlight.woff2</code> (COLRv0 +
          embedded OpenType lexer). Palette switching uses pure CSS{" "}
          <code className="text-[#e4e4e8]">@font-palette-values</code> with a fail-closed shaping
          guard at {OPENTYPE_MAX_CHARS.toLocaleString("en-US")} chars, {OPENTYPE_MAX_ROWS} rows, and{" "}
          {OPENTYPE_MAX_LINE_LENGTH} columns.
        </p>
      </header>

      {/* Controls */}
      <section aria-label="Editor presets and palette controls" className="mt-6 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="mono mb-1.5 text-[11px] uppercase tracking-[0.1em] text-[#a6a6aa]">
              MSTRMND Presets
            </p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Code presets">
              {MONO_HIGHLIGHT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`preset-${preset.id}`}
                  aria-pressed={presetId === preset.id}
                  onClick={() => handleSelectPreset(preset)}
                  className="mono-hl-btn mono cursor-pointer px-3 py-1.5 text-xs"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mono mb-1.5 text-[11px] uppercase tracking-[0.1em] text-[#a6a6aa]">
              Actions
            </p>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                data-testid="test-limit-fallback-btn"
                aria-pressed={fallbackTestActive}
                onClick={handleToggleFallbackTest}
                className="mono-hl-btn mono-hl-btn-danger mono cursor-pointer px-3 py-1.5 text-xs"
              >
                {fallbackTestActive ? "Clear limit test" : "Test limit fallback"}
              </button>
              <button
                type="button"
                data-testid="copy-btn"
                onClick={handleCopy}
                className="mono-hl-btn mono cursor-pointer px-3 py-1.5 text-xs"
              >
                {copied ? "Copied" : "Copy"}
              </button>
              <button
                type="button"
                data-testid="reset-preset-btn"
                onClick={handleResetPreset}
                className="mono-hl-btn mono cursor-pointer px-3 py-1.5 text-xs"
              >
                Reset preset
              </button>
            </div>
          </div>
        </div>

        <div>
          <p className="mono mb-1.5 text-[11px] uppercase tracking-[0.1em] text-[#a6a6aa]">
            CSS @font-palette-values Theme
          </p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Font palette themes">
            {PALETTES.map((palette) => (
              <button
                key={palette.id}
                type="button"
                data-testid={`theme-${palette.id}`}
                aria-pressed={paletteId === palette.id}
                onClick={() => setPaletteId(palette.id)}
                className="mono-hl-btn mono cursor-pointer px-3 py-1.5 text-xs"
              >
                {palette.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Editor Panel */}
      <section aria-label="Editable syntax-highlighted panel" className="mt-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border border-b-0 border-[#2b2a2b] bg-[#111113] px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="mono font-medium text-[#f0f0f4]">{activePreset.label}</span>
            <span className="text-[#8c8c91]" aria-hidden="true">/</span>
            <span className="text-[#b0b0b5]">{activePreset.summary}</span>
          </div>

          <div className="flex items-center gap-2">
            {isFallback ? (
              <span
                role="status"
                data-testid="fallback-status-pill"
                className="mono border border-[#c07070] bg-[#241414] px-2.5 py-0.5 text-[11px] text-[#f6b8b8]"
              >
                OpenType limit exceeded — plain Geist Mono fallback ({limits.reason})
              </span>
            ) : (
              <span
                role="status"
                data-testid="active-status-pill"
                className="mono border border-[#3a3a3d] bg-[#18181b] px-2.5 py-0.5 text-[11px] text-[#d8d8dc]"
              >
                {paletteId === "plain" ? "Plain Geist Mono (A/B)" : `Active · ${activePalette.label}`}
              </span>
            )}
          </div>
        </div>

        <label htmlFor="mono-highlight-textarea" className="sr-only">
          Editable agent trace and code snippet
        </label>
        <textarea
          id="mono-highlight-textarea"
          data-testid="mono-highlight-textarea"
          data-hl-theme={paletteId}
          data-hl-fallback={isFallback ? "true" : "false"}
          className="mono-hl-editor"
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            if (fallbackTestActive && checkOpenTypeLimits(e.target.value).ok) {
              setFallbackTestActive(false);
            }
          }}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          rows={Math.max(18, Math.min(26, limits.rows + 2))}
        />

        {/* Compact Status Strip */}
        <div className="flex flex-col gap-2 border border-t-0 border-[#2b2a2b] bg-[#0a0a0c] px-3.5 py-2.5 text-[12px] sm:flex-row sm:items-center sm:justify-between">
          <div
            data-testid="limits-readout"
            className="mono tabular text-[#c6c6ca]"
          >
            {limits.chars.toLocaleString("en-US")} / {OPENTYPE_MAX_CHARS.toLocaleString("en-US")} chars
            {" · "}
            {limits.rows} / {OPENTYPE_MAX_ROWS} rows
            {" · "}
            {limits.maxLineLength} / {OPENTYPE_MAX_LINE_LENGTH} max line
          </div>
          <div className="mono text-[#a6a6aa]">
            0 B highlighter JS · 1 &lt;textarea&gt; · 0 token DOM nodes
          </div>
        </div>

        {/* Active CSS rule + CPAL swatch strip */}
        <div className="mt-4 border border-[#2b2a2b] bg-[#0e0e0e] p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span className="mono text-[11px] uppercase tracking-[0.1em] text-[#a6a6aa]">
              Active CSS Rule
            </span>
            <code
              data-testid="active-css-rule"
              className="mono break-all text-xs text-[#e4e4e8]"
            >
              {effectiveCssDeclaration}
            </code>
          </div>
          <p className="mt-2 text-xs text-[#b0b0b5]">{activePalette.note}</p>

          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {activePalette.stops.map((stop) => (
              <div
                key={`${activePalette.id}-${stop.index}`}
                className="flex items-center gap-2 border border-[#232326] bg-[#0a0a0c] px-2 py-1.5"
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-3 w-3 shrink-0 border border-[#3a3a3d]"
                  style={{ backgroundColor: stop.hex }}
                />
                <div className="min-w-0">
                  <div className="mono truncate text-[11px] text-[#e4e4e8]">{stop.role}</div>
                  <div className="mono text-[10px] text-[#a6a6aa]">{stop.hex}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Preview Notes & Attribution */}
      <footer className="mt-6 border-t border-[#2b2a2b] pt-5 text-xs leading-relaxed text-[#a6a6aa]">
        <p>
          <strong className="font-medium text-[#e4e4e8]">Preview notes:</strong>{" "}
          Route-isolated <code className="text-[#c6c6ca]">GeistMonoHighlight.woff2</code> (824,364 B,
          COLRv0 + OpenType <code className="text-[#c6c6ca]">THME</code> variation axis, 48 CPAL
          entries across 6 themes). Never fetched on <code className="text-[#c6c6ca]">/</code> or
          other lab routes. Zero client syntax-highlighting JS, zero rAF loops.
        </p>
        <p className="mt-1.5">
          <strong className="font-medium text-[#e4e4e8]">Licenses:</strong>{" "}
          SIL Open Font License 1.1 (Geist Mono, Vercel / basement.studio) + MIT License (
          <code className="text-[#c6c6ca]">gpu-lexer</code>, Copyright 2026 Shu Ding).{" "}
          <a
            href="/lab/fonts/GeistMonoHighlight.LICENSE.txt"
            className="underline decoration-[#7a7879] underline-offset-4 text-[#d8d8dc] hover:text-[#ffffff]"
          >
            View bundled license notices
          </a>
          .
        </p>
      </footer>
    </main>
  );
}
