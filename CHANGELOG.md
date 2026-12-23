# Changelog

Each release's section is the GitHub release's notes. Versions follow semver; the harness pins one exact version.

## [Unreleased]

### Optimize on a copy

- Optimize now changes a copy of the tested agent, not the agent itself. It used to rewrite the agent in place, so every accepted version applied at once to all of that agent's later chats. The form's new "Changes go to" field still offers the agent itself.
- The copy is a normal agent of the Project, named after the original with "(optimized)". It takes the original's instructions, settings, Skills, hooks and memories, and starts from the original's score. It gets none of the original's secrets, apps or schedules.
- A Benchmark's page lists the copies optimized on it, with the score before and after. Compare shows every changed file, and one button there uses the result in the original. The original keeps its name, description, memories, secrets, apps and schedules, and the harness backs up its present version first. Only the Project's owner can replace an agent.
- The form counts only a score of the agent's present version as its baseline. When the version changed since, it asks for one evaluation first.
- An Optimize task started earlier goes on as it was, and so do the task records.
- The workbench is at `2026.12.23.2`.

- 「优化」现在改的是被测智能体的副本，不再改它本身。此前每个被接受的版本都会立即影响该智能体之后的所有对话。表单新增「改动写入」，仍可选择智能体本身。
- 副本是 Project 里的一个普通智能体，名称为原名称加「（优化副本）」。它带有原智能体的指令、设置、技能、钩子与记忆，并从原智能体的分数开始；不带密钥、应用与定时任务。
- Benchmark 页面列出在它上面优化过的副本与前后分数。「对比」显示每个改动的文件，并可一步把结果用到原智能体。原智能体的名称、描述、记忆、密钥、应用与定时任务不变，之前的版本会先备份。只有 Project 的所有者可以替换智能体。
- 表单只把智能体当前版本的分数当作基线；版本变过之后，会提示先评估一次。
- 此前开始的优化照常进行，任务记录也不受影响。
- 工作台版本为 `2026.12.23.2`。

### Example Benchmark

- Its two tasks now come with the files they name, `notes.txt` and `users.csv`, so an Agent that is evaluated on it gets a real score. Before, the files were missing and an honest Agent scored 0. Both files are invented, and the description says so.
- The CSV task's rubric holds the expected rows. Any order of the steps, any order of the rows and any way of writing the CSV is accepted.
- An Agent that already has the Example sees an update icon on its card. Applying it replaces the copy and its evaluation records, as with any seed.
- The seeds are at `2026.12.23.1`.

- 示例 Benchmark 的两道题现在都附带题目里提到的文件（`notes.txt` 和 `users.csv`），评估后能得到真实评分。此前缺少这两个文件，如实作答的 Agent 只能得 0 分。两个文件均为虚构，说明中已注明。
- CSV 题的评分标准附有正确结果；步骤顺序、行的顺序和 CSV 的书写方式都不影响得分。
- 已有示例的 Agent 会在卡片上看到更新图标；与其他种子一样，更新会替换这份副本及其评估记录。
- 种子版本为 `2026.12.23.1`。

## [0.2.2] — 2026-12-23

### Self-Evolution Workbench

- A score recorded while a Benchmark's page or the list is open now always appears there, within five seconds. The page read the Benchmarks again only when it had itself seen a task running and then done, so it missed a run that finished before the page's first read, and one that recorded its score after a pause. `GET …/benchmarks` and `GET …/tasks` now both carry `revision`, a mark of what the Benchmarks folder holds, and the page reads the list again when the two differ.
- A task whose conversation is idle while its background commands or subagents still work reads as running, not done.
- The workbench is at `2026.12.22.1`.

- 页面打开期间记下的评分现在总会在五秒内出现。此前页面只在自己看到任务从「进行中」变为「已完成」时才重新读取，因此会漏掉首次读取前就已结束的任务，以及停顿之后才写入评分的任务。`GET …/benchmarks` 与 `GET …/tasks` 现都带 `revision`（Benchmark 目录内容的标记），两者不同时页面重新读取列表。
- 对话空闲但后台命令或子 Agent 仍在工作时，任务显示为进行中，不再显示为已完成。

