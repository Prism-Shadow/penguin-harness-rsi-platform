import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.join(import.meta.dirname, "..", "..");
const GATE = path.join(
  ROOT,
  "plugins",
  "fusion-gate-rsi-toolkit",
  "skills",
  "fusion-gate-rsi-toolkit",
  "references",
  "gate.py",
);

function runGate(payload) {
  const out = execFileSync("python3", [GATE], {
    input: JSON.stringify(payload),
    encoding: "utf8",
  });
  return JSON.parse(out);
}

describe("fusion-gate acceptance decider", () => {
  it("keeps a clearly better candidate", () => {
    const r = runGate({
      incumbent_trials: [[50, 52], [60, 61], [55, 54], [58, 57], [61, 62], [53, 55]],
      candidate_trials: [[80, 81], [85, 84], [78, 79], [82, 83], [86, 85], [79, 81]],
      incumbent_names: ["a", "b", "c", "d", "e", "f"],
      candidate_names: ["a", "b", "c", "d", "e", "f"],
      alpha: 0.05,
      noise_k: 2.0,
      seed: 0,
    });
    expect(r.verdict).toBe("keep");
    expect(r.delta).toBeGreaterThan(0);
    expect(r.p).toBeLessThan(0.05);
  });

  it("refuses a pure-noise candidate even when its mean is higher", () => {
    const r = runGate({
      incumbent_trials: [[50, 70], [50, 70], [50, 70]],
      candidate_trials: [[61, 62], [61, 62], [61, 62]],
      incumbent_names: ["a", "b", "c"],
      candidate_names: ["a", "b", "c"],
      alpha: 0.05,
      noise_k: 2.0,
      seed: 0,
    });
    expect(r.verdict).toBe("inconclusive");
    expect(r.noise_band).toBeGreaterThan(r.delta);
  });

  it("is inconclusive on identical arms", () => {
    const r = runGate({
      incumbent_trials: [[50, 50], [60, 60]],
      candidate_trials: [[50, 50], [60, 60]],
      incumbent_names: ["a", "b"],
      candidate_names: ["a", "b"],
      seed: 0,
    });
    expect(r.verdict).toBe("inconclusive");
    expect(r.delta).toBe(0);
    expect(r.p).toBe(1);
  });

  it("rolls back a clearly worse candidate", () => {
    const r = runGate({
      incumbent_trials: [[80, 81], [85, 84], [78, 79], [82, 83], [86, 85], [79, 81]],
      candidate_trials: [[50, 52], [60, 61], [55, 54], [58, 57], [61, 62], [53, 55]],
      incumbent_names: ["a", "b", "c", "d", "e", "f"],
      candidate_names: ["a", "b", "c", "d", "e", "f"],
      seed: 0,
    });
    expect(r.verdict).toBe("rollback");
  });

  it("blocks a candidate that erodes an anchored fixture despite average gain", () => {
    const r = runGate({
      incumbent_trials: [[50, 50], [50, 50], [50, 50], [50, 50]],
      candidate_trials: [[90, 90], [90, 90], [90, 90], [10, 10]],
      incumbent_names: ["a", "b", "c", "anchored"],
      candidate_names: ["a", "b", "c", "anchored"],
      anchor_levels: { anchored: 50 },
      anchor_tol: 1.0,
      seed: 0,
    });
    expect(r.verdict).toBe("anchor_violation");
    expect(r.anchor_violations).toEqual(["anchored"]);
  });

  it("skips anchor fixtures unknown to the anchor record", () => {
    const r = runGate({
      incumbent_trials: [[50, 50]],
      candidate_trials: [[10, 10]],
      incumbent_names: ["new_fixture"],
      candidate_names: ["new_fixture"],
      anchor_levels: { other: 50 },
      anchor_tol: 1.0,
      seed: 0,
    });
    expect(r.anchor_violations).toEqual([]);
    expect(r.verdict).not.toBe("anchor_violation");
  });

  it("rejects malformed input with a nonzero exit and an error field", () => {
    let failed = false;
    try {
      runGate({ incumbent_trials: [[1]], candidate_trials: [] });
    } catch (e) {
      failed = true;
      expect(String(e.stderr)).toContain("error");
    }
    expect(failed).toBe(true);
  });

  it("is deterministic for a fixed seed", () => {
    const payload = {
      incumbent_trials: [[50, 52], [60, 58], [55, 57], [52, 51]],
      candidate_trials: [[55, 54], [62, 63], [58, 56], [53, 55]],
      incumbent_names: ["a", "b", "c", "d"],
      candidate_names: ["a", "b", "c", "d"],
      seed: 7,
    };
    expect(runGate(payload)).toEqual(runGate(payload));
  });
});
