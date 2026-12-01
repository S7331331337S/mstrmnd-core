import { defineAgent, defineDynamic } from "eve";
import { activeProviderLabel, resolveModel } from "./lib/model";
import { getCatalog } from "../lib/models/catalog";
import { rememberCaps } from "../lib/model-capabilities";
import { DEFAULT_REASONING, decideModel, modelChain, sanitizeParams, sanitizeSlug } from "../lib/models/select";

/**
 * Maestro: the root orchestrator of the MSTRMND alliance.
 *
 * Model is resolved model-agnostically from the environment (a self-hosted
 * OpenAI-compatible gateway, the Vercel AI Gateway, or a direct provider).
 *
 * On the AI Gateway the model is chosen per turn: the chat sends the person's
 * pick and settings as request headers, the channel turns them into principal
 * attributes, and `decideModel` validates the pick against the live Gateway
 * catalog (falling back to MSTRMND_MODEL, then each fallback), so a stale or
 * unlisted slug can never fail the turn with "model not found".
 *
 * Durability is likewise an adapter. `MSTRMND_WORKFLOW_WORLD` names a Workflow
 * world package that backs sessions, runs, queueing, and streaming; leaving it
 * unset uses eve's file-backed local world (`.eve/.workflow-data`), which is
 * what a self-hosted container mounts on a persistent volume. The value is read
 * when the agent is compiled, so it belongs in the build environment.
 */
const workflowWorld = process.env.MSTRMND_WORKFLOW_WORLD;
const experimental = workflowWorld ? { experimental: { workflow: { world: workflowWorld } } } : {};

const gatewayAgent = defineAgent({
  model: defineDynamic(async (ctx) => {
    const attrs = ctx.session.auth.current?.attributes ?? {};
    const request = { model: sanitizeSlug(attrs.model), params: sanitizeParams(attrs.modelParams) };
    const chain = modelChain();
    const decision = await ctx.memo(`model:${ctx.turn?.id ?? "none"}:${JSON.stringify(request)}`, async () => {
      const { models } = await getCatalog();
      return decideModel({ request, catalog: models, chain });
    }).catch(() => decideModel({ request: { params: {} }, catalog: [], chain }));
    rememberCaps(decision.id, decision.caps);
    return {
      model: resolveModel(decision.id, {
        temperature: decision.temperature,
        maxOutputTokens: decision.maxOutputTokens,
        topP: decision.topP,
      }),
      reasoning: decision.reasoning,
      modelContextWindowTokens: decision.contextWindow,
    };
  }),
  reasoning: DEFAULT_REASONING,
  ...experimental,
});

const fixedAgent = defineAgent({
  model: resolveModel(),
  reasoning: "low",
  // The active model may be a direct-provider model outside the AI Gateway
  // catalog (xAI Grok, Perplexity sonar), so set the context window explicitly.
  modelContextWindowTokens: 128_000,
  ...experimental,
});

export default activeProviderLabel() === "gateway" ? gatewayAgent : fixedAgent;
