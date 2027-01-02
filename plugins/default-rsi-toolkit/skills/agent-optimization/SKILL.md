---
name: agent-optimization
description: Improve an Agent from a Benchmark's cases; a new version is kept only when it is also better on cases held back from the work.
version: 2027.01.02.2
---

# Agent Optimization

Make one Agent better at new cases of the same kind. You write the changes. The Self-Evolution Workbench splits the cases, measures, decides and puts the Agent back; never do any of that yourself.

## Before you start

You need the values the request lists: `agent_id`, `benchmark_id`, `provider`, `model_id`, `runs`, `rounds`, `target` and `language`. `workbench_agent_id` is `default_agent` when it is not named. Without a user to ask, go on with what you have: 3 runs, 3 rounds, target 100.

## The workbench

```bash
API="$PENGUIN_API_URL/api/projects/$PENGUIN_PROJECT_ID/agents/<workbench_agent_id>/workbenches/benchmark/api"
ask() { curl -sN --noproxy '*' -H "Authorization: Bearer $PENGUIN_API_TOKEN" -H 'Content-Type: application/json' "$@"; echo; }

ask "$API/runs" -d '{"session_id":"'"$PENGUIN_SESSION_ID"'","agent_id":"…","benchmark_id":"…","provider":"…","model_id":"…","judge_provider":"…","judge_model_id":"…","runs":3,"rounds":3,"target":80,"language":"en"}'
ask "$API/runs/<run>/examples" -d '{}'
ask "$API/runs/<run>/round" -d '{"change":"<one sentence for the user, in their language: what you changed and why>"}'
ask "$API/runs/<run>/finish" -d '{}'
ask "$API/runs/<run>"          # what the last request said, after a lost connection
```

`judge_provider` and `judge_model_id` are your own model, from your Environment. A request answers when its measuring is done, which can take many minutes: let the command run on and read its whole output.

## The run

1. **Start.** The answer names the practice cases with their rubrics, the Agent's State and, for every version measured, its conversations on those cases.
2. **Past cases first.** Where a practice case has a right answer that can be written down, write `examples/<case_id>.md`: what was asked and the right answer, word for word, as short as it can be without loss. Every such case, not a selection. Then `examples`. Skip this when the cases have no single right answer.
3. **Your changes,** one per round. Find out from the rubrics, the wrong answers and the conversations why the Agent is wrong, change its State, then `round`. A change that does not lead is already undone when the answer comes.
4. **Finish** when the rounds are used, the target is reached, or you have no idea that is better than what stands.

## What a good change is

- It helps with cases nobody has seen. A rule needs several cases behind it; one or two are no rule, and a word that happens to mark them is not their reason.
- It adds what the Agent lacks and leaves alone what it gets right. Nothing to improve is a good result: finish.
- It is in `AGENTS.md`, a Skill of the Agent's own, or the limits in `system_config.yaml`. The part with the past cases, `system_prompt`, `model.thinking_level` and `version` are not yours.
- It brings no notes, memos or files the user did not ask for.

## Limits

Some cases are held back. Do not look for them, for the Benchmark's folder, or in the Agent's own `traces/`: what you may read, the answers name. A Benchmark run through Harbor first needs the setup in `agent-evaluation`'s `reference/harbor.md` §A; pass the adapter's commit as `"note"` when you start.

## The report

`finish` ends with the report, your changes included. Give it to the user as it is, in their language, and add nothing. You have not seen the held-back cases, so no sentence of yours, here or on the way, is about them. The practice score is not a result; do not offer it as one.
