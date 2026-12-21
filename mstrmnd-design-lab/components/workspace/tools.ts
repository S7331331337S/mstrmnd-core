export const TOOL_GROUPS = [
  { title: "Create", tools: [
    { href: "/studio", label: "Light field", note: "Shape liquid chrome. Tune, share and export a component." },
    { href: "/shader", label: "Shader bench", note: "Explore live uniforms, pointer tracking and the coalescing mark." },
    { href: "/lab/chrome-bits", label: "Chrome Bits", note: "Metallic wordmarks, reflective badges and spotlight surfaces." },
  ] },
  { title: "Components", tools: [
    { href: "/controls", label: "Controls", note: "Tactile knobs, sliders and model settings." },
    { href: "/states", label: "Interaction states", note: "Hover, focus, selection, loading and press." },
    { href: "/uisdk", label: "UI primitives", note: "Chrome-wrapped buttons, toggles and color pickers." },
  ] },
  { title: "Systems", tools: [
    { href: "/gradients", label: "Color & material", note: "OKLCH tokens, silver ramps and dispersion." },
    { href: "/genui", label: "Generative UI", note: "Tool cards, approvals and attachments." },
    { href: "/lab/mixing-desk", label: "Mixing desk · preview", note: "Agent-guided controls. Available on preview deployments." },
  ] },
] as const;
