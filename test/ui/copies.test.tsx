/**
 * Optimize works on a copy of the tested agent, and the person decides afterwards what happens to
 * the result (src/ui/agent-copy.ts, src/ui/pages/copies.tsx).
 *
 * Given a Project with an Agent that has instructions, settings, a Skill, a memory and a score:
 * - When Optimize starts as the form opens, the Agent is copied and the copy is what the task
 *   changes; the original's State stays byte for byte what it was. The copy is named after the
 *   original and says where it came from. The task's prompt names both.
 * - When the person picks the agent itself, nothing is copied and the task changes that agent.
 * - When the task cannot start, the copy it made is deleted.
 * - When the tested agent already is a copy, the form changes that copy, from the original's score
 *   while it has none.
 * - When the page is opened later, it lists the copy with both scores; Compare lists only what the
 *   copy changed.
 * - When the person uses the copy in the original, the original gets its instructions, settings and
 *   Skills under its own name and description, keeps its memories, and moves to a later version;
 *   the page says so and where the backup is.
 * - When the original is optimized again after that, the form asks for a score of its new version.
 * - A copy still being optimized, one that changed nothing and a viewer who may not replace an
 *   agent each get told so; an original changed since the copy was made is pointed out first.
 */
import { strToU8 } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentCopy } from "../../src/api";
import { stateMark } from "../../src/ui/agent-copy";
import { zh } from "../../src/ui/strings";
import {
  FakeServer,
  NEW_SESSION,
  PROJECT,
  PROMPT,
  apiError,
  benchmark,
  button,
  click,
  evaluation,
  field,
  hasButton,
  mountApp,
  pick,
  pressStart,
  record,
  serveProject,
  session,
  shows,
  startedTask,
  taskRows,
  text,
  unmountAll,
  waitFor,
  type ProjectFixture,
} from "./helpers";

afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

const ORIGINAL = "helper";
const COPY = "helper_optimized";
const COPY_NAME = zh.copies.copyName("Helper", 1);

const configText = (name: string, version: number, turns = 50) =>
  `# kept as written\nname: ${name}\ndescription: Answers questions\nversion: ${version}\nmax_turns: ${turns}\n`;

/** What the original holds. */
const original = (): Record<string, string> => ({
  "AGENTS.md": "Be helpful.\n",
  "system_config.yaml": configText("Helper", 3),
  "skills/search/SKILL.md": "Search well.\n",
  "memory/MEMORY.md": "The user likes tea.\n",
});

/** The copy after an optimization that changed its instructions and added a Skill. */
const improved = (): Record<string, string> => ({
  ...original(),
  "AGENTS.md": "Be helpful.\nName your sources.\n",
  "system_config.yaml": configText(COPY_NAME, 5),
  "skills/cite/SKILL.md": "Cite.\n",
});

/** The mark the page keeps when it copies the original as it was. */
const MARK = stateMark(
  new Map(Object.entries(original()).map(([path, body]) => [path, strToU8(body)])),
);

const AGENTS = [
  { agentId: "default_agent", name: "Penguin", version: 1 },
  { agentId: ORIGINAL, name: "Helper", version: 3 },
];

function serve(fixture: ProjectFixture = {}): {
  server: FakeServer;
  states: Record<string, Record<string, string>>;
} {
  const states = fixture.states ?? { [ORIGINAL]: original() };
  const server = serveProject(new FakeServer(), {
    agents: AGENTS,
    benchmarks: [
      benchmark({
        evaluations: [evaluation({ agentId: ORIGINAL, version: 3, score: 60, modelId: "m-a" })],
      }),
    ],
    ...fixture,
    states,
  }).install();
  return { server, states };
}

/** The page of the Benchmark, with a copy that was optimized on it. */
async function openWithCopy(fixture: ProjectFixture & { copy?: Partial<AgentCopy> } = {}) {
  const { copy, ...rest } = fixture;
  const { server, states } = serve({
    agents: [...AGENTS, { agentId: COPY, name: COPY_NAME, version: 5 }],
    benchmarks: [
      benchmark({
        evaluations: [
          evaluation({ agentId: ORIGINAL, version: 3, score: 60, modelId: "m-a" }),
          evaluation({ agentId: COPY, version: 5, score: 85, modelId: "m-a" }),
        ],
      }),
    ],
    states: { [ORIGINAL]: original(), [COPY]: improved() },
    copies: [
      {
        agentId: COPY,
        original: { agentId: ORIGINAL, version: 3, mark: MARK },
        benchmarkIds: ["sec-a"],
        createdAt: "2026-12-01T08:00:00.000Z",
        ...copy,
      },
    ],
    ...rest,
  });
  await mountApp({ at: "/sec-a" });
  await waitFor(() => taskRows(zh.copies.title).length === 1, "the copy's row");
  return { server, states };
}

async function openOptimize() {
  await mountApp({ at: "/sec-a" });
  await click(button(zh.benchmark.use));
  await click(button(zh.benchmark.optimize));
}

async function compare() {
  await click(button(zh.copies.compare));
}

