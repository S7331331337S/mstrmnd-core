import Link from "next/link";

export default function Page() {
  return (
    <main className="lab-landing">
      <section className="landing-hero">
        <div className="landing-art" aria-hidden />
        <div className="landing-copy">
          <p className="workspace-eyebrow">MSTRMND Design Lab / Independent experiments</p>
          <h1>Give ideas<br />a <em>surface.</em></h1>
          <p className="landing-description">A workspace for light, material and interaction. Explore the system in Console. Make it your own in Studio.</p>
          <div className="landing-actions">
            <Link className="chrome-fill pressable" href="/studio">Open Studio <span aria-hidden>↗</span></Link>
            <Link className="workspace-button" href="/console">Explore Console <span aria-hidden>→</span></Link>
          </div>
        </div>
        <div className="landing-caption mono"><span>STUDY 001 — LIQUID CHROME</span><span>LIGHT / FORM / MOTION</span></div>
      </section>
      <section className="landing-destinations" aria-label="Start exploring">
        {[
          { n: "01", title: "Console", href: "/console", text: "The system, organized. Components, materials and experiments in one quiet library." },
          { n: "02", title: "Studio", href: "/studio", text: "A canvas with room to work. Tactile controls, live rendering and a component to take with you." },
          { n: "03", title: "Components", href: "/controls", text: "The details that make it feel real. Knobs, states and controls built for direct manipulation." },
        ].map((item) => <Link href={item.href} className="destination" key={item.n}>
          <span className="mono text-muted">{item.n} /</span><h2>{item.title} <span aria-hidden>↗</span></h2><p>{item.text}</p>
        </Link>)}
      </section>
      <footer className="landing-footer mono">MSTRMND / A WORKING COLLECTION <span>BUILT TO BE EXPLORED.</span></footer>
    </main>
  );
}
