"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Observation } from "@/agent/lib/third-mind";
import { Badge } from "@/app/_components/ui/badge";
import { Button } from "@/app/_components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/app/_components/ui/card";
import { Skeleton } from "@/app/_components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/app/_components/ui/table";
import { LayerChart } from "./layer-chart";

/**
 * Streaming monitor — the un-parked streaming agent feature. Shows
 * subagent activity when the operator wants to watch it: live sessions
 * (server-side, cross-browser), model health, Third-Mind observations, and
 * the shader layer chart (sessions/day, live data).
 *
 * Honesty rule, same as /dashboard: a section is LIVE only when its data
 * was read from a live source on this request. Everything else is labelled
 * not yet live with its unblocker. The live per-turn subagent activity
 * (tool calls, child sessions, approvals) streams in the Chat tab's
 * Activity panel, which reads the same eve session — this tab is the
 * workspace-wide view, not a second copy of it.
 *
 * Polls /api/history and /api/models/health every 30s. If an endpoint is
 * missing (not deployed yet) the section says so instead of failing
 * silently.
 */

interface HistorySession {
  sessionId: string;
  title: string;
  updatedAt: string;
}

interface ModelHealthModel {
  id: string;
  inCatalog: boolean;
  primary: boolean;
}

interface ModelHealth {
  catalogSource: string;
  catalogCount: number;
  models: ModelHealthModel[];
}

function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;
  const secs = Math.max(1, Math.round((Date.now() - then) / 1000));
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

function dayLabel(d: Date): string {
  return d.toLocaleDateString(undefined, { weekday: "short" });
}

/** Bucket sessions into per-day counts for the last 7 days (oldest → newest). */
function sessionsPerDay(sessions: HistorySession[]): { values: number[]; labels: string[]; total: number } {
  const days: { start: number; label: string; count: number }[] = [];
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  for (let i = 6; i >= 0; i--) {
    const start = now.getTime() - i * 86_400_000;
    days.push({ start, label: dayLabel(new Date(start)), count: 0 });
  }
  let total = 0;
  for (const s of sessions) {
    const t = new Date(s.updatedAt).getTime();
    if (Number.isNaN(t)) continue;
    total++;
    for (let i = 0; i < 7; i++) {
      if (t >= days[i].start && t < days[i].start + 86_400_000) {
        days[i].count++;
        break;
      }
    }
  }
  const max = Math.max(1, ...days.map((d) => d.count));
  return {
    values: days.map((d) => d.count / max),
    labels: days.map((d) => d.label),
    total,
  };
}

function NotLive({ children }: { children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="text-sm font-medium">Not yet live</CardTitle>
        <Badge variant="outline">○ not yet live</Badge>
      </CardHeader>
      <CardContent className="text-sm leading-relaxed text-muted">{children}</CardContent>
    </Card>
  );
}

