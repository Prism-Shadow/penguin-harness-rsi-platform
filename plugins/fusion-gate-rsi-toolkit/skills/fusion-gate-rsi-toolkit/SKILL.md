---
name: fusion-gate-rsi-toolkit
description: >-
  Run acceptance-gated instruction evolution on an agent and a frozen Benchmark, or on the
  gate-sanity demo shipped with this Skill: propose candidate instructions, measure each as a
  full Case × runs matrix, and let a statistical acceptance gate — paired sign-flip exact
  permutation against the incumbent, a noise band from per-fixture trial dispersion, and
  record anchors that block any fixture erosion — decide keep or rollback. The incumbent is
  kept unless the candidate proves itself; argmax never selects here.
version: 2026.12.24.1
---

# Fusion-Gate (acceptance-rule selection)

Reference implementation: [`fusion-harness/selection.py`](https://pypi.org/project/fusion-harness/) (`fusion_harness/selection.py`, functions `compare_paired`, `noise_band_from_trials`, `anchor_violations`), the acceptance-rule stack behind the paper *Acceptance Rules in Local-First Prompt-Evolution Loops: Permutation Floors, Record Anchors, and Noise Margins*. The gate ships in this Skill as `references/gate.py` — a dependency-free Python 3 script that reads one JSON payload on stdin and writes one JSON verdict on stdout, so the controller decides nothing statistical itself: it collects scores and calls the script.

The method optimizes one instruction like OPRO does, with one decisive difference. OPRO keeps the highest training score; this method keeps the **incumbent** unless a candidate beats it by a margin that survives its own noise, and blocks any candidate that erodes a fixture the record anchors. Every departure from argmax selection is deliberate and reported at the end.

## Before you start

This Skill is the experiment's controller and needs `run_subagent`; if that tool is missing you are a subagent: stop and say the Skill needs a top-level Session. If the request only names this Skill, offer the demo task (`references/demo-task.md`): it exercises the gate on synthetic matrices with no Target and no Benchmark. Otherwise resolve:

- `test_agent_id`: the Target, an existing Agent of this Project, or `create: <id>` for a fresh one. Never the Agent running this Skill.
- `benchmark_id`: a published Benchmark of this Project. Its cases are the fixtures.
- `case_ids`: every case unless the user names a subset. The gate needs **runs ≥ 2 per case** — the noise band is computed from per-fixture trial dispersion and is 0 below 2 trials, which makes the gate argmax-with-extra-steps. `test_repetitions` from the Evaluation Center satisfies this when ≥ 2.
- The gate's parameters, with defaults:

| Parameter | Default | Meaning |
| --- | --- | --- |
| `alpha` | 0.05 | permutation-test significance level |
| `noise_k` | 2.0 | noise-band multiplier over the pooled per-fixture standard error |
| `seed` | 0 | permutation RNG seed (exact enumeration is used at n ≤ 20 fixtures, seeded sampling at 10000 draws above) |
| `anchor_tol` | 1.0 | tolerated drop below a fixture's record anchor, on the 0..100 scale |
| steps × proposals | 2 × 2 | candidates measured per experiment (smoke profile) |

The source stack's budget is never a default: state the arithmetic before a larger run and get confirmation. A target score is not a gate parameter: report against one if given, never stop or skip on it.

## Paths and records

The paths of `references/evaluation.md`, plus this experiment's output directory:

```text
PROJECT_DIR  = <app_data_dir>
TARGET       = PROJECT_DIR/agents/<test_agent_id>
STATE        = TARGET/agent_state
BENCHMARK    = <the BENCHMARK_DIR the request names>
SCOREBOARD   = BENCHMARK/scoreboard.yaml
OUT          = <app_data_dir>/agents/<agent_id>/scratchpad/<session_id>/fusion-gate-rsi-toolkit/<experiment_id>/
```

`experiment_id` is `<UTC timestamp>-<test_agent_id>`. Before the first measurement, write `OUT/experiment.yaml`:

```yaml
method: Fusion-Gate
reference_implementation: fusion-harness (PyPI), fusion_harness/selection.py
paper: Acceptance Rules in Local-First Prompt-Evolution Loops: Permutation Floors, Record Anchors, and Noise Margins
skill: { name: fusion-gate-rsi-toolkit, version: <installed version>, sha256: <SKILL.md digest> }
gate: { path: references/gate.py, sha256: <gate.py digest> }
test_agent_id: <id>
benchmark_id: <id>
case_ids: [<case ids>]
runs: <runs, must be >= 2>
runtime: { target: { provider, model_id, thinking_level }, proposer: { provider, model_id } }
parameters: { alpha, noise_k, seed, anchor_tol, steps, proposals }
state: { initial_version, instruction_sha256, skill_sha256 }
artifact: skills/fusion-gate-instruction/instruction.md in the Target's Agent State
source: the Benchmark's fixtures
feedback: the proposer sees the incumbent instruction with its per-fixture means and the gate verdicts of past candidates; never a Rubric, a Trace, or an unauthorized answer
updater: proposer calls on this Session's model; this Session alone publishes a State
frequency: P proposals per step, each measured as a full matrix
topology: single incumbent plus the record of every measured candidate
selection: acceptance gate (paired permutation + noise band + record anchors); the incumbent is kept on keep-nothing
mode: offline, fixtures only
scope: the Benchmark's task
adaptations: [<each departure and its reason>]
```

Keep in OUT, append-only: every proposer prompt and raw reply, every parsed candidate, every matrix's per-fixture per-run scores with worker Session ids, every gate payload and verdict, and every failure.

**Versions and snapshots.** Same discipline as the other toolkits: a new State version is one more than the highest existing version anywhere; snapshot each State before measuring it and stop if the snapshot cannot be made; hashes are SHA-256 over `agent_state/` without the vault.

## Measure

Every measurement is a full matrix, each case in `case_ids` × Runs `runs` (≥ 2), dispatched and recorded through `references/evaluation.md` with the fixed runtime — exactly as the other toolkits do. The incumbent H1 is measured first. From each complete matrix the controller extracts the per-fixture per-run score table; that table, not the summary score, is what the gate consumes.

## Optimize

Run the declared steps. In each step:

1. **Propose.** Show the proposer the incumbent instruction and, for each past candidate, its per-fixture means and gate verdict (`keep` / `rollback` / `inconclusive` / `anchor_violation`). Ask for P new instructions that differ from every instruction seen so far. Proposals come from independent `run_subagent` calls that see the prompt alone; never write or edit a proposal yourself.
2. **Measure** each surviving candidate as a full matrix, one State at a time, as above.
3. **Gate.** For each candidate, build the payload and call the gate:

```bash
python3 "<path of references/gate.py>" <<'JSON'
{"incumbent_trials": [[<run scores per fixture>]...],
 "candidate_trials": [[<run scores per fixture>]...],
 "incumbent_names": [<case ids, incumbent matrix order>],
 "candidate_names": [<case ids, candidate matrix order>],
 "alpha": <alpha>, "noise_k": <noise_k>, "seed": <seed>,
 "anchor_levels": {<case id>: <record mean>}, "anchor_tol": <anchor_tol>}
JSON
```

   The arms must list the same fixtures in the same order; the gate exits nonzero on any mismatch — treat that as a hard stop, never as a rejection to argue with. `anchor_levels` carries the **record**: for each fixture, the highest mean any measured State of this experiment has achieved on it (the incumbent's own means on the first step). The gate's verdicts, in order of precedence: `anchor_violation` (a fixture dropped below its record minus tolerance — blocked regardless of the average), then `keep` / `rollback` (significant at `alpha` beyond the noise band), then `inconclusive`.
4. **Select.** A candidate becomes the new incumbent only on `keep`. On `keep`, its snapshot becomes the current State and its per-fixture means join the record. Every other verdict keeps the incumbent unchanged; the candidate and its verdict stay in the history the proposer sees. A step with no valid candidate still spends its budget.

If a matrix cannot be completed under `references/evaluation.md`, that candidate has no score: stop the search there and report the missing coverage.

**Budget.** With K = 1 incumbent, C cases, R runs, S steps and P proposals: at most `(K + S × P) × C × R` Target executions, one evaluation worker each, `S × P` proposer calls and `S × P` gate invocations. State these numbers before the first measurement.

## Freeze and report

The final State is the incumbent after the last step — restored exactly, at its measured version, never renumbered. Verify the State version and the instruction hash. If no candidate was ever kept, report no improvement; that is a normal outcome of this method, not a failure of the experiment.

Report:

- the incumbent instruction at start and end, each with hash and version;
- every candidate with its per-fixture means, summary score, and gate verdict, including the rejected ones and why (`inconclusive` inside the noise band, `anchor_violation` naming the eroded fixture);
- the noise band of each comparison alongside the observed delta, so the margin is visible;
- the steps run, proposals made, skipped and measured;
- the sources: the reference implementation and the paper;
- the cost of every role as far as it is recorded; say which parts are unknown;
- the adaptations: the instruction lives in a Target-owned Skill read before every task; a Rubric score replaces any source-specific metric; proposals come from fresh subagent Sessions at the providers' sampling defaults; runs per fixture must be ≥ 2 for the noise band to exist; the budget actually used. Do not claim any published benchmark numbers from the source stack.

## Gate semantics (for reviewers of this Skill)

`references/gate.py` ports `fusion_harness/selection.py` verbatim in semantics: paired per-fixture means, sign-flip exact permutation (enumeration at n ≤ 20 fixtures, `p = count/trials`; seeded 10000-draw sampling above, `p = (count+1)/(trials+1)`), noise band `noise_k · sqrt(Σ per-fixture pooled variance / trials) / n_fixtures`, keep iff `delta > band and p < alpha`, rollback on the mirror condition, inconclusive otherwise — and one addition the reference leaves to the caller: a non-rollback verdict is demoted to `anchor_violation` when any fixture mean drops below its record anchor minus tolerance, so the record is a hard floor the average cannot buy out. Two consequences worth stating in a review: at n = 3 fixtures the smallest attainable p is 0.25, so nothing is ever kept — small-n conservatism is the intended behavior, and the demo shows it; and a candidate that is merely louder than the noise is refused, not averaged in.
