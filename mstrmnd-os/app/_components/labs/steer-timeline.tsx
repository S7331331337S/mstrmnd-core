import type { MessageKind } from "@/lib/labs/steer/protocol";

export type TimelineStep = { step: number; label: string; state: "done" | "active" };
export type TimelineMessage = {
  id: string;
  kind: MessageKind;
  text: string;
  status: "sending" | "waiting" | "landed" | "missed" | "refused";
  sentStep?: number;
  landedStep?: number;
  note?: string;
};

const KIND_LABEL: Record<MessageKind, string> = { steer: "Steer", queue: "Queued" };

function Pin({ m }: { m: TimelineMessage }) {
  const where =
    m.status === "landed"
      ? m.sentStep !== undefined && m.landedStep !== undefined
        ? `Sent during step\u00a0${m.sentStep + 1}, landed before step\u00a0${m.landedStep + 1}`
        : "Landed"
      : m.status === "missed" || m.status === "refused"
        ? (m.note ?? "Not used")
        : m.kind === "queue"
          ? "Waits until the outline is finished"
          : "Lands at the next step";
  return (
    <li className="steer-tl-pin" data-kind={m.kind} data-status={m.status}>
      <span className="steer-tl-pin-mark" aria-hidden />
      <div className="steer-tl-pin-body">
        <p className="steer-tl-pin-head">
          <span className="steer-tl-kind">{KIND_LABEL[m.kind]}{m.status === "missed" || m.status === "refused" ? " · Missed" : ""}</span>
          <span className="steer-tl-where">{where}</span>
        </p>
        <p className="steer-tl-text">“{m.text}”</p>
      </div>
    </li>
  );
}

/**
 * Run timeline: one row per agent step, with a pin wherever a steer or queued
 * follow-up reached the model (pins sit just before the step they landed in).
 * Messages still in flight are listed at the end.
 */
export function SteerTimeline({
  steps,
  messages,
  running,
}: {
  steps: TimelineStep[];
  messages: TimelineMessage[];
  running: boolean;
}) {
  const pending = messages.filter((m) => m.status === "sending" || m.status === "waiting");
  const settled = messages.filter((m) => m.status === "missed" || m.status === "refused");
  return (
    <nav className="steer-tl" aria-label="Run timeline">
      <p className="steer-eyebrow">Timeline</p>
      {steps.length === 0 ? (
        <p className="steer-tl-empty">Steps appear here as the agent works.</p>
      ) : (
        <ol className="steer-tl-list">
          {steps.map((s) => (
            <li key={s.step} className="steer-tl-group">
              {messages
                .filter((m) => m.status === "landed" && m.landedStep === s.step)
                .map((m) => (
                  <ol key={m.id} className="steer-tl-pins">
                    <Pin m={m} />
                  </ol>
                ))}
              <div className="steer-tl-step" data-state={s.state} aria-current={s.state === "active" ? "step" : undefined}>
                <span className="steer-tl-dot" aria-hidden />
                <span className="steer-tl-num">{String(s.step + 1).padStart(2, "0")}</span>
                <span className="steer-tl-label">{s.label}</span>
              </div>
            </li>
          ))}
        </ol>
      )}
      {(pending.length > 0 || settled.length > 0) && (
        <ol className="steer-tl-pins steer-tl-pending" aria-label={running ? "Waiting to land" : "Not used"}>
          {[...pending, ...settled].map((m) => (
            <Pin key={m.id} m={m} />
          ))}
        </ol>
      )}
    </nav>
  );
}