const USE = zh.copies.use("Helper");

describe("starting Optimize", () => {
  it("copies the tested agent and changes the copy, the original untouched", async () => {
    const { server, states } = serve();
    await openOptimize();

    const calls = await startedTask(server, await pressStart(server));

    expect(states[ORIGINAL]).toEqual(original());
    const copy = states[COPY]!;
    expect(copy["AGENTS.md"]).toBe("Be helpful.\n");
    expect(copy["skills/search/SKILL.md"]).toBe("Search well.\n");
    expect(copy["memory/MEMORY.md"]).toBe("The user likes tea.\n");
    expect(copy["system_config.yaml"]).toContain(`name: ${COPY_NAME}`);
    expect(copy["system_config.yaml"]).toContain(zh.copies.copyDescription("Helper", 3));
    expect(copy["system_config.yaml"]).toContain("version: 3");
    expect(copy["system_config.yaml"]).toContain("# kept as written");
    expect(calls.prompt.body).toMatchObject({
      targetAgentId: COPY,
      original: { agentId: ORIGINAL, version: 3 },
    });
    expect(calls.prompt.body).not.toHaveProperty("copyOf");
    expect(calls.record.body).toMatchObject({
      targetAgentId: COPY,
      copy: { agentId: ORIGINAL, version: 3 },
    });
    await waitFor(() => taskRows(zh.copies.title).length === 1, "the copy's row");
  });

  it("takes the next free id and name when a copy is there already", async () => {
    const { server, states } = serve({ agents: [...AGENTS, { agentId: COPY, name: COPY_NAME }] });
    await openOptimize();

    await startedTask(server, await pressStart(server));

    expect(states[`${COPY}_2`]!["system_config.yaml"]).toContain(zh.copies.copyName("Helper", 2));
    expect(states[COPY]).toBeUndefined();
  });

  it("changes the agent itself when that is picked, and copies nothing", async () => {
    const { server, states } = serve();
    await openOptimize();

    await pick(zh.copies.changesField, zh.copies.changesSelf("Helper"));
    const calls = await startedTask(server, await pressStart(server));

    expect(calls.prompt.body).toMatchObject({ targetAgentId: ORIGINAL });
    expect(calls.prompt.body).not.toHaveProperty("original");
    expect(calls.record.body).toMatchObject({ targetAgentId: ORIGINAL });
    expect(calls.record.body).not.toHaveProperty("copy");
    expect(Object.keys(states)).toEqual([ORIGINAL]);
  });

  it("deletes the copy again when the task does not start", async () => {
    const { server } = serve();
    server.on("POST", `/api/sessions/${NEW_SESSION}/tasks`, apiError(400, "x", "No API key."));
    await openOptimize();

    await pressStart(server);
    await waitFor(() => shows("No API key."), "the refusal");

    expect(server.seen("DELETE", `${PROJECT}/agents/${COPY}`)).toHaveLength(1);
  });

  it("goes on with a copy itself, from the original's score while it has none", async () => {
    const { server } = serve({
      agents: [...AGENTS, { agentId: COPY, name: COPY_NAME, version: 3 }],
      states: { [ORIGINAL]: original(), [COPY]: original() },
      copies: [
        {
          agentId: COPY,
          original: { agentId: ORIGINAL, version: 3, mark: MARK },
          benchmarkIds: ["sec-a"],
          createdAt: "2026-12-01T08:00:00.000Z",
        },
      ],
    });
    await openOptimize();

    await pick(zh.benchmark.testedAgent, COPY_NAME);
    expect(field(zh.copies.changesField).textContent).toContain(zh.copies.changesSelf(COPY_NAME));
    expect(shows(zh.benchmark.baselineLine("60", 70))).toBe(true);
    const calls = await startedTask(server, await pressStart(server));

    expect(calls.prompt.body).toMatchObject({
      targetAgentId: COPY,
      original: { agentId: ORIGINAL, version: 3 },
    });
    expect(calls.sequence.filter((r) => r.includes("/import"))).toEqual([]);
  });
});

