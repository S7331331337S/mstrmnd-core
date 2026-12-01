"use client";

import { useState } from "react";
import { ChromeButton, ThemeToggle, PrismColorPicker } from "@/design-layer";

export default function UiSdkPage() {
  const [pressed, setPressed] = useState(false);
  const [color, setColor] = useState("#00FFA3");

  return (
    <main className="mx-auto max-w-6xl px-5 py-10">
      <h1 className="text-2xl font-medium tracking-tight">UI SDK adoption</h1>
      <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">
        We use <span className="mono text-muted-strong">@ui-sdk/react</span> and <span className="mono text-muted-strong">@ui-sdk/core</span>{" "}
        0.1.0-beta.23 (Apache-2.0) as unstyled, App Router–ready primitives. We do not import{" "}
        <span className="mono text-muted-strong">@ui-sdk/core/web.css</span> — the chrome theme is the only look.
      </p>

      <ul className="mt-6 space-y-2 text-[14px] text-muted">
        <li>
          <span className="text-foreground">Button</span> → ChromeButton — pending, disabled, form submit.
        </li>
        <li>
          <span className="text-foreground">Toggle</span> → ThemeToggle — pressed / onPressedChange.
        </li>
        <li>
          <span className="text-foreground">ColorPicker</span> (experimental) → PrismColorPicker, in our language.
        </li>
      </ul>

      <div className="mt-10 grid gap-6 lg:grid-cols-2">
        <div className="prism-card p-5">
          <div className="text-[13px] text-muted-strong">Button + Toggle</div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <ChromeButton type="button">Primary</ChromeButton>
            <ThemeToggle pressed={pressed} onPressedChange={setPressed} label="Demo toggle">
              <span className="text-[11px]">{pressed ? "ON" : "OFF"}</span>
            </ThemeToggle>
          </div>
        </div>
        <div className="prism-card p-5">
          <div className="text-[13px] text-muted-strong">Prism color picker</div>
          <div className="mt-4 max-w-sm">
            <PrismColorPicker value={color} onValueChange={setColor} label="Accent" />
          </div>
        </div>
      </div>
    </main>
  );
}
