/** The request that starts an optimization, checked; anything out of shape is a 400 naming it. */
import { badRequest } from "../errors.js";
import { isValidId } from "../format/ids.js";
import { optionalInteger, optionalString, requireString } from "../validate.js";
import type { OptimizationRequest } from "./optimizations.js";

const SHORT = { minLen: 1, maxLen: 200 };

function id(body: Record<string, unknown>, key: string): string {
  const value = requireString(body, key, SHORT);
  if (!isValidId(value)) throw badRequest(`${key} may only contain letters, digits, "_" and "-".`);
  return value;
}

function atLeast1(body: Record<string, unknown>, key: string, max: number): number {
  const value = optionalInteger(body, key, 1, max);
  if (value === undefined) throw badRequest(`${key} must be an integer between 1 and ${max}.`);
  return value;
}

export function parseOptimization(body: Record<string, unknown>): OptimizationRequest {
  const model = {
    provider: requireString(body, "provider", SHORT),
    modelId: requireString(body, "model_id", SHORT),
  };
  const judge = {
    provider: optionalString(body, "judge_provider", SHORT),
    modelId: optionalString(body, "judge_model_id", SHORT),
  };
  if ((judge.provider === undefined) !== (judge.modelId === undefined)) {
    throw badRequest("judge_provider and judge_model_id go together.");
  }
  return {
    sessionId: requireString(body, "session_id", SHORT),
    agentId: id(body, "agent_id"),
    benchmarkId: id(body, "benchmark_id"),
    model,
    judge:
      judge.provider !== undefined && judge.modelId !== undefined
        ? { provider: judge.provider, modelId: judge.modelId }
        : model,
    runs: atLeast1(body, "runs", 1000),
    rounds: atLeast1(body, "rounds", 100),
    target: atLeast1(body, "target", 100),
    language: body.language === "zh" ? "zh" : "en",
    note: optionalString(body, "note", { maxLen: 2000 }) ?? "",
  };
}
