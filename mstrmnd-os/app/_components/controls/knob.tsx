"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { formatNumber, knobAngle, knobDetent, knobDrag, knobNudge, stepOf, type ControlSpec } from "@/lib/controls";

type NumberControl = Extract<ControlSpec, { type: "number" }>;

const BODY = {
  chrome:
    "conic-gradient(from 210deg, #f6f6f6, #8d9096 14%, #ffffff 28%, #6b6e74 46%, #f2f2f2 62%, #9a9da3 78%, #fbfbfb 90%, #f6f6f6)",
  obsidian: "conic-gradient(from 210deg, #202226, #08090a 18%, #2a2c31 34%, #050506 52%, #23252a 70%, #0a0b0c 86%, #202226)",
} as const;

/**
 * Hardware-style rotary knob: a polished chrome or obsidian cap sitting in a
 * recessed well, one indicator line, a mint glow ring while focused or being
 * turned. Drag up/down (hold Shift to go fine), scroll the wheel while it is focused, or use the
 * arrow keys; it clicks onto detents at both ends and at the declared default.
 * Double-click restores the default. Motion is dropped for
 * `prefers-reduced-motion`.
 */
export function Knob({
  spec,
  value,
  onChange,
  tone = "chrome",
  size = 64,
  id,
}: {
  spec: NumberControl;
  value: number;
  onChange: (v: number) => void;
  tone?: "chrome" | "obsidian";
  size?: number;
  id?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; start: number } | null>(null);
  const [active, setActive] = useState(false);
  const latest = useRef({ spec, value, onChange });
  useEffect(() => {
    latest.current = { spec, value, onChange };
  });
  const angle = knobAngle(spec, value);
  const step = stepOf(spec);

  // Wheel needs a non-passive listener to stop the page scrolling while a knob is being turned.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (document.activeElement !== el) return; // only a focused knob takes the wheel, so the page still scrolls
      e.preventDefault();
      const { spec: s, value: v, onChange: on } = latest.current;
      const dir = e.deltaY < 0 ? 1 : -1;
      const next = knobNudge(s, v, dir * (e.shiftKey ? 1 : 2));
      if (next !== v) on(next);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
    drag.current = { y: e.clientY, start: value };
    setActive(true);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const next = knobDrag(spec, d.start, d.y - e.clientY, e.shiftKey);
    if (next !== value) onChange(next);
  };
  const up = () => {
    drag.current = null;
    setActive(false);
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const big = Math.max(1, Math.round((spec.max - spec.min) / step / 10));
    const moves: Record<string, number> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: big, PageDown: -big };
    if (e.key in moves) {
      e.preventDefault();
      onChange(knobNudge(spec, value, moves[e.key]));
    } else if (e.key === "Home") {
      e.preventDefault();
      onChange(spec.min);
    } else if (e.key === "End") {
      e.preventDefault();
      onChange(spec.max);
    }
  };

  const glow = active ? "0 0 0 2px oklch(0.86 0.12 170 / 0.9), 0 0 18px 2px oklch(0.86 0.12 170 / 0.45)" : undefined;
  const ticks = 11;

  return (
    <div className="relative select-none" style={{ width: size + 24, height: size + 24 }} data-knob data-tone={tone}>
      {/* tick marks */}
      {Array.from({ length: ticks }, (_, i) => {
        const a = -135 + (270 * i) / (ticks - 1);
        const on = knobAngle(spec, value) >= a - 0.5;
        return (
          <span
            key={i}
            aria-hidden
            className="absolute left-1/2 top-1/2 h-[3px] w-px origin-bottom"
            style={{
              transform: `translate(-50%, -100%) rotate(${a}deg) translateY(-${size / 2 + 8}px)`,
              background: on ? "oklch(0.86 0.12 170)" : "rgba(255,255,255,0.22)",
            }}
          />
        );
      })}
      {/* recessed well */}
      <div
        aria-hidden
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{
          width: size + 10,
          height: size + 10,
          background: "radial-gradient(circle at 50% 30%, #050505, #121315)",
          boxShadow: "inset 0 3px 7px rgba(0,0,0,0.9), 0 1px 0 rgba(255,255,255,0.12), 0 0 0 1px rgba(255,255,255,0.08)",
        }}
      />
      <div
        ref={ref}
        id={id}
        role="slider"
        tabIndex={0}
        aria-label={spec.label}
        aria-orientation="vertical"
        aria-valuemin={spec.min}
        aria-valuemax={spec.max}
        aria-valuenow={value}
        aria-valuetext={formatNumber(spec, value)}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={key}
        onDoubleClick={() => onChange(knobDetent(spec, spec.value))}
        onFocus={() => undefined}
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded-full outline-none active:cursor-grabbing focus-visible:[box-shadow:0_0_0_2px_oklch(0.86_0.12_170/0.9),0_0_18px_2px_oklch(0.86_0.12_170/0.45)] motion-safe:transition-shadow motion-safe:duration-150"
        style={{
          width: size,
          height: size,
          background: BODY[tone],
          boxShadow: glow ?? "0 4px 9px rgba(0,0,0,0.65), inset 0 1px 1px rgba(255,255,255,0.7), inset 0 -3px 5px rgba(0,0,0,0.35)",
        }}
      >
        {/* cap bevel */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-[7%] rounded-full"
          style={{
            background:
              tone === "chrome"
                ? "radial-gradient(circle at 35% 25%, rgba(255,255,255,0.85), rgba(255,255,255,0) 55%), radial-gradient(circle at 60% 85%, rgba(0,0,0,0.18), transparent 60%)"
                : "radial-gradient(circle at 35% 25%, rgba(255,255,255,0.14), rgba(255,255,255,0) 55%)",
            boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.28)",
          }}
        />
        {/* indicator */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 motion-safe:transition-transform motion-safe:duration-100"
          style={{ transform: `rotate(${angle}deg)`, transition: active ? "none" : undefined }}
        >
          <span
            className="absolute left-1/2 top-[9%] h-[28%] w-[3px] -translate-x-1/2 rounded-full"
            style={{ background: tone === "chrome" ? "#0b0b0c" : "oklch(0.86 0.12 170)", boxShadow: tone === "chrome" ? "none" : "0 0 6px oklch(0.86 0.12 170 / 0.8)" }}
          />
        </span>
      </div>
    </div>
  );
}
