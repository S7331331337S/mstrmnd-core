import Link from "next/link";
import { ChromeField } from "@/chrome-field";

const PAGES = [
  { href: "/shader", title: "Shader", body: "Shared show_shader runtime: WebGPU when the device has it, handwritten WebGL2 otherwise, CSS oil-slick when motion is reduced." },
  { href: "/gradients", title: "Gradients", body: "OKLCH tokens, equal-L spectrum, P3 chroma, and oil-slick surfaces." },
  { href: "/states", title: "States", body: "Hover, focus, active, disabled, selected, and loading — 160ms, sheen, press." },
  { href: "/genui", title: "genUI", body: "Tool cards, approval, attachment chips, and a shader card in the same language." },
  { href: "/uisdk", title: "UI SDK", body: "What we adopted from @ui-sdk: Button, Toggle, ColorPicker — unstyled, chrome-wrapped." },
  { href: "/controls", title: "Controls", body: "Leva-style tweak panel: sliders, toggles, choices and color, driving a live shader and model settings." },
];

export default function Page() {
  return (
    <main className="relative min-h-[calc(100dvh-52px)]">
      <div className="absolute inset-0">
        <ChromeField className="h-full w-full" film={1.85} />
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,transparent_0%,var(--background)_78%)]" />
      </div>
      <div className="relative mx-auto max-w-6xl px-5 pb-20 pt-24">
        <p className="mono text-[11px] uppercase tracking-[0.22em] text-muted-strong">Dark-mode first</p>
        <h1 className="mt-3 max-w-2xl text-4xl font-medium tracking-tight text-foreground sm:text-5xl">
          Liquid chrome, refracted light, oil-slick film.
        </h1>
        <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-muted">
          The public preview of the MSTRMND OS design layer. Same tokens and shader as core.mstrmnd.dev — no sign-in, no secrets.
        </p>
        <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PAGES.map((p) => (
            <Link key={p.href} href={p.href} className="prism-card pressable p-5">
              <div className="text-[15px] font-medium text-foreground">{p.title}</div>
              <p className="mt-2 text-[13px] leading-relaxed text-muted">{p.body}</p>
            </Link>
          ))}
        </div>
      </div>
    </main>
  );
}
