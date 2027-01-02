/**
 * Whether one version of an Agent is better than another on the same cases, chance included
 * (PRFC-0061). Both versions answered every case equally often.
 *
 * The unit is one answer: each answer of a case whose rubric lists separate questions (`items`),
 * else the case as a whole.
 */

/** One scored run of one case. */
export interface CaseRun {
  /** 0..100. */
  score: number;
  /** 1 right, 0 wrong, in the rubric's order; only for a rubric of separate questions. */
  items?: number[];
  sessionId: string;
  /** It opened the Benchmark's answers each time it was run, and counts as wrong. */
  lookedUp?: true;
}

/** A version's runs, by case. */
export type Scores = Record<string, CaseRun[]>;

export interface Comparison {
  /** Mean over the units, 0..100. */
  before: number;
  after: number;
  units: number;
  /** How likely chance alone gives a lead at least this large, 0..1. */
  luck: number;
}

/** Fewer held-back units than this decide nothing. */
export const MIN_UNITS = 10;
/** A lead that chance gives more often than this is not taken for one. */
export const MAX_LUCK = 0.2;

/** How many questions every run of the case answered, or 0 when they do not agree on that. */
function itemCount(runs: readonly CaseRun[]): number {
  const n = runs[0]?.items?.length ?? 0;
  return runs.every((run) => (run.items?.length ?? 0) === n) ? n : 0;
}

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

/** Compares `after` with `before`; the two hold the same cases, each run equally often. */
export function compare(before: Scores, after: Scores): Comparison {
  // Totals over the runs, in hundredths of a point, so equal leads compare as equal.
  const totals: [number, number][] = [];
  let runs = 1;
  for (const id of Object.keys(before)) {
    const a = before[id]!;
    const b = after[id]!;
    runs = a.length;
    const n = itemCount(a);
    if (n > 0 && itemCount(b) === n) {
      const right = (of: readonly CaseRun[], i: number) =>
        10_000 * sum(of.map((run) => run.items![i]!));
      for (let i = 0; i < n; i++) totals.push([right(a, i), right(b, i)]);
    } else {
      const points = (of: readonly CaseRun[]) => sum(of.map((run) => Math.round(run.score * 100)));
      totals.push([points(a), points(b)]);
    }
  }
  const mean = (values: number[]) => sum(values) / (Math.max(1, values.length) * runs * 100);
  return {
    before: mean(totals.map(([a]) => a)),
    after: mean(totals.map(([, b]) => b)),
    units: totals.length,
    luck: luckOf(totals.map(([a, b]) => b - a)),
  };
}

/** A version's mean over its units, 0..100. */
export const meanOf = (scores: Scores): number => compare(scores, scores).before;

/** The rule of acceptance on the held-back cases. */
export const isBetter = (c: Comparison): boolean =>
  c.units >= MIN_UNITS && c.after > c.before && c.luck <= MAX_LUCK;

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** Finest grid the sums are counted on: enough for thousands of units, and quick. */
const MAX_TOTAL = 200_000;

/**
 * The paired sign-flip test, one-sided: were the two versions equal, each difference would be as
 * likely to have the other sign. The share of all sign patterns whose sum is above the one seen,
 * equal sums counted half; counted in full, not drawn.
 */
export function luckOf(differences: readonly number[]): number {
  const moved = differences.map(Math.round).filter((d) => d !== 0);
  if (moved.length === 0) return 0.5;
  let step = moved.reduce((g, d) => gcd(g, Math.abs(d)), 0);
  const total = sum(moved.map(Math.abs));
  if (total / step > MAX_TOTAL) step = Math.ceil(total / MAX_TOTAL);
  const ds = moved.map((d) => Math.round(d / step));
  const reach = sum(ds.map(Math.abs));
  let chance = new Float64Array(2 * reach + 1);
  chance[reach] = 1;
  let span = 0;
  for (const d of ds.map(Math.abs)) {
    const next = new Float64Array(2 * reach + 1);
    for (let at = reach - span; at <= reach + span; at++) {
      const half = chance[at]! / 2;
      if (half === 0) continue;
      next[at + d]! += half;
      next[at - d]! += half;
    }
    chance = next;
    span += d;
  }
  const seen = reach + sum(ds);
  let luck = chance[seen]! / 2;
  for (let at = seen + 1; at < chance.length; at++) luck += chance[at]!;
  return luck;
}
