import { ChromeField } from "@/chrome-field";

export default function GenUiPage() {
  return (
    <main className="mx-auto max-w-6xl px-5 py-10">
      <h1 className="text-2xl font-medium tracking-tight">genUI cards</h1>
      <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">
        The same chrome and prism language used when the OS renders tool results, approvals, attachments, and shader surfaces in chat.
      </p>

      <div className="mt-8 grid gap-4 lg:grid-cols-2">
        <article className="prism-card p-5">
          <div className="flex items-center justify-between">
            <span className="mono text-[11px] uppercase tracking-[0.14em] text-muted-strong">Tool</span>
            <span data-selected className="chip">done</span>
          </div>
          <h2 className="mt-3 text-[16px] text-foreground">web.search</h2>
          <p className="mt-1 text-[13px] text-muted">“liquid chrome palette references”</p>
          <pre className="mono mt-4 overflow-auto border border-line bg-background p-3 text-[11px] text-muted-strong">
{`{ "hits": 6, "top": "vercel.com/design" }`}
          </pre>
        </article>

        <article className="prism-card p-5">
          <div className="mono text-[11px] uppercase tracking-[0.14em] text-muted-strong">Approval</div>
          <h2 className="mt-3 text-[16px] text-foreground">Deploy to production?</h2>
          <p className="mt-1 text-[13px] text-muted">core.mstrmnd.dev · merge commit on main</p>
          <div className="mt-4 flex gap-2">
            <button type="button" className="chrome-fill pressable px-3 py-2 text-sm">Approve</button>
            <button type="button" className="pressable border border-line-strong px-3 py-2 text-sm text-muted">Deny</button>
          </div>
        </article>

        <article className="prism-card p-5">
          <div className="mono text-[11px] uppercase tracking-[0.14em] text-muted-strong">Attachments</div>
          <div className="mt-4 flex flex-wrap gap-2">
            {["grid.png", "ref.mp4", "tokens.css"].map((name) => (
              <span key={name} className="chip">
                <span className="mr-1.5 inline-block h-1.5 w-1.5 bg-signal" />
                {name}
              </span>
            ))}
          </div>
        </article>

        <article className="prism-card overflow-hidden p-0">
          <div className="relative h-48">
            <ChromeField className="h-full w-full" film={1.85} pointer={false} />
          </div>
          <div className="p-5">
            <div className="mono text-[11px] uppercase tracking-[0.14em] text-muted-strong">Shader card</div>
            <h2 className="mt-2 text-[16px] text-foreground">Chrome field</h2>
            <p className="mt-1 text-[13px] text-muted">The hero field, framed as a genUI result.</p>
          </div>
        </article>
      </div>
    </main>
  );
}
