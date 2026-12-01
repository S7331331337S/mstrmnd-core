"use client";

import { Toggle } from "@ui-sdk/react/toggle";
import type { ReactNode } from "react";

/** UI SDK Toggle styled as a quiet icon control. */
export function ThemeToggle({
  pressed,
  onPressedChange,
  label,
  children,
}: {
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <Toggle
      pressed={pressed}
      onPressedChange={onPressedChange}
      aria-label={label}
      title={label}
      className="icon-btn pressable grid h-8 w-8"
    >
      {children}
    </Toggle>
  );
}
