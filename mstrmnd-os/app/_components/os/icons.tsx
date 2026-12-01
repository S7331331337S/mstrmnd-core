/**
 * Minimal 1.5px-stroke icon set (inline SVG, no icon library). 16px grid,
 * currentColor only — the UI stays monochrome.
 */
import type { SVGProps } from "react";

export type IconName =
  | "paperclip"
  | "table"
  | "chart"
  | "link"
  | "image"
  | "list"
  | "command"
  | "memory"
  | "agents"
  | "field"
  | "lab"
  | "cockpit"
  | "plus"
  | "search"
  | "sun"
  | "moon"
  | "menu"
  | "close"
  | "arrow-up"
  | "stop"
  | "terminal"
  | "file"
  | "globe"
  | "cube"
  | "bolt"
  | "flow"
  | "node"
  | "check"
  | "x"
  | "shield"
  | "chevron"
  | "history"
  | "activity"
  | "signout"
  | "spark"
  | "key"
  | "play"
  | "pause"
  | "corner";

const PATHS: Record<IconName, string> = {
  command: "M3 4.5h10M3 8h6M3 11.5h8",
  memory: "M8 2.5c3 0 5 .9 5 2s-2 2-5 2-5-.9-5-2 2-2 5-2ZM3 4.5v7c0 1.1 2 2 5 2s5-.9 5-2v-7M3 8c0 1.1 2 2 5 2s5-.9 5-2",
  agents: "M5.5 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM11 7.5a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2ZM2 13c0-2 1.6-3.5 3.5-3.5S9 11 9 13M9.5 10c.5-.3 1-.5 1.5-.5 1.7 0 3 1.3 3 3",
  field: "M2 12.5 6 7l3 3 2-2.5 3 4M2.5 3.5h11v9h-11z",
  lab: "M6 2.5h4M6.5 2.5v4L3 12.5c-.4.7.1 1 .8 1h8.4c.7 0 1.2-.3.8-1L9.5 6.5v-4M4.5 10h7",
  cockpit: "M2.5 3.5h11v7h-11zM5.5 13.5h5M8 10.5v3",
  plus: "M8 3v10M3 8h10",
  search: "M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM14 14l-3.5-3.5",
  sun: "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1M12 12l1 1M13 3l-1 1M4 12l-1 1",
  moon: "M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7Z",
  menu: "M2.5 4.5h11M2.5 8h11M2.5 11.5h11",
  close: "M4 4l8 8M12 4l-8 8",
  "arrow-up": "M8 13V3M3.5 7.5 8 3l4.5 4.5",
  stop: "M4.5 4.5h7v7h-7z",
  terminal: "M2.5 3.5h11v9h-11zM5 7l2 1.5L5 10M8.5 10.5H11",
  file: "M4 1.5h5l3 3v10H4zM9 1.5v3h3",
  globe: "M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM1.5 8h13M8 1.5c1.8 1.8 2.7 4 2.7 6.5S9.8 12.7 8 14.5C6.2 12.7 5.3 10.5 5.3 8S6.2 3.3 8 1.5Z",
  cube: "M8 1.5 14 5v6l-6 3.5L2 11V5l6-3.5ZM2 5l6 3.5L14 5M8 8.5v6",
  bolt: "M9 1.5 3.5 9H8l-1 5.5L12.5 7H8l1-5.5Z",
  flow: "M3.5 5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM12.5 14a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM3.5 5v2.5c0 1.1.9 2 2 2h5c1.1 0 2 .9 2 2",
  node: "M8 5.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM3.5 14.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM12.5 14.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM7 5.2 4.5 10.8M9 5.2l2.5 5.6",
  check: "M3 8.5 6.5 12 13 4.5",
  x: "M4.5 4.5l7 7M11.5 4.5l-7 7",
  shield: "M8 1.5 13.5 3.5v4c0 3.3-2.3 6-5.5 7-3.2-1-5.5-3.7-5.5-7v-4L8 1.5ZM5.5 8l2 2 3-3.5",
  chevron: "M6 4l4 4-4 4",
  history: "M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.5v2.5H5M8 5v3.2l2 1.3",
  activity: "M1.5 8h3l2-5 3 10 2-5h3",
  signout: "M6 2.5H3v11h3M10 5l3 3-3 3M13 8H6",
  spark: "M8 1.5v4M8 10.5v4M1.5 8h4M10.5 8h4M3.5 3.5l2 2M10.5 10.5l2 2M12.5 3.5l-2 2M5.5 10.5l-2 2",
  key: "M10 9.5a3.5 3.5 0 1 0-3.4-2.6L1.5 12v2.5H4V13h1.5v-1.5H7l1.3-1.3c.5.2 1.1.3 1.7.3ZM11 5.5h.01",
  corner: "M13 3v5.5H3.5M6 6l-2.5 2.5L6 11",
  play: "M4.5 2.5v11l9-5.5-9-5.5Z",
  pause: "M4.5 3v10M11.5 3v10",
  paperclip: "M13 7.5 7.8 12.7a3.2 3.2 0 0 1-4.5-4.5L8.9 2.6a2.1 2.1 0 0 1 3 3L6.3 11.2a1.1 1.1 0 0 1-1.5-1.5L10 4.5",
  table: "M2 3h12v10H2zM2 6.5h12M2 10h12M6.5 6.5V13",
  chart: "M2 13.5h12M4 11V8M7 11V4.5M10 11V7M13 11V3",
  link: "M6.5 9.5l3-3M7 4.5l1.3-1.3a2.5 2.5 0 0 1 3.5 3.5L10.5 8M9 11.5l-1.3 1.3a2.5 2.5 0 0 1-3.5-3.5L5.5 8",
  image: "M2 3h12v10H2zM2 11l3.5-3.5 3 3 2-2L14 12M10.5 6.5h.01",
  list: "M6 4h8M6 8h8M6 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01",
};

export function Icon({
  name,
  size = 16,
  className = "",
  ...rest
}: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, "name">) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      {...rest}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
