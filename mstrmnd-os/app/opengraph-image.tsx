import { ImageResponse } from "next/og";

export const alt = "MSTRMND OS — a private alliance of specialized minds";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Social preview: monochrome Swiss card, chrome on true black. */
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          background: "#050505",
          color: "#e8e8e8",
          fontFamily: "monospace",
          backgroundImage: "radial-gradient(rgba(216,216,216,0.12) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 28, letterSpacing: 8 }}>
          <div style={{ width: 14, height: 14, borderRadius: 7, background: "#00ffa3" }} />
          MSTRMND / OS
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ fontSize: 76, lineHeight: 1.05, maxWidth: 980 }}>
            A private alliance of specialized minds.
          </div>
          <div style={{ fontSize: 30, color: "#8a8a8c" }}>
            Orchestrated · Remembered · Supervised
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 22, color: "#8a8a8c", letterSpacing: 4 }}>
          <span>HUMAN APPROVAL IS A HARD STOP</span>
          <span>core.mstrmnd.dev</span>
        </div>
      </div>
    ),
    size,
  );
}
