/** OKLCH is the source of truth. Hex values are sRGB mappings for canvases, OG images, and shaders. */
export const tokens = {
  dark: {
    background: { oklch: "oklch(0.115 0 0)", hex: "#050505" },
    surface: { oklch: "oklch(0.164 0 0)", hex: "#0E0E0E" },
    surface2: { oklch: "oklch(0.222 0 0)", hex: "#1B1B1B" },
    surface3: { oklch: "oklch(0.286 0 0)", hex: "#2B2A2B" },
    foreground: { oklch: "oklch(0.931 0 0)", hex: "#E8E8E8" },
    muted: { oklch: "oklch(0.634 0 0)", hex: "#8A8A8C" },
    faint: { oklch: "oklch(0.454 0 0)", hex: "#565659" },
    mutedStrong: { oklch: "oklch(0.821 0 0)", hex: "#C4C4C5" },
    chrome: { oklch: "oklch(0.882 0 0)", hex: "#D8D8D8" },
    chromeHi: { oklch: "oklch(0.961 0 0)", hex: "#F2F2F2" },
    chromeMid: { oklch: "oklch(0.745 0 0)", hex: "#ACACAD" },
    steel: { oklch: "oklch(0.575 0 0)", hex: "#7A7879" },
    signal: { oklch: "oklch(0.881 0.205 158)", hex: "#00FFA3" },
    warn: { oklch: "oklch(0.727 0.115 84)", hex: "#C9A04A" },
    danger: { oklch: "oklch(0.633 0.102 20)", hex: "#C07070" },
  },
  light: {
    background: { oklch: "oklch(0.97 0 0)", hex: "#F5F5F5" },
    surface: { oklch: "oklch(0.985 0 0)", hex: "#FAFAFA" },
    foreground: { oklch: "oklch(0.2 0 0)", hex: "#161616" },
    muted: { oklch: "oklch(0.475 0 0)", hex: "#5C5C5C" },
    signal: { oklch: "oklch(0.491 0.108 162)", hex: "#00734D" },
    warn: { oklch: "oklch(0.542 0.105 86)", hex: "#8A6A12" },
    danger: { oklch: "oklch(0.497 0.127 23)", hex: "#9E3F3F" },
  },
  /** Shared lightness L = 0.74 so the prism stays even. */
  spectrum: [
    { name: "red", oklch: "oklch(0.74 0.147 18)", hex: "#F98187", hue: 18 },
    { name: "amber", oklch: "oklch(0.74 0.144 75)", hex: "#DF9C2A", hue: 75 },
    { name: "mint", oklch: "oklch(0.74 0.159 158)", hex: "#31C883", hue: 158 },
    { name: "cyan", oklch: "oklch(0.74 0.124 220)", hex: "#30BCE1", hue: 220 },
    { name: "violet", oklch: "oklch(0.74 0.129 285)", hex: "#A39EF9", hue: 285 },
  ],
  spectrumP3: [
    { name: "red", oklch: "oklch(0.74 0.19 18)", hue: 18 },
    { name: "amber", oklch: "oklch(0.74 0.18 75)", hue: 75 },
    { name: "mint", oklch: "oklch(0.74 0.2 158)", hue: 158 },
    { name: "cyan", oklch: "oklch(0.74 0.16 220)", hue: 220 },
    { name: "violet", oklch: "oklch(0.74 0.18 285)", hue: 285 },
  ],
} as const;
