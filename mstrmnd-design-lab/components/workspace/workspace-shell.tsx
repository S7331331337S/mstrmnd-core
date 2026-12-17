"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { RenderProvider } from "./render-settings";
import { TOOL_GROUPS } from "./tools";

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const landing = path === "/";
  const [menu, setMenu] = useState(false);
  const active = (href: string) => path === href || (href === "/studio" && path === "/lab/light-field");
  return (
    <>
      <a className="skip-link" href="#workspace-content">Skip to content</a>
      <header className="workspace-header">
        <Link href="/" className="workspace-brand"><span className="brand-mark" aria-hidden>m.</span><span>MSTRMND <span className="text-muted">/ LAB</span></span></Link>
        <nav aria-label="Workspaces" className="workspace-tabs">
          {[["/", "Home"], ["/console", "Console"], ["/studio", "Studio"]].map(([href, label]) =>
            <Link key={href} href={href} aria-current={active(href) ? "page" : undefined}>{label}</Link>)}
        </nav>
        {!landing && <button type="button" className="workspace-button mobile-tools" aria-expanded={menu} aria-controls="tool-rail" onClick={() => setMenu(!menu)}>Tools</button>}
      </header>
      <div className={landing ? "" : "workspace-frame"}>
        {!landing && <aside id="tool-rail" className={`tool-rail ${menu ? "is-open" : ""}`}>
          <p className="workspace-eyebrow">Workspace / 01</p>
          <Link className="rail-home" href="/console" onClick={() => setMenu(false)}>Console <span>↗</span></Link>
          <nav aria-label="Tools">{TOOL_GROUPS.map((group) => <div className="rail-group" key={group.title}>
            <h2>{group.title}</h2>
            {group.tools.map((tool) => <Link href={tool.href} key={tool.href} onClick={() => setMenu(false)} aria-current={active(tool.href) ? "page" : undefined}>{tool.label}</Link>)}
          </div>)}</nav>
          <div className="rail-footer mono">LOCAL GPU RENDERING<br />One experiment at a time.</div>
        </aside>}
        <div id="workspace-content" tabIndex={-1} className="workspace-content">
          <RenderProvider toolbar={["/studio", "/lab/light-field", "/shader", "/controls", "/genui", "/lab/mixing-desk"].includes(path)}>{children}</RenderProvider>
        </div>
      </div>
    </>
  );
}
