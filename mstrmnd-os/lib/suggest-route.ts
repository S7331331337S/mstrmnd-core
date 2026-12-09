/**
 * Suggest the closest real route for a path that 404'd.
 *
 * Pure function, no dependencies. Three passes, cheapest first:
 * 1. A longer path under a real route (e.g. /runs/unknown) suggests the
 *    parent route — the index is the useful landing spot.
 * 2. Closest route by Levenshtein distance, with a threshold that scales
 *    with the route's length — catches typos like /dashbord → /dashboard.
 * 3. Nothing close → null. No suggestion is better than a wrong one.
 */
export function suggestRoute(
  pathname: string,
  routes: readonly string[],
): string | null {
  const path = normalize(pathname);
  if (!path || routes.includes(path)) return null;

  const segments = path.split("/").filter(Boolean);
  if (segments.length > 1) {
    const parent = `/${segments[0]}`;
    if (routes.includes(parent)) return parent;
  }

  let best: string | null = null;
  let bestDist = Infinity;
  for (const route of routes) {
    const d = levenshtein(path, route);
    const threshold = Math.max(2, Math.floor(route.length / 3));
    if (d <= threshold && d < bestDist) {
      best = route;
      bestDist = d;
    }
  }
  return best;
}

function normalize(p: string): string {
  let s = p.trim().toLowerCase();
  try {
    s = decodeURIComponent(s);
  } catch {
    // Keep the raw path if it isn't valid percent-encoding.
  }
  if (s.length > 1) s = s.replace(/\/+$/, "");
  return s || "/";
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[b.length];
}
