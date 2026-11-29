import { Fragment, type ReactNode } from "react";

/**
 * Tiny, safe Markdown subset for agent replies: paragraphs, headings, bullet
 * and numbered lists, fenced code, inline `code`, **bold** and links. Renders
 * React elements only (no innerHTML), so model output can't inject markup.
 */
export function RichText({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const blocks = parseBlocks(text);
  return (
    <div className="prose-os text-[15px] leading-[1.7] text-foreground">
      {blocks.map((b, i) => {
        const last = i === blocks.length - 1;
        const caret = streaming && last ? " caret" : "";
        switch (b.kind) {
          case "code":
            return (
              <pre
                key={i}
                className="my-3 overflow-x-auto border border-line bg-surface-2 p-3 text-[12.5px] leading-relaxed"
              >
                {b.lang && <span className="label mb-2 block">{b.lang}</span>}
                <code className="mono">{b.text}</code>
              </pre>
            );
          case "h":
            return (
              <p key={i} className={`display-pixel mt-4 mb-1 text-[13px] uppercase tracking-[0.12em] text-muted-strong${caret}`}>
                {inline(b.text)}
              </p>
            );
          case "ul":
            return (
              <ul key={i} className={`my-2 flex flex-col gap-1${caret}`}>
                {b.items.map((it, j) => (
                  <li key={j} className="flex gap-3">
                    <span className="mt-[0.7em] h-px w-2.5 shrink-0 bg-muted" />
                    <span>{inline(it)}</span>
                  </li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={i} className={`my-2 flex flex-col gap-1${caret}`}>
                {b.items.map((it, j) => (
                  <li key={j} className="flex gap-3">
                    <span className="mono mt-[0.15em] w-4 shrink-0 text-right text-xs text-muted">{j + 1}</span>
                    <span>{inline(it)}</span>
                  </li>
                ))}
              </ol>
            );
          default:
            return (
              <p key={i} className={`whitespace-pre-wrap${caret}`}>
                {inline(b.text)}
              </p>
            );
        }
      })}
      {blocks.length === 0 && streaming && <span className="caret" />}
    </div>
  );
}

type Block =
  | { kind: "p" | "h"; text: string }
  | { kind: "code"; text: string; lang?: string }
  | { kind: "ul" | "ol"; items: string[] };

function parseBlocks(src: string): Block[] {
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: "p", text: para.join("\n") });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^```\s*([\w+-]*)/);
    if (fence) {
      flush();
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]);
      out.push({ kind: "code", text: body.join("\n"), lang: fence[1] || undefined });
      continue;
    }
    if (/^#{1,4}\s+/.test(line)) {
      flush();
      out.push({ kind: "h", text: line.replace(/^#{1,4}\s+/, "") });
      continue;
    }
    const ul = line.match(/^\s*[-*•]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ul || ol) {
      flush();
      const kind = ul ? "ul" : "ol";
      const prev = out[out.length - 1];
      const item = (ul ?? ol)![1];
      if (prev && prev.kind === kind) prev.items.push(item);
      else out.push({ kind, items: [item] });
      continue;
    }
    if (line.trim() === "") {
      flush();
      continue;
    }
    para.push(line);
  }
  flush();
  return out;
}

function inline(text: string): ReactNode {
  const parts: ReactNode[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\((https?:\/\/[^)\s]+)\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("`")) parts.push(<code key={k++}>{tok.slice(1, -1)}</code>);
    else if (tok.startsWith("**"))
      parts.push(
        <strong key={k++} className="font-semibold text-foreground">
          {tok.slice(2, -2)}
        </strong>,
      );
    else {
      const label = tok.slice(1, tok.indexOf("]("));
      parts.push(
        <a
          key={k++}
          href={m[2]}
          target="_blank"
          rel="noreferrer noopener"
          className="underline decoration-line-strong underline-offset-4 hover:decoration-foreground"
        >
          {label}
        </a>,
      );
    }
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <Fragment>{parts}</Fragment>;
}
