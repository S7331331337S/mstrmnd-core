import type { GatewayModel } from "./catalog";

/** 1_000_000 → "1M", 131_072 → "131k". */
export function formatContext(tokens: number): string {
  if (!tokens || tokens <= 0) return "n/a";
  if (tokens >= 1_000_000) return `${Number((tokens / 1_000_000).toFixed(1))}M`;
  return `${Math.round(tokens / 1000)}k`;
}

function usd(n: number): string {
  return n >= 10 ? `$${n.toFixed(0)}` : n >= 1 ? `$${Number(n.toFixed(2))}` : `$${Number(n.toFixed(3))}`;
}

/** "$3 / $15" per 1M input / output tokens, or "n/a" when the Gateway doesn't price it. */
export function formatPrice(m: Pick<GatewayModel, "inputPerM" | "outputPerM">): string {
  if (m.inputPerM === null || m.outputPerM === null) return "n/a";
  return `${usd(m.inputPerM)} / ${usd(m.outputPerM)}`;
}

/** Capability chips shown on a model row. */
export function capabilityChips(m: GatewayModel): string[] {
  const chips: string[] = [];
  if (m.vision) chips.push("vision");
  if (m.files) chips.push("files");
  if (m.video) chips.push("video");
  chips.push("tools");
  if (m.reasoning) chips.push("reasoning");
  if (m.fast) chips.push("fast");
  return chips;
}

export function matchesQuery(m: GatewayModel, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return `${m.id} ${m.name} ${m.provider}`.toLowerCase().includes(needle);
}
