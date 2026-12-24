#!/usr/bin/env python3
import hashlib
import json
import logging
import math
import random
import sys

logger = logging.getLogger("fusion-gate")
logging.basicConfig(stream=sys.stderr, level=logging.INFO, format="%(name)s: %(message)s")

GATE_PROTOCOL_VERSION = 1


def _mean(xs):
    return sum(xs) / len(xs) if xs else 0.0


def _pvar(xs):
    if len(xs) < 2:
        return 0.0
    m = _mean(xs)
    return sum((x - m) ** 2 for x in xs) / len(xs)


def noise_band_from_trials(incumbent_trials, candidate_trials, noise_k=2.0):
    if len(incumbent_trials) != len(candidate_trials):
        raise ValueError("noise band needs paired per-fixture trial lists")
    trials = 0
    total_var = 0.0
    n = 0
    for inc_vals, cand_vals in zip(incumbent_trials, candidate_trials):
        if not inc_vals or not cand_vals:
            continue
        if len(inc_vals) != len(cand_vals) or (trials and len(inc_vals) != trials):
            raise ValueError("trials per fixture must be equal")
        trials = len(inc_vals)
        total_var += _pvar(inc_vals) + _pvar(cand_vals)
        n += 1
    if n == 0 or trials < 2:
        return 0.0
    return noise_k * (total_var / trials) ** 0.5 / n


def compare_paired(incumbent_scores, candidate_scores, alpha=0.05, band_floor=0.0, seed=0):
    inc = list(incumbent_scores)
    cand = list(candidate_scores)
    if len(inc) != len(cand):
        raise ValueError("paired comparison needs same length score lists")
    if not inc:
        mean_delta = 0.0
        p = 1.0
        n_used = 0
    else:
        deltas = [c - i for i, c in zip(inc, cand)]
        mean_delta = _mean(deltas)
        n_used = len(deltas)
        observed = abs(mean_delta)
        n = len(deltas)
        rng = random.Random(seed)
        if observed == 0.0:
            p = 1.0
        elif n <= 20:
            count = 0
            trials = 0
            for mask in range(1 << n):
                total = sum(d if (mask >> k) & 1 == 0 else -d for k, d in enumerate(deltas))
                trials += 1
                if abs(total / n) >= observed - 1e-12:
                    count += 1
            p = count / trials
        else:
            count = 0
            trials = 10000
            for _ in range(trials):
                total = sum(d if rng.random() < 0.5 else -d for d in deltas)
                if abs(total / n) >= observed - 1e-12:
                    count += 1
            p = (count + 1) / (trials + 1)
    if mean_delta > band_floor and p < alpha:
        verdict = "keep"
    elif mean_delta < -band_floor and p < alpha:
        verdict = "rollback"
    else:
        verdict = "inconclusive"
    return {
        "verdict": verdict,
        "p": p,
        "noise_band": band_floor,
        "incumbent_mean": _mean(inc),
        "candidate_mean": _mean(cand),
        "delta": mean_delta,
        "n_pairs_used": n_used,
    }


def anchor_violations(anchor_levels, scored_names, candidate_means, anchor_tol):
    if len(scored_names) != len(candidate_means):
        raise ValueError("scored_names and candidate_means must be same length")
    return [
        name
        for name, cand_mean in zip(scored_names, candidate_means)
        if name in anchor_levels and cand_mean < anchor_levels[name] - anchor_tol
    ]


def decide(payload):
    inc_trials = payload["incumbent_trials"]
    cand_trials = payload["candidate_trials"]
    inc_names = payload.get("incumbent_names") or payload.get("case_ids")
    cand_names = payload.get("candidate_names") or payload.get("case_ids")
    if not inc_names or not cand_names:
        raise ValueError("fixture names required (incumbent_names/candidate_names or case_ids)")
    if inc_names != cand_names:
        raise ValueError("paired gate requires the same fixture order in both arms")
    if len(inc_trials) != len(inc_names) or len(cand_trials) != len(cand_names):
        raise ValueError("trials lists and fixture names must align")
    alpha = float(payload.get("alpha", 0.05))
    noise_k = float(payload.get("noise_k", 2.0))
    seed = int(payload.get("seed", 0))
    anchor_levels = payload.get("anchor_levels") or {}
    anchor_tol = float(payload.get("anchor_tol", 0.0))
    band = noise_band_from_trials(inc_trials, cand_trials, noise_k=noise_k)
    inc_means = [_mean(t) for t in inc_trials]
    cand_means = [_mean(t) for t in cand_trials]
    verdict = compare_paired(inc_means, cand_means, alpha=alpha, band_floor=band, seed=seed)
    violations = anchor_violations(anchor_levels, inc_names, cand_means, anchor_tol)
    result = dict(verdict)
    result["anchor_violations"] = violations
    result["alpha"] = alpha
    result["noise_k"] = noise_k
    result["seed"] = seed
    result["gate_protocol_version"] = GATE_PROTOCOL_VERSION
    if violations and verdict["verdict"] != "rollback":
        result["verdict"] = "anchor_violation"
    plan = {
        "alpha": alpha,
        "noise_k": noise_k,
        "seed": seed,
        "anchor_tol": anchor_tol,
        "stat": "mean",
    }
    result["plan_digest"] = hashlib.sha256(
        json.dumps(plan, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    logger.info(
        "fusion-gate verdict=%s delta=%.4f p=%.4f band=%.4f anchors=%d",
        result["verdict"],
        result["delta"],
        result["p"],
        result["noise_band"],
        len(violations),
    )
    return result


def main():
    try:
        payload = json.load(sys.stdin)
        result = decide(payload)
    except Exception as exc:
        logger.error("fusion-gate error: %s", exc)
        json.dump({"error": str(exc)}, sys.stdout)
        sys.stdout.write("\n")
        sys.exit(2)
    json.dump(result, sys.stdout, sort_keys=True)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
