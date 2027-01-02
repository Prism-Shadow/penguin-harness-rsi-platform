# Changelog

Each release's section is the GitHub release's notes. Versions follow semver; the harness pins one exact version.

## [Unreleased]

### Optimize keeps a version only when it is better on cases held back from the work

The default loop used to keep a version when the score rose on the very cases it was tuned on, and told the user that score ([PRFC-0061](https://github.com/Prism-Shadow/penguin-harness-design/blob/main/rfcs/PRFC-0061-held-back-cases.md)). The workbench now runs the loop, and the optimizing Agent only writes the changes.

- About half of a Benchmark's cases are held back by a fixed rule. The optimizing Agent is given copies of the others, the practice cases, and of the conversations on them, and is never told where the Benchmark is, which cases are held back or how one of them went.
- The first version tried is the Agent with the practice cases and their right answers in its `AGENTS.md`, or in a `past-cases` Skill when they are long. The Agent's own changes come after it, one a round. Practice scores of an Agent that holds such answers are taken in two halves, each without its own.
- A version is taken when it leads on the practice cases, scores higher on the held-back ones, and a lead that large comes by luck in at most 20 of 100 tries. The held-back cases are asked at most twice a run, and the starting version as often as the new one. Otherwise `AGENTS.md`, `skills/` and `system_config.yaml` are put back to the byte, also after Stop, a restart or a conversation that ends too soon.
- The user is told the two scores on the held-back cases and how often such a lead is luck, or that no better version was found, and that new cases usually gain less than the score says. The workbench writes the whole report, the changes included, since the optimizing Agent never saw the held-back cases. A Benchmark's page lists its optimizations with the same words. With fewer than ten held-back answers nothing can be checked: the Agent is still optimized, and the report says that the score comes from the cases it practised on.
- Optimize needs no baseline first and adds nothing to `scoreboard.yaml`; its records are in the Benchmark's `optimizations.json`. Runs per case default to 3, and the target is a practice score at which no further change is tried. Before Start the form names the most runs these settings allow and about what they cost at peak price. A test run in which the Agent opened the Benchmark's answers on the disk is thrown away and made again, and counts as wrong when it does so three times; the report says how often that was. The workbench makes each test run's Workspace itself, finds the tested conversation by it, and takes no score without one; it stops with the Agent put back when less than 1 GB is free on the disk. Scores that earlier optimizations wrote to scoreboards stay as they are.
- New routes: `GET` and `POST …/api/runs`, `POST …/api/runs/:id/examples`, `/round` and `/finish`, `GET …/api/runs/:id`. `agent-evaluation` can return `items`, one mark per question, for a Rubric that is a list of separate questions.
- The Skills delete no folder. Replacing a Benchmark on import goes through the workbench's `DELETE …/benchmarks/:benchmarkId`, and temporary folders stay where they are.
- The workbench and `agent-evaluation` are at `2027.01.02.4`, `agent-optimization` is at `2027.01.02.2` and `benchmark-design` at `2027.01.02.1`.

- 默认优化此前在调优所用的同一批案例上分数提高就保留新版本，并把这个分数告诉用户。现在由工作台执行循环，负责优化的智能体只写改动。
- 约一半案例按固定规则留出。负责优化的智能体只拿到其余案例（练习案例）的副本，不知道 Benchmark 在哪里、哪些案例被留出，也不知道任何一个留出案例的得分。
- 第一个候选版本是把练习案例与正确答案写进 `AGENTS.md`（较长时写进 `past-cases` 技能），随后才是它自己的改动，每轮一个。智能体带有这些答案时，练习分分两半测，每一半都不带自己的答案。
- 练习案例上领先、留出案例上得分更高、且这样的领先 100 次里至多 20 次出自运气，才采用新版本。一次运行最多验收两次，新旧版本测同样多遍。否则 `AGENTS.md`、`skills/` 与 `system_config.yaml` 逐字节还原；按下停止、重启或对话提前结束时同样还原。
- 用户看到的是留出案例上的前后得分与这样的领先有多常只是运气，或「没有找到更好的版本」，并提醒新案例上的提升通常更小；整份报告（含改动）由工作台书写，因为负责优化的智能体没有见过留出的案例；Benchmark 页面以同样的说法列出每次优化。留出的答案不足 10 个时无法检验：仍可优化，报告会说明分数来自它练习过的案例。
- 优化不再要求先有基线，也不再写入 `scoreboard.yaml`，记录在 Benchmark 的 `optimizations.json`。每题运行次数缺省为 3；目标分数是练习案例上达到即不再改动的分数。「开始」之前，表单写明这些设置最多评测多少次、按高峰价约多少钱。被测 Agent 在磁盘上翻看了 Benchmark 答案的那次测试作废重测，三次都翻看则按答错计，报告写明有几次。每次测试的 Workspace 由工作台自己建立，并据此找到被测的对话，找不到则分数不算数；磁盘剩余不足 1 GB 时停止优化并还原 Agent。以往优化写入记分的分数原样保留。
- 新增接口 `GET`、`POST …/api/runs`，`POST …/api/runs/:id/examples`、`/round`、`/finish` 与 `GET …/api/runs/:id`。评分细则是一串独立小题时，`agent-evaluation` 可逐题返回 `items`。
- 技能不再删除任何文件夹：导入时替换 Benchmark 改由工作台的 `DELETE …/benchmarks/:benchmarkId` 删除旧目录，临时文件夹留在原处。

## [0.2.3] — 2027-01-02

### Self-Evolution Workbench

- **A scoring Agent no longer copies files.** To evaluate an Agent, the Agent that scores copied each case into a new Workspace with a shell command of its own. One in about 1,100 wrote a blank before a slash (`cp -r <case>/statement / <workspace>/`), which copied the whole disk, keys among it, to where the tested Agent works, until the disk was full. The workbench now makes the Workspace: `POST …/workspaces` takes the ids of the Agent, the Benchmark and the case, no path, copies the case's Statement alone into a new folder of that Agent, and refuses a link. The `agent-evaluation` Skill and the evaluation reference of all nine paper toolkits ask for it and give the evaluation up when they get no Workspace.
- **Check your disk** if an evaluation ever filled it: look for very large folders in `agents/<agent>/workspaces/` of the Project and delete them.
- A Statement that holds a symbolic link can no longer be evaluated; a package never may hold one.
- The workbench is at `2027.01.02.3`. The nine paper toolkits are at `0.2.19-rc.3` (`openskill` at `0.2.22-rc.3`) and need this workbench for their Workspace cases.

- **评分的 Agent 不再复制文件。** 评估时，负责评分的 Agent 用自己写的命令把每道题复制到新的 Workspace。约 1,100 次中有 1 次在斜杠前多写了一个空格（`cp -r <case>/statement / <workspace>/`），结果把整块磁盘（含密钥）复制到被测 Agent 工作的地方，直到磁盘写满。现在由工作台建立 Workspace：`POST …/workspaces` 只接收 Agent、Benchmark 与题目的 id，不接收路径，只把该题的题干复制到该 Agent 的新文件夹，遇到链接即拒绝。`agent-evaluation` 技能与九个论文工具包的评测说明都改为调用它，拿不到 Workspace 就放弃这次评测。
- 如果评估曾经写满磁盘，**请检查**该 Project 的 `agents/<agent>/workspaces/` 下是否有特别大的文件夹，并将其删除。
- 题干中含有符号链接的题目不再能评估；Benchmark 包本来就不允许包含链接。
- 工作台版本为 `2027.01.02.3`。九个论文工具包为 `0.2.19-rc.3`（`openskill` 为 `0.2.22-rc.3`），评测 Workspace 类题目时需要这一版本的工作台。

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