## [0.2.1] — 2026-11-29

### Self-Evolution Workbench

The seeds move out of the workbench folder and into the Agent's data folder, as the product owner asked ([PRFC-0036](https://github.com/Prism-Shadow/penguin-harness-design/pull/635)). A new Project's default Agent gets 44 workbench files instead of 499.

- The seeds travel as one text file in the workbench folder, `seeds.json.gz.b64`: the base64 of gzip'd JSON `{ version, files }`, 47 KB in place of 379 files. On load the handler writes them into its data folder. Every path is checked as a zip import's is, and must start with an id. `scripts/build-seeds.mjs` writes the archive with sorted keys, a fixed gzip header and level 9, beside a per-file copy in the package's `seeds/` (exported as `./seeds/*`) that the harness's gallery and landing page read.
- The built-in Benchmarks are PenguinHarness Benchmark Sec A–E and GDPEVO Essential's six Train / Test pairs. The Example stays: it is the one seed with sample evaluations. `penguinharness-benchmark-biomedical-repeated-measures` is no longer shipped. A copy an Agent already has is left alone.
- The `.seeded` marker records the seed set's version and every id it has written: `{ seedsVersion, ids }`. A later set writes only ids the folder never had. It never touches a Benchmark that is there, and a deleted seed stays deleted.
- A copy whose seed has a later manifest version shows an update icon in the list. Applying it replaces the copy through the overwrite import: the cases become the seed's, the evaluation records are dropped (the confirm says so), the origin becomes `builtin`, and `benchmark_busy` still refuses a copy that is being evaluated. The route is `POST …/benchmarks/:benchmarkId/seed`.
- The markers written before this release read as seeded at the 0.2.0 set, until 1.0: `{ seededAt, placed, kept }` (0.2.0's first load) and `{ migratedAt }` (the harness's upgrade migration). Such an Agent gets none of those seeds again. The marker is rewritten in the new form when the seeds are next written. Users do nothing. Whoever prepares 1.0 removes `lib/legacy-seeds.ts`.
- smol-toml 1.9.1 and yaml 2.9.1 ship as one bundled `.js` each in `lib/vendor/`, 235 KB in place of 88 TypeScript files. The handler loads them at run time from its folder (`lib/toml.ts`, `lib/yaml.ts`, which type them), so the host no longer type-checks or emits them. `scripts/build-vendor.mjs` writes the bundles, and `typecheck` checks them. The workbench folder holds no `*.d.ts`, since a desktop build packs built-in plugins without one.
- The handler reads and writes nothing through a link in its data folder. A linked `.seeding/` is refused before anything is staged. A manifest that is a link lists the Benchmark as unreadable (`benchmark_manifest_invalid`) and does not export. A scoreboard that is a link counts as no evaluations. A linked `.seeded` is not read, and is replaced, not written through.
- The workbench is at `2026.11.29.1`. The Skills and the toolkits are unchanged.

- 种子移出工作台目录：工作台目录只带一个文本归档 `seeds.json.gz.b64`（47 KB，取代 379 个文件），加载时解进 agent 级数据目录，每个路径按 zip 导入的规则检查；包根的 `seeds/` 供 harness 的组件画廊与官网读取。新建 Project 的默认 Agent 由此只装入 44 个工作台文件（原为 499 个）。
- 内置 Benchmark 只有 PenguinHarness Benchmark Sec A–E 与 GDPEVO Essential 的六组 Train / Test，另带示例；不再附带 `penguinharness-benchmark-biomedical-repeated-measures`，已写入的副本不动。
- `.seeded` 标记记下种子集合的版本与写过的全部 id：新版本只补写从未写过的 id，不改动已有的 Benchmark，删掉的不再回来。种子有更高版本时，列表中出现更新图标，确认后经覆盖导入替换，评估记录随之清空，评测进行中仍以 `benchmark_busy` 拒绝。
- 旧标记 `{ seededAt, placed, kept }` 与 `{ migratedAt }` 按「已写入 0.2.0 的种子」读，兼容到 1.0，用户无需操作。
- TOML 与 YAML 解析器改为运行时加载的打包 `.js`（235 KB，取代 88 个 TypeScript 文件），宿主不再编译它们；工作台目录不含 `*.d.ts`。处理器不经由数据目录里的链接读写。

