---
name: penguin-harness-rsi-dev
description: Use when working in the penguin-harness-rsi-platform repository — changing the Self-Evolution Workbench (its handler, page, format or seeds), its benchmark-design and agent-evaluation Skills, or an RSI toolkit under plugins/, adding a toolkit, or getting a pull request here through CI. Covers setup, where each part lives, which files are generated, versions, trying a change on a server without real data, and what reaches users when.
---

# Developing the Self-Evolution Workbench and its toolkits

The repository root is one npm package, `@penguinharness/rsi-workbench`; each folder under
`plugins/` is another, an RSI toolkit: one method of improving an Agent, carried by one Skill. The
[README](../../../README.md) explains how the workbench is put together. Read its *How it plugs in*
before you change it.

## Set up

Node 24 and pnpm 11 (`corepack enable`, or `npm install -g pnpm`; pnpm switches to the pinned
version by itself).

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
pnpm format:check
node scripts/build-seeds.mjs --check
pnpm pack:check --out "$(mktemp -d)"
```

This is what CI runs. It passes on an untouched clone in about a minute, needs no model and no
Docker, and leaves `git status` clean. The seeds check fetches a commit from github.com.

## Where to make a change

| To change | Edit | Then |
| --- | --- | --- |
| The page | `src/ui/`; its texts in both languages in `src/ui/strings.ts` | `pnpm build` |
| The handler and the prompts it sends | `workbenches/benchmark/index.ts`, `workbenches/benchmark/lib/` | `pnpm typecheck` compiles it as the host does |
| The Benchmark or score format | `src/format/` and [docs/format.md](../../../docs/format.md) | `node scripts/copy-format.mjs` |
| The Benchmarks that come with it | `scripts/build-seeds.mjs`, its pinned commit and set | `node scripts/build-seeds.mjs` |
| How a Benchmark is designed or a case is scored | `skills/benchmark-design/`, `skills/agent-evaluation/` | `pnpm test` |
| The default method: what is held back, measured and kept | `workbenches/benchmark/lib/optimize/`; what the optimizing Agent is told, `plugins/default-rsi-toolkit/` | `pnpm typecheck`, `pnpm test` |
| Another method | `plugins/<name>-rsi-toolkit/` | `pnpm test`, `pnpm build` |

Never edit the copies: `workbenches/benchmark/lib/format/`, `lib/vendor/`, `ui/`, `seeds/`,
`seeds.json.gz.b64` and every `ifaces.json` are written by scripts, and the checks above compare
them with their sources.

The host compiles the handler itself, with nothing but Node's types and the ones in
`test/fixtures/harness-0.2.19/`. So the handler imports no package, and uses only what a 0.2.19 host
offers.

## A toolkit

Copy the closest one; `ape-rsi-toolkit` is a small one. The names
carry meaning: the folder, the plugin and its Skill are all `<name>-rsi-toolkit`, and the card's
category is `rsi`, which is how the workbench finds it for Optimize. Nothing lists the toolkits by
hand. After adding the folder run `pnpm install` and commit `pnpm-lock.yaml` with it: CI installs
from the lockfile as it stands.

- The method stays free of any one Benchmark. A small demo task goes in `references/`.
- `references/evaluation.md` is shared, byte for byte, by the groups named in
  `test/skills/shared-evaluation-reference.test.ts`. Change all copies of a group together; a new
  toolkit that uses a shared copy joins its group there.
- `SKILL.md` has a `## Before you start` section, a one-line description and a dated `version`.
- Say in the Skill what follows the paper and what differs.

A new method has to show that it helps. What counts, and how to report it, is in the community's
[Submit Algorithm](https://github.com/Prism-Shadow/penguin-harness-community/blob/main/workflow/algorithm.md).
Such runs cost model calls: tell the person the estimate and wait for their consent. A toolkit can
also live in your own repository; it then needs only an entry in
[penguin-harness-plugins](https://github.com/Prism-Shadow/penguin-harness-plugins).

## Versions

- A changed Skill: raise the `version` in its `SKILL.md`, `YYYY.MM.DD.N`.
- A changed workbench: raise `penguin.version` in `workbenches/benchmark/package.json`, same form.
- A changed toolkit: raise the `version` in its `package.json` too; a published version never
  changes its bytes.
- The root `package.json` version and the release are the maintainers'. Write what changed under
  `## [Unreleased]` in `CHANGELOG.md`, in English and Chinese.

## Try it on a throwaway server

You need the `penguin` command (`penguin --version`). If it is missing, ask before installing it
(`npm install -g @prismshadow/penguin-cli`). The PenguinHarness you use, and its data, stay out of
this. Give each command the same root and never export it:

```sh
root="$(mktemp -d)"
PENGUIN_HOME="$root" PENGUIN_SEED_ADMIN_PASSWORD=penguin-rsi-check penguin server --port 7398 &
```

**The workbench** ships inside PenguinHarness, and that built-in copy wins: `penguin plugin link`
and `install` report success and change nothing on the Agent. Once the server answers, copy the
folder over the Agent's instead. The server loads it by itself, and again after each copy:

```sh
pnpm build
cp -r workbenches/benchmark/. \
  "$root/projects/default_project/agents/default_agent/agent_state/workbenches/benchmark/"
```

**A toolkit** that does not ship with PenguinHarness can be linked:

```sh
PENGUIN_HOME="$root" penguin plugin link plugins/<toolkit>
PENGUIN_HOME="$root" penguin agent plugin add @penguinharness/<toolkit> --agent-id default_agent
```

`default-rsi-toolkit` does ship with it. Copy its `skills/agent-optimization/` over the Agent's
`agent_state/skills/agent-optimization/`, as above; the workbench's own two Skills likewise.

Open `http://localhost:7398/app/default_project/default_agent/benchmark` and sign in as `admin` with
that password. Without a browser, read whether it loaded; `"error":null` means it compiled and runs:

```sh
at=http://localhost:7398; jar="$(mktemp)"
curl --noproxy '*' -s -c "$jar" -H "origin: $at" -H 'content-type: application/json' \
  -d '{"userId":"admin","password":"penguin-rsi-check"}' "$at/api/auth/login"
curl --noproxy '*' -s -b "$jar" \
  "$at/api/projects/default_project/agents/default_agent/workbenches?id=benchmark"
```

Listing, creating and importing Benchmarks work without a model. Evaluate and Optimize need one
configured on that server; ask the person for it, and never copy a key out of their real data.

Stop the server when you are done (`kill %1` in the shell that started it).

## Pull requests

One topic per pull request, against `main`, in English, with a `## Verification` section that lists
what you ran and what it said. Without write access, open it from a fork. A changed page
needs pictures of it, in light and dark. A change of what is on disk says what happens to the Benchmarks people
already have.

## What happens after the merge

Nothing reaches users yet. A maintainer tags a release
([README, *Release*](../../../README.md#release)). Then the workbench arrives with the PenguinHarness
version that pins the new package, and a toolkit once its release is listed in
[penguin-harness-plugins](https://github.com/Prism-Shadow/penguin-harness-plugins).
