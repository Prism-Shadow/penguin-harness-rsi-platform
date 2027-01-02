/**
 * What an optimization with the default method may take, for the form before Start: the runs its
 * settings allow (workbenches/benchmark/lib/optimize/), and about what they cost at the models'
 * list prices.
 */
import type { MergedEvaluation, ModelRef, WorkbenchModel } from "../api";

/** Held-back units a check needs (the handler's MIN_UNITS). */
const MIN_HELD_BACK = 10;

/**
 * The most runs, each one answer of the tested Agent and its scoring. The practice cases are run
 * for the version at the start, the past cases and every round; the held-back ones for the version
 * at the start and two checks. Too few cases to hold any back are all practised on.
 */
export function mostRuns(cases: number, runs: number, rounds: number): number {
  const heldBack = Math.floor(cases / 2);
  const split = (cases - heldBack) * (2 + rounds) + heldBack * 3;
  return runs * (heldBack >= MIN_HELD_BACK ? split : Math.max(split, cases * (2 + rounds)));
}

interface Tokens {
  cacheRead: number;
  cacheWrite: number;
  output: number;
}

/** Tokens of one run, measured on short cases (2027-01-02, 80 runs): longer cases take more. */
const SCORING: Tokens = { cacheRead: 260_000, cacheWrite: 24_000, output: 4_500 };
const ANSWER: Tokens = { cacheRead: 31_000, cacheWrite: 4_500, output: 1_500 };

/** In USD; the prices are per million tokens. Null where the model has no price. */
function price(tokens: Tokens, model: WorkbenchModel | undefined): number | null {
  const p = model?.pricing;
  if (p === undefined) return null;
  return (
    (tokens.cacheRead * p.cacheRead + tokens.cacheWrite * p.cacheWrite + tokens.output * p.output) /
    1e6
  );
}

/**
 * About what one run costs, in USD: the answer at what this Benchmark's newest evaluation on the
 * tested model paid for one, else at the measured tokens; the scoring on the conversation's model.
 * Null when a price is unknown.
 */
export function runCost(
  models: readonly WorkbenchModel[],
  tested: ModelRef,
  scorer: ModelRef,
  evaluations: readonly MergedEvaluation[],
): number | null {
  const of = (ref: ModelRef) =>
    models.find((m) => m.provider === ref.provider && m.modelId === ref.modelId);
  const paid = evaluations.findLast(
    (e) => e.provider === tested.provider && e.modelId === tested.modelId && (e.cost ?? 0) > 0,
  )?.cost;
  const answer = paid ?? price(ANSWER, of(tested));
  const scoring = price(SCORING, of(scorer));
  return answer === null || scoring === null ? null : answer + scoring;
}