describe("the copy on the Benchmark's page", () => {
  it("shows where it came from and both scores, and compares only what it changed", async () => {
    await openWithCopy();

    const row = text(taskRows(zh.copies.title)[0]!);
    expect(row).toContain(COPY_NAME);
    expect(row).toContain(zh.copies.madeFrom("Helper", 3));
    expect(row).toContain("60 → 85");
    await compare();
    await waitFor(() => shows(zh.copies.changes(2)), "the changes");

    expect(hasButton(`${zh.copies.kinds.changed} AGENTS.md`)).toBe(true);
    expect(hasButton(`${zh.copies.kinds.added} skills/cite/SKILL.md`)).toBe(true);
    await click(button(`${zh.copies.kinds.changed} AGENTS.md`));
    expect([...document.querySelectorAll("ins")].map(text)).toContain("Name your sources.");
  });

  it("goes into the original in one step, which keeps who it is and what it remembers", async () => {
    const { server, states } = await openWithCopy();
    states[ORIGINAL]!["memory/MEMORY.md"] = "The user likes coffee.\n";

    await compare();
    await waitFor(() => hasButton(USE), "the step");
    await click(button(USE));
    await waitFor(() => shows(zh.copies.done("Helper", 5)), "the confirmation");

    const now = states[ORIGINAL]!;
    expect(now["AGENTS.md"]).toBe("Be helpful.\nName your sources.\n");
    expect(now["skills/cite/SKILL.md"]).toBe("Cite.\n");
    expect(now["system_config.yaml"]).toBe(configText("Helper", 5));
    expect(now["memory/MEMORY.md"]).toBe("The user likes coffee.\n");
    expect(shows(`agents/${ORIGINAL}/snapshots/import-backup-v1.tar.gz`)).toBe(true);
    expect(hasButton(USE)).toBe(false);
    expect(server.seen("POST", `${PROJECT}/agents/import`)).toHaveLength(1);
    await waitFor(
      () => text(taskRows(zh.copies.title)[0]!).includes(zh.copies.usedIn("Helper", 5, "").trim()),
      "the row saying so",
    );
    await click(button(zh.common.close));
    await compare();
    await waitFor(() => shows(zh.copies.alreadyUsed("Helper")), "nothing left to use");
  });

  it("asks for a fresh evaluation before the original, now at another version, is optimized again", async () => {
    await openWithCopy();
    await compare();
    await waitFor(() => hasButton(USE), "the step");
    await click(button(USE));
    await waitFor(() => shows(zh.copies.done("Helper", 5)), "the confirmation");
    await click(button(zh.common.close));

    await click(button(zh.benchmark.use));
    await click(button(zh.benchmark.optimize));

    expect(field(zh.benchmark.testedAgent).textContent).toContain("Helper");
    expect(shows(zh.benchmark.outdatedBaseline("Helper", 5))).toBe(true);
  });

  it("points out that the original changed since, and moves it past its own version", async () => {
    const states = {
      [ORIGINAL]: { ...original(), "system_config.yaml": configText("Helper", 7, 90) },
      [COPY]: improved(),
    };
    await openWithCopy({
      states,
      copy: { original: { agentId: ORIGINAL, version: 3, mark: "1" } },
    });

    await compare();
    await waitFor(() => hasButton(USE), "the step");
    expect(shows(zh.copies.originalMoved("Helper"))).toBe(true);
    await click(button(USE));
    await waitFor(() => shows(zh.copies.done("Helper", 8)), "the confirmation");

    expect(states[ORIGINAL]!["system_config.yaml"]).toBe(configText("Helper", 8));
  });

  it("compares again instead when the original changes while the comparison is open", async () => {
    const { states } = await openWithCopy();
    await compare();
    await waitFor(() => hasButton(USE), "the step");

    states[ORIGINAL]!["AGENTS.md"] = "Changed meanwhile.\n";
    await click(button(USE));
    await waitFor(() => shows(zh.errors.byCode.original_moved!), "the notice");

    expect(states[ORIGINAL]!["AGENTS.md"]).toBe("Changed meanwhile.\n");
    await waitFor(() => shows(zh.copies.originalMoved("Helper")), "the fresh comparison");
  });

  it("offers no step while the copy is still being optimized", async () => {
    await openWithCopy({
      tasks: [
        record({ kind: "optimize", benchmarkId: "sec-a", sessionId: "s-1", targetAgentId: COPY }),
      ],
      sessions: { "s-1": session({ sessionId: "s-1", status: "running" }) },
    });
    await compare();
    await waitFor(() => shows(zh.copies.stillRunning), "the note");

    expect(hasButton(USE)).toBe(false);
  });

  it("offers no step when the copy changed nothing", async () => {
    await openWithCopy({ states: { [ORIGINAL]: original(), [COPY]: original() } });
    await compare();
    await waitFor(() => shows(zh.copies.noChanges("Helper")), "the note");

    expect(hasButton(USE)).toBe(false);
  });

  it("tells a member that only the owner replaces an agent", async () => {
    const { states } = await openWithCopy({ isOwner: false });
    await compare();
    await waitFor(() => hasButton(USE), "the step");
    await click(button(USE));
    await waitFor(() => shows(zh.errors.byCode.owner_required!), "the refusal");

    expect(states[ORIGINAL]).toEqual(original());
  });

  it("is not listed once its agent is gone", async () => {
    serve({
      copies: [
        {
          agentId: COPY,
          original: { agentId: ORIGINAL, version: 3, mark: "0" },
          benchmarkIds: ["sec-a"],
          createdAt: "2026-12-01T08:00:00.000Z",
        },
      ],
    });
    await mountApp({ at: "/sec-a" });
    await waitFor(() => shows("Helper"), "the page");

    expect(taskRows(zh.copies.title)).toEqual([]);
  });
});

it("asks for the preview without copying anything", async () => {
  const { server } = serve();
  await openOptimize();
  await waitFor(() => server.seen("POST", PROMPT).length > 0, "the preview's request");

  expect(server.seen("POST", `${PROJECT}/agents/import`)).toEqual([]);
});
