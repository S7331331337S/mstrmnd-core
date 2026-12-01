"use client";

import { useState } from "react";
import {
  ColorPicker,
  ColorPickerArea,
  ColorPickerAreaThumb,
  ColorPickerInput,
  ColorPickerSlider,
  ColorPickerSliderThumb,
  ColorPickerSwatch,
  ColorPickerSwatches,
  ColorPickerSwatchItem,
} from "@ui-sdk/react/color-picker";
import { tokens } from "./tokens";

const PRESETS = [
  tokens.dark.signal.hex,
  ...tokens.spectrum.map((s) => s.hex),
  tokens.dark.chrome.hex,
  tokens.dark.foreground.hex,
];

/**
 * Styled UI SDK ColorPicker in the liquid-chrome language.
 * Used by the design-lab and any future theme/control surfaces.
 */
export function PrismColorPicker({
  value,
  defaultValue = tokens.dark.signal.hex,
  onValueChange,
  label = "Color",
}: {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  label?: string;
}) {
  const [internal, setInternal] = useState(defaultValue);
  const current = value ?? internal;

  return (
    <ColorPicker
      className="flex flex-col gap-3"
      aria-label={label}
      value={value}
      defaultValue={defaultValue}
      onValueChange={(next) => {
        setInternal(next);
        onValueChange?.(next);
      }}
    >
      <ColorPickerArea className="relative h-36 w-full border border-line-strong bg-[image:var(--color-area-background)]">
        <ColorPickerAreaThumb className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border border-foreground shadow-[0_0_0_1px_var(--background)] bg-[var(--color-picker-color)]" />
      </ColorPickerArea>
      <ColorPickerSlider
        channel="hue"
        className="relative h-2 w-full border border-line-strong bg-[image:var(--color-slider-background)]"
      >
        <ColorPickerSliderThumb className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-foreground bg-[var(--color-picker-color)]" />
      </ColorPickerSlider>
      <div className="flex items-center gap-2">
        <ColorPickerSwatch className="size-8 border border-line-strong bg-[var(--color-picker-color)]" />
        <ColorPickerInput
          aria-label="Hex"
          className="mono tabular h-9 flex-1 border border-line-strong bg-surface px-3 text-sm text-foreground outline-none"
        />
        <span className="mono tabular text-[11px] text-muted">{current}</span>
      </div>
      <ColorPickerSwatches aria-label="Presets" className="flex flex-wrap gap-1.5">
        {PRESETS.map((hex) => (
          <ColorPickerSwatchItem
            key={hex}
            value={hex}
            className="size-6 border border-line-strong bg-[var(--color-picker-color)] hover:border-foreground"
          />
        ))}
      </ColorPickerSwatches>
    </ColorPicker>
  );
}