export function MonitorView({
  observations,
  vercelTokenConfigured,
}: {
  /** Latest Third-Mind observations, newest first (from the server). */
  observations: Observation[];
  /** VERCEL_TOKEN presence (from the server). Drives the not-live labels. */
  vercelTokenConfigured: boolean;
}) {
  const [sessions, setSessions] = useState<HistorySession[] | null>(null);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [health, setHealth] = useState<ModelHealth | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const h = await fetch("/api/history", { cache: "no-store" });
      if (h.ok) {
        const data = (await h.json()) as { sessions?: HistorySession[] };
        setSessions(Array.isArray(data.sessions) ? data.sessions : []);
        setSessionsError(null);
      } else {
        setSessionsError(`GET /api/history → ${h.status}`);
      }
    } catch (err) {
      setSessionsError(err instanceof Error ? err.message : "fetch failed");
    }
    try {
      const m = await fetch("/api/models/health", { cache: "no-store" });
      if (m.ok) {
        setHealth((await m.json()) as ModelHealth);
        setHealthError(null);
      } else {
        setHealthError(`GET /api/models/health → ${m.status}`);
      }
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : "fetch failed");
    }
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 30_000);
    return () => clearInterval(id);
  }, [load]);

  const series = useMemo(
    () => sessionsPerDay(sessions ?? []),
    [sessions],
  );

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium tracking-tight text-foreground">Monitor</h2>
          <p className="text-sm text-muted">
            Streaming subagent activity, when you want to watch it. Live
            sections read live sources; the rest name their unblocker.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={refreshing}>
          {refreshing ? "Refreshing…" : "Refresh"}
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm font-medium">
            Sessions per day
            <Badge variant="secondary">● live</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {sessions === null && !sessionsError ? (
            <Skeleton className="h-44 w-full" />
          ) : sessionsError ? (
            <p className="text-sm text-muted">
              Session history is not available right now ({sessionsError}).
              The server-side session list is the unblocker — see /api/history.
            </p>
          ) : (
            <LayerChart
              values={series.values}
              labels={series.labels}
              title="Maestro sessions — last 7 days"
              caption={`Live from the server-side session list (${series.total} sessions in range). Model spend/token shares are not yet live — they need VERCEL_TOKEN plus persisted per-request cost.`}
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm font-medium">
            Live sessions
            <Badge variant="secondary">● live</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {sessions === null ? (
            sessionsError ? (
              <p className="text-sm text-muted">
                Session history is not available right now ({sessionsError}).
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
              </div>
            )
          ) : sessions.length === 0 ? (
            <p className="text-sm text-muted">
              No sessions recorded yet. Start a chat and it will appear here —
              the server-side list is cross-browser, unlike the old
              localStorage pointer.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Conversation</TableHead>
                  <TableHead>Session</TableHead>
                  <TableHead className="text-right">Last active</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sessions.slice(0, 10).map((s) => (
                  <TableRow key={s.sessionId}>
                    <TableCell className="max-w-0 truncate font-medium">
                      {s.title || "Conversation"}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted">
                      {s.sessionId.slice(0, 8)}…
                    </TableCell>
                    <TableCell className="text-right text-muted">
                      {timeAgo(s.updatedAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm font-medium">
            Model health
            <Badge variant="secondary">● live</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {health === null ? (
            healthError ? (
              <p className="text-sm text-muted">
                Model health is not available right now ({healthError}).
              </p>
            ) : (
              <Skeleton className="h-8 w-full" />
            )
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted">
                Gateway catalog: {health.catalogCount} models · source{" "}
                <span className="font-mono text-xs text-foreground">{health.catalogSource}</span>
                {health.catalogSource !== "live" &&
                  " (built-in snapshot or stale cache — the Gateway could not be reached)"}
              </p>
              <div className="flex flex-wrap gap-2">
                {health.models.map((m) => (
                  <Badge
                    key={m.id}
                    variant={m.inCatalog ? "default" : "outline"}
                    title={m.primary ? "Configured primary" : undefined}
                  >
                    <span className="font-mono text-xs">{m.id}</span>
                    <span className="ml-1 text-[10px]">
                      {m.inCatalog ? "listed" : "unlisted"}
                      {m.primary ? " · primary" : ""}
                    </span>
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm font-medium">
            Third-Mind — latest observations
            <Badge variant="secondary">● live</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {observations.length === 0 ? (
            <p className="text-sm text-muted">
              No observations yet — the Third-Mind is empty for this workspace.
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {observations.slice(0, 5).map((o) => (
                <li key={o.id} className="flex flex-col gap-1 border-b border-line pb-3 last:border-0 last:pb-0">
                  <span className="text-sm leading-relaxed text-foreground">{o.content}</span>
                  <span className="label">
                    {o.agent} · {o.scope} · {timeAgo(o.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <NotLive>
        Agent Runs, runtime errors, MCP metrics, and Gateway usage are not
        yet live here. They need a <span className="font-mono text-xs text-foreground">VERCEL_TOKEN</span>{" "}
        on mstrmnd-core{vercelTokenConfigured ? " (configured — the server route that reads them is still to be built)" : " (not configured)"} plus
        a server route that reads them workspace-scoped. Hermes runs,
        workflow runs, and the audit/policy record need the #65 store
        decision first (persist runs, steps, and verdicts to Neon).
      </NotLive>

      <NotLive>
        Daemons are not yet live here. The first daemon is the always-on
        log-loop watcher (track C) — it does not exist yet. Its unblocker is
        the #65 store decision (verdict persistence) plus VERCEL_TOKEN for
        the Vercel sources.
      </NotLive>
    </div>
  );
}
