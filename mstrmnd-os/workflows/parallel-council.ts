import { coordinateGoal, type Goal } from "../agent/lib/alliance";
import { recall, consider, recordDraft } from "./council-steps";

/** Invoked by an eve workflow tool, never by an unauthenticated HTTP route or cron. */
export async function parallelCouncil(goal: Goal, scope: string, executionId: string) {
  "use workflow";
  const context = await recall(scope, goal);
  const result = await coordinateGoal(goal, context, consider);
  return recordDraft(scope, executionId, result);
}
