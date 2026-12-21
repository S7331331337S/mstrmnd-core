import Link from "next/link";
import { TOOL_GROUPS } from "@/components/workspace/tools";

export const metadata = { title: "Console · MSTRMND Lab" };
export default function ConsolePage() {
  return <main className="console-page">
    <p className="workspace-eyebrow">Workspace / Console</p>
    <div className="console-heading"><div><h1>The working collection.</h1><p>Choose an experiment. Nothing renders until you open it.</p></div><Link href="/studio" className="workspace-button">Launch Studio ↗</Link></div>
    <Link href="/studio" className="console-feature"><div><span className="workspace-eyebrow">Featured workspace</span><h2>Light field Studio</h2><p>Mercury, shaped by you. A dedicated canvas with live controls.</p><span className="mono">OPEN WORKSPACE ↗</span></div><div className="console-feature-art" aria-hidden /></Link>
    {TOOL_GROUPS.map((group) => <section className="console-group" key={group.title}><h2>{group.title}</h2><div className="console-grid">{group.tools.map((tool) => <Link href={tool.href} className="console-tool" key={tool.href}><h3>{tool.label}<span aria-hidden>↗</span></h3><p>{tool.note}</p></Link>)}</div></section>)}
    <p className="console-footnote mono">Rendering happens on your device. Studio supports 30 / 60 / 120 fps targets; actual performance depends on display, browser and GPU.</p>
  </main>;
}
