# Demo task: gate-sanity (synthetic, deterministic)

A demo this toolkit can run with **no Target agent and no Benchmark**: it exercises the acceptance gate itself on synthetic score matrices, so a first-time user verifies the selection logic before spending budget on a real experiment. Every number is produced by code, not by a model.

## What it shows

Three candidate profiles against one incumbent, all decided by `references/gate.py`:

1. **Clearly better** — candidate beats the incumbent on every fixture by a wide margin: `keep`.
2. **Pure noise** — candidate's mean is higher, but the incumbent's per-fixture trials are so dispersed that the whole gap sits inside the noise band: `inconclusive` (the gate refuses; argmax selection would accept).
3. **Record erosion** — candidate raises the average but collapses one fixture that the record anchors: `anchor_violation` (the gate blocks; average-only selection would accept).

## How to run

The controller runs the three matrices through the gate script and reports the three verdicts side by side:

```bash
GATE="<absolute path of this references/gate.py>"
python3 "$GATE" <<'JSON'
{"incumbent_trials": [[50,52],[60,61],[55,54],[58,57],[61,62],[53,55]],
 "candidate_trials": [[80,81],[85,84],[78,79],[82,83],[86,85],[79,81]],
 "incumbent_names": ["a","b","c","d","e","f"], "candidate_names": ["a","b","c","d","e","f"],
 "alpha": 0.05, "noise_k": 2.0, "seed": 0}
JSON
```

Profile 1 is the payload above. Profile 2 replaces the arms with `incumbent_trials` `[[50,70]]*6`, `candidate_trials` `[[61,62]]*6` (six identical fixture pairs, names `a`..`f`). Profile 3 uses four fixtures `a,b,c,anchored`: incumbent `[[50,50]]*4`, candidate `[[90,90],[90,90],[90,90],[10,10]]`, with `anchor_levels: {"anchored": 50}` and `anchor_tol: 1.0`.

Expected verdicts, in order: `keep`, `inconclusive`, `anchor_violation`. Anything else means the gate script or its invocation is broken: stop and fix before any real experiment.

## Why synthetic

The gate is a deterministic function of the score matrix. Seeding its behavior on synthetic matrices pins the semantics (small-n conservatism, noise refusal, anchor blocking) with zero cost and no flakiness, and gives the user a falsifiable check that the toolkit they installed is the toolkit this Skill describes. The real experiment that follows uses a published Benchmark and the standard `references/evaluation.md` protocol unchanged.