## [0.2.0] — 2026-11-26

### Self-Evolution Workbench

The workbench is now an Agent workbench of the default Agent, in the one form every plugin app takes: a workbench folder with a handler and a page, opened in the app window ([PRFC-0036](https://github.com/Prism-Shadow/penguin-harness-design/pull/619)). The package has no server module and no code entry, and needs nothing from the host that 0.2.19 lacks.

- The package is data only: the card (category `rsi`, preinstalled on `default_agent`), the `benchmark-design` and `agent-evaluation` Skills, and the workbench `workbenches/benchmark/`. There is no code entry: `exports` names subpaths only — `./format` (the format), `./api` (the handler's HTTP contract: its types, `CASES_PER_PAGE` and `casePage`) and `./prompts` (`buildRequest`), the last two importing nothing so a browser can bundle them, and the published files `./workbenches/*` and `./icon.svg`. The server module, its routes, the system app, the start page's Benchmarks count, the `benchmark` id kind and the Project seed slot are gone.
- The workbench's handler (`index.ts`, compiled by the host) serves the Benchmark routes under the workbench's API mount with the requests, answers and error codes of the old `/api/projects/:projectId/benchmarks…` routes: list, create, delete, zip import (JSON or the zip itself) and export, cases a page at a time, statement and rubric files, `benchmark_busy`. Every Project member may create, delete and overwrite.
- Benchmarks belong to the Agent the workbench is installed on, in its agent-level data folder (`<agentDir>/app/data/benchmark/`): removing the workbench removes them, and an Agent export with its workbench data carries them.
- The first load writes the Example and the 18 built-in Benchmarks into the data folder and leaves `.seeded`; nothing is seeded again. `seeds/catalog.json` lists the seeds.
- Create with AI, Import, Evaluate, Optimize and Ask AI start from the page, as the person who pressed Start, through the Web App's own routes: the handler writes the prompt, the page checks the Agent's Skills (offering to install a missing one), opens the conversation with the chosen approval mode and model, sends the request and records the task with the handler. The task list reads each conversation's state as the viewer.
- A hand-made Benchmark's id is proposed from its title on the page; no model is asked.
- The page reads its Project, Agent and server from its own address and the language from its frame. An admin's page reads each machine's copy of the same workbench through the machine proxy, and a machine still on 0.2.19 at its older Project route (until 1.0). Case READMEs show diagram fences as code: the page carries no Mermaid. The page is text only, as an install copies a workbench: its fonts and pictures are inlined as data URIs.
- TOML, YAML and zip support travel in the workbench folder as TypeScript (vendored smol-toml 1.9.1 and yaml 2.9.1; a zip container over `node:zlib`). `ifaces.json` is written by core's `penguin-gen-ifaces`.
- The Skills bring in the shared Harbor adapter (harness #1662), default to `<app_data_dir>/agents/default_agent/app/data/benchmark/<benchmark_id>` and keep Harbor checkouts in the workbench's cache folder (`<agentDir>/app/cache/benchmark/harbor/`). Both are at `2026.11.26.1`; the workbench is at `2026.11.26.1`.

- 自进化工作台改为默认 Agent 的 Agent 工作台，即所有插件应用共用的那一种形式：工作台目录里有处理器与页面，在应用窗口中打开。包不带服务端模块与代码入口，也不需要 0.2.19 之外的宿主能力。
- Benchmark 归装有本工作台的 Agent 所有，存在其 agent 级数据目录；处理器沿用原数据接口的请求、应答与错误码，任何成员都可以创建、删除与覆盖导入。首次加载写入种子并留下 `.seeded`。
- 「开始」由页面以点击者的身份经 Web App 自己的接口发起；手动创建的 id 由页面按标题生成；页面不带 Mermaid。两个 Skill 合入共享的 Harbor adapter，缺省路径改为 `default_agent`，Harbor 检出改到工作台缓存目录。

### RSI toolkits

- Every toolkit's default Benchmark folder is the default Agent's Self-Evolution Workbench data folder (`…/agents/default_agent/app/data/benchmark/…`), including the demo Benchmarks APE and OPRO write. Each toolkit's Skill is at `2026.11.26.1`.
- New versions: `default-rsi-toolkit` 0.2.20; `ace-rsi-toolkit`, `ape-rsi-toolkit`, `awm-rsi-toolkit`, `opro-rsi-toolkit`, `rrsi-rsi-toolkit`, `skilladam-rsi-toolkit`, `skillopt-rsi-toolkit` and `trace-rsi-toolkit` 0.2.19-rc.2; `openskill-rsi-toolkit` 0.2.22-rc.2. `ifaces.json` is written by core 0.2.19's `penguin-gen-ifaces`.
- 各工具包的缺省 Benchmark 目录改为默认 Agent 自进化工作台的数据目录（含 APE 与 OPRO 写入演示 Benchmark 的位置），Skill 版本均为 `2026.11.26.1`，各包版本见上。

## [0.1.0] — 2026-11-25

### RSI workbench

- The RSI workbench reaches its first stable version, 0.1.0, with the content of 0.1.0-rc.2.
- RSI 工作台发布首个正式版 0.1.0，内容与 0.1.0-rc.2 相同。

### RSI toolkits

- The Default RSI toolkit reaches its stable 0.2.19 version, with the content of 0.2.19-rc.1. The other toolkits are unchanged.
- Default RSI 工具包发布正式版 0.2.19，内容与 0.2.19-rc.1 相同。其余工具包没有变化。

## [0.1.0-rc.2] — 2026-11-23

### RSI toolkits

- The RSI Platform now maintains the Default, OPRO, APE, ACE, AWM, SkillAdam, SkillOpt, OpenSkill, Trace and RRSI toolkit plugins. Each is a separate GitHub Release asset with its own package name and version.
- RSI 平台现同时维护 Default、OPRO、APE、ACE、AWM、SkillAdam、SkillOpt、OpenSkill、Trace 与 RRSI 工具包。各工具包保留独立包名和版本，在同一 GitHub Release 提供各自的安装包。

## [0.1.0-rc.1] - 2026-11-22

The first version: the harness's Evaluation Center as the external built-in plugin 「自进化工作台」 / Self-Evolution Workbench ([PRFC-0036](https://github.com/Prism-Shadow/penguin-harness-design/pull/503)).

- The data routes under `/api/projects/:projectId/benchmarks` (list, create, delete, zip import and export, cases and their files), moved from the harness with their requests, answers and error codes; the Benchmarks live in the folder the host names for the app (`AppData`).
- An admin's list and case list read each machine's copies apart (`?machine=<id>`) and merge them on the page as each answers, so this server's rows never wait on a machine; a Benchmark's cases are asked only of the machines that hold it.
- `GET …/benchmarks/context` and `POST` / `GET …/benchmarks/tasks`: Create with AI, Import with an Agent, Evaluate, Optimize and Ask AI start an Agent task as the person's own conversation, with the approval mode the form chose (allow-all by default); a missing Skill refuses the start and names the plugin; the tasks are recorded in the app's state folder and listed with their state.
- The page, rewritten as an iframe app (React and `@prismshadow/penguin-ui` bundled), opened in the App Center's window; it keeps its place in the window's address and opens conversations in the host.
- The `benchmark-design` and `agent-evaluation` Skills (from `@penguinharness/agent-evaluation`), version `2026.11.20.2`.
- Seeds: the Example Benchmark and the 18 built-in Benchmarks of penguin-harness-benchmark at `b44bb87`; the start page's Benchmarks count (7).
- `@penguinharness/rsi-workbench/format`: the manifest and scoreboard format, and `docs/format.md`.
