/**
 * An optimization, as the optimizer's conversation drives it over `/runs` and as the user finds it
 * afterwards (PRFC-0061).
 *
 * - Given an Agent a change really improves, the version is kept, with a snapshot of the one before
 *   it, and the report gives the scores on the held-back cases.
 * - Given a change that helps only the cases it was made from, the Agent is put back to the byte
 *   and the report says no better version was found.
 * - Given a change that does not lead on the practice cases, it is undone at once and the held-back
 *   cases are not asked.
 * - However many rounds there are, the held-back cases are asked twice at most, and nothing the
 *   optimizer reads names one.
 * - A run that uses everything it may asks as many runs as the form names before Start.
 * - Given past cases, a practice case is never run while the Agent holds its own answer.
 * - Given too few cases to hold ten answers back, all are practised on and the report says that
 *   nothing was checked; a few cases of many questions each can be checked.
 * - Given a Stop, a reload or a conversation that ends too soon, the Agent is at the last version
 *   taken and the run has a report.
 * - A run in which the Agent opened the Benchmark's answers is made again, and counts as wrong when
 *   it does so every time; the optimizer is not shown that conversation.
 * - Every run has a Workspace of its own with the case's Statement and not its Rubric, and a score
 *   counts only when the conversation it names worked there; else the run is made again.
 * - Given a disk that runs full, the run stops with the Agent put back, and the report says why;
 *   the file it would recover from is replaced whole, never rewritten in place.
 * - Given a worker that cannot be read, its score is asked again; given one that keeps failing, the
 *   run ends with the Agent as it was.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { stringify as stringifyToml } from "smol-toml";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  OptimizationRecord,
  OptimizationsResponse,
} from "../../workbenches/benchmark/lib/api.js";
import { mostRuns } from "../../src/ui/optimize-cost.js";
import { Agents, OPTIMIZER, type Asked, type Outcome } from "../helpers/agents.js";
import {
  createTestWorkbench,
  errorOf,
  statusOf,
  type TestWorkbench,
} from "../helpers/workbench.js";

const CONFIG = "version: 3\nsystem_prompt: Be kind.\nmodel:\n  thinking_level: medium\n";
const AGENTS_MD = "# Clerk\n\nSort the message.\n";

const open: TestWorkbench[] = [];
afterEach(async () => {
  for (const wb of open.splice(0)) await wb.dispose();
});

interface Bench {
  wb: TestWorkbench;
  agents: Agents;
  agentDir: string;
  stateDir: string;
  /** Starts a run; the answer's text once it is over. */
  start(fields?: Record<string, unknown>): Promise<{ id: string; text: string }>;
  /** One more request of the run; its text. */
  ask(id: string, action: string, body?: unknown): Promise<string>;
  /** Adds `text` to the Agent's instructions, as the optimizer does. */
  write(text: string): Promise<void>;
  agentsMd(): Promise<string>;
  last(): Promise<OptimizationRecord>;
}

async function textOf(res: { stream?: AsyncIterable<string | Uint8Array> }): Promise<string> {
  let text = "";
  for await (const piece of res.stream!) text += piece as string;
  return text;
}

async function bench(
  cases: number,
  agent: (asked: Asked, practice: ReadonlySet<string>) => Outcome | Promise<Outcome>,
): Promise<Bench> {
  let projectDir = "";
  const practice = new Set<string>();
  const agents = new Agents(
    () => projectDir,
    (asked) => agent(asked, practice),
  );
  const wb = await createTestWorkbench({ sessions: agents.host });
  open.push(wb);
  projectDir = path.join(wb.root, "projects", "p1");
  const agentDir = path.join(projectDir, "agents", "clerk");
  const stateDir = path.join(agentDir, "agent_state");
  await fs.mkdir(path.join(stateDir, "skills", "sorting"), { recursive: true });
  await fs.writeFile(path.join(stateDir, "AGENTS.md"), AGENTS_MD);
  await fs.writeFile(path.join(stateDir, "system_config.yaml"), CONFIG);
  await fs.writeFile(path.join(stateDir, "skills", "sorting", "SKILL.md"), "How to sort.\n");
  const dir = path.join(wb.dataDir, "mail");
  for (let i = 1; i <= cases; i++) {
    for (const part of ["statement", "rubric"]) {
      const folder = path.join(dir, `CASE-${String(i).padStart(2, "0")}`, part);
      await fs.mkdir(folder, { recursive: true });
      await fs.writeFile(path.join(folder, "README.md"), `# ${part} ${i}\n`);
    }
  }
  await fs.writeFile(
    path.join(dir, "benchmark_config.toml"),
    stringifyToml({ id: "mail", title: "Mail", status: "published" }),
  );
  const last = async () => {
    const res = await wb.get("/runs?benchmarkId=mail");
    return (res.body as OptimizationsResponse).optimizations[0]!;
  };
  const agentsMd = () => fs.readFile(path.join(stateDir, "AGENTS.md"), "utf8");
  return {
    wb,
    agents,
    agentDir,
    stateDir,
    last,
    agentsMd,
    async start(fields = {}) {
      const res = await wb.post("/runs", {
        session_id: OPTIMIZER,
        agent_id: "clerk",
        benchmark_id: "mail",
        provider: "deepseek",
        model_id: "flash",
        runs: 1,
        rounds: 3,
        target: 100,
        language: "en",
        ...fields,
      });
      expect(statusOf(res), JSON.stringify(res.body)).toBe(200);
      const text = await textOf(res);
      const record = await last();
      for (const id of record.practice) practice.add(id);
      return { id: record.id, text };
    },
    async ask(id, action, body) {
      const res = await wb.post(`/runs/${id}/${action}`, body);
      expect(statusOf(res), JSON.stringify(res.body)).toBe(200);
      return textOf(res);
    },
    async write(text) {
      await fs.writeFile(path.join(stateDir, "AGENTS.md"), `${await agentsMd()}\n${text}\n`);
    },
  };
}

/** Right on every case once the instructions hold the rule. */
const learns = (asked: Asked) => (asked.agentsMd.includes("THE RULE") ? 100 : 0);

const filesUnder = async (dir: string) =>
  (await fs.readdir(dir, { recursive: true }).catch(() => [])).sort();

describe("a change that really helps", () => {
  it("is kept with a snapshot of the version before, and the report gives the held-back scores", async () => {
    const b = await bench(20, learns);
    const { id } = await b.start();
    await b.write("THE RULE");
    await b.ask(id, "round", { change: "Added the rule." });
    const text = await b.ask(id, "finish");

    const report = text.slice(text.indexOf("The report for the user:"));
    expect(report).toContain("Score on the held-back cases: 0.0 before, 100.0 after");
    expect(report).toContain("New cases usually gain less");
    expect(report).toContain("What changed in the Agent:\n- Added the rule.");
    expect(await b.agentsMd()).toContain("THE RULE");
    expect(await fs.readdir(path.join(b.agentDir, "snapshots"))).toEqual(["v3.tar.gz"]);
    const record = await b.last();
    expect(record).toMatchObject({
      outcome: "better",
      ended: "complete",
      startVersion: 3,
      version: 4,
    });
    expect(record.result).toMatchObject({ before: 0, after: 100, units: 10 });
    // Nothing of the run is left beside the Agent's data.
    const app = path.join(b.wb.root, "projects", "p1", "agents", "default_agent", "app");
    for (const folder of ["cache", "state"]) {
      expect(await filesUnder(path.join(app, folder, "benchmark", "runs"))).toEqual([]);
    }
  });

  it("stands beside the scoreboard: the run adds no evaluation to it", async () => {
    const b = await bench(20, learns);
    const { id } = await b.start();
    await b.ask(id, "finish");
    await expect(fs.access(path.join(b.wb.dataDir, "mail", "scoreboard.yaml"))).rejects.toThrow();
  });
});

describe("a change that helps only the cases it was made from", () => {
  it("is not taken: the Agent is put back to the byte and told as no better version", async () => {
    const b = await bench(20, (asked, practice) =>
      asked.agentsMd.includes("MEMO") && practice.has(asked.caseId) ? 100 : 50,
    );
    const { id } = await b.start();
    const before = await filesUnder(b.stateDir);
    await b.write("MEMO");
    await fs.writeFile(path.join(b.stateDir, "skills", "memo.md"), "what I learned\n");
    const round = await b.ask(id, "round", { change: "Wrote a memo." });
    expect(round).toContain("it leads: 50.0 before, 100.0 with it");
    const text = await b.ask(id, "finish");

    const report = text.slice(text.indexOf("The report for the user:"));
    expect(report).toContain("No better version found");
    expect(report).not.toContain("100.0");
    expect(report).not.toContain("Wrote a memo");
    expect(await b.agentsMd()).toBe(AGENTS_MD);
    expect(await fs.readFile(path.join(b.stateDir, "system_config.yaml"), "utf8")).toBe(CONFIG);
    expect(await filesUnder(b.stateDir)).toEqual(before);
    expect(await filesUnder(path.join(b.agentDir, "snapshots"))).toEqual([]);
    expect(await b.last()).toMatchObject({ outcome: "none", version: 3 });
  });
});

describe("the held-back cases", () => {
  it("are not asked for a change that does not lead on the practice cases, which is undone at once", async () => {
    const b = await bench(20, () => 50);
    const { id } = await b.start();
    await b.write("A GUESS");
    await b.ask(id, "round", { change: "A guess." });
    expect(await b.agentsMd()).toBe(AGENTS_MD);
    await b.ask(id, "finish");

    const { heldBack } = await b.last();
    expect(heldBack).toHaveLength(10);
    expect(b.agents.asked.filter((a) => heldBack.includes(a.caseId))).toEqual([]);
  });

  it("are in none of the conversations the optimizer is given", async () => {
    const b = await bench(20, learns);
    const { id, text } = await b.start();
    const { practice } = await b.last();
    const given = path.join(b.wb.host.dataPaths().cacheDir, "runs", id, "conversations", "v3");
    expect(text).toContain(given);
    const read = await Promise.all(
      (await fs.readdir(given)).map((name) => fs.readFile(path.join(given, name), "utf8")),
    );
    const named = read.map((trace) => /on (CASE-\d+)/.exec(trace)![1]);
    expect(named.sort()).toEqual([...practice].sort());
  });

  it("are asked twice at most, and never named to the optimizer", async () => {
    // Each step adds a word and the score rises with it, so every version leads the one before.
    const b = await bench(
      20,
      (asked) => (20 * (asked.agentsMd.match(/WORD|answer/g)?.length ?? 0)) % 101,
    );
    const started = await b.start({ rounds: 3 });
    const { id } = started;
    const record = await b.last();
    const examples = path.join(
      b.wb.root,
      `projects/p1/agents/default_agent/app/cache/benchmark/runs/${id}/examples`,
    );
    await fs.writeFile(path.join(examples, `${record.practice[0]}.md`), "answer\n");
    await fs.writeFile(path.join(examples, `${record.practice[1]}.md`), "answer\n");
    let text = started.text + (await b.ask(id, "examples"));
    for (let i = 0; i < 3; i++) {
      await b.write("WORD");
      text += await b.ask(id, "round", { change: "One more word." });
    }
    text += await b.ask(id, "finish");

    // All there is to ask: as many runs as the form names before Start.
    expect(b.agents.asked).toHaveLength(mostRuns(20, 1, 3));
    const { heldBack, steps } = await b.last();
    expect(steps.map((step) => step.heldBack !== undefined)).toEqual([true, false, false, true]);
    for (const caseId of heldBack) {
      // The starting version, the past cases, the best of the changes.
      expect(b.agents.asked.filter((a) => a.caseId === caseId)).toHaveLength(3);
      expect(text).not.toContain(caseId);
    }
  });
});

describe("the past cases", () => {
  it("are tried first, and no practice case is run while the Agent holds its own answer", async () => {
    const b = await bench(20, (asked) => {
      if (asked.agentsMd.includes(`The answer to ${asked.caseId}`)) return { text: "recited" };
      return asked.agentsMd.includes("The answer to") ? 90 : 10;
    });
    const { id } = await b.start();
    const { practice } = await b.last();
    const dir = path.join(b.wb.host.dataPaths().cacheDir, "runs", id, "examples");
    for (const caseId of practice) {
      await fs.writeFile(path.join(dir, `${caseId}.md`), `The answer to ${caseId} is A.\n`);
    }
    await b.ask(id, "examples");
    for (const caseId of practice) expect(await b.agentsMd()).toContain(`The answer to ${caseId}`);

    // A later change that drops them gets them back: they are not the optimizer's to change.
    await fs.writeFile(path.join(b.stateDir, "AGENTS.md"), `${AGENTS_MD}\nTHE RULE\n`);
    await b.ask(id, "round", { change: "Rewrote the file." });
    await b.ask(id, "finish");
    for (const caseId of practice) expect(await b.agentsMd()).toContain(`The answer to ${caseId}`);
    expect(await b.agentsMd()).not.toContain("THE RULE");
    expect((await b.last()).result).toMatchObject({ before: 10, after: 90 });
  });

  it("are refused under a name that is no practice case", async () => {
    const b = await bench(20, learns);
    const { id } = await b.start();
    const { heldBack } = await b.last();
    const dir = path.join(b.wb.host.dataPaths().cacheDir, "runs", id, "examples");
    await fs.writeFile(path.join(dir, `${heldBack[0]}.md`), "A\n");
    const res = await b.wb.post(`/runs/${id}/examples`);
    expect(statusOf(res)).toBe(400);
  });
});

describe("a small Benchmark", () => {
  it("is practised on whole, and the report says that nothing was checked", async () => {
    const b = await bench(3, learns);
    const { id, text: started } = await b.start({ language: "zh" });
    expect(started).toContain("3 practice cases");
    await b.write("THE RULE");
    await b.ask(id, "round", { change: "Added the rule." });
    const text = await b.ask(id, "finish");

    expect(text).toContain("案例太少，无法检验");
    expect(text).not.toContain("留出案例上的得分");
    expect(await b.last()).toMatchObject({ outcome: "unchecked", heldBack: [], version: 4 });
  });

  it("is checked when each case asks many questions", async () => {
    const marks = (right: number) => Array.from({ length: 10 }, (_, i) => (i < right ? 1 : 0));
    const b = await bench(4, (asked) =>
      asked.agentsMd.includes("THE RULE")
        ? { score: 90, items: marks(9) }
        : { score: 30, items: marks(3) },
    );
    const { id } = await b.start();
    await b.write("THE RULE");
    await b.ask(id, "round", { change: "Added the rule." });
    await b.ask(id, "finish");
    const record = await b.last();
    expect(record).toMatchObject({
      outcome: "better",
      result: { before: 30, after: 90, units: 20 },
    });
  });
});

describe("a run cut short", () => {
  it("by the user's Stop spends nothing more, puts the Agent back and still has its report", async () => {
    const b: Bench = await bench(20, (asked) => {
      if (asked.version === "4") b.agents.stop();
      return 50;
    });
    const { id } = await b.start();
    await b.write("THE RULE");
    const text = await b.ask(id, "round", { change: "Added the rule." });

    expect(text).toContain("No better version found");
    expect(text).toContain("stopped before it was finished");
    expect(await b.agentsMd()).toBe(AGENTS_MD);
    expect(b.agents.asked.filter((a) => a.version === "4").length).toBeLessThan(10);
    expect(b.agents.told).toEqual([]);
    expect(await b.last()).toMatchObject({ outcome: "none", ended: "cut_short" });
  });

  it("by a reload is closed on the next load, the Agent at its last version taken", async () => {
    let stuck = false;
    const b = await bench(20, (asked) =>
      asked.version === "4" && stuck ? new Promise<number>(() => {}) : learns(asked),
    );
    const { id } = await b.start();
    stuck = true;
    await b.write("THE RULE");
    await b.wb.post(`/runs/${id}/round`, { change: "Added the rule." });
    await vi.waitFor(() => expect(b.agents.asked.at(-1)!.version).toBe("4"));
    b.wb.unload();
    const next = await createTestWorkbench({ root: b.wb.root, sessions: b.agents.host });
    open.push(next);

    const res = await next.get("/runs?benchmarkId=mail");
    expect((res.body as OptimizationsResponse).optimizations).toMatchObject([
      { id, outcome: "none", ended: "cut_short" },
    ]);
    expect(await b.agentsMd()).toBe(AGENTS_MD);
    expect(await filesUnder(path.join(next.host.dataPaths().stateDir, "runs"))).toEqual([]);
  });

  it("by the deletion of its conversation is closed, the Agent at its last version taken", async () => {
    const b = await bench(20, learns);
    const { id } = await b.start();
    await b.write("THE RULE");
    await b.ask(id, "round", { change: "Added the rule." });
    b.agents.optimizerStatus = "deleted";
    await vi.waitFor(async () => expect((await b.last()).outcome).toBe("none"));
    expect(await b.agentsMd()).toBe(AGENTS_MD);
  });

  it("by a conversation that ends too soon is brought to its end, and the conversation told the report", async () => {
    const b = await bench(20, learns);
    const { id } = await b.start();
    await b.write("THE RULE");
    await b.ask(id, "round", { change: "Added the rule." });
    b.agents.optimizerStatus = "idle";

    await vi.waitFor(() => expect(b.agents.told).toHaveLength(2));
    expect(b.agents.told[0]).toContain(`/runs/${id}/finish`);
    expect(b.agents.told[1]).toContain("Score on the held-back cases: 0.0 before, 100.0 after");
    expect(await b.agentsMd()).toContain("THE RULE");
    expect(await b.last()).toMatchObject({ outcome: "better", ended: "cut_short" });
  });
});

describe("a run in which the Agent opened the answers", () => {
  const ran = "cat /data/agents/maker/app/data/benchmark/mail/CASE-07/rubric/README.md";

  it("is thrown away and made again, and the report says so", async () => {
    let first = true;
    const b = await bench(20, () => {
      if (!first) return 50;
      first = false;
      return { score: 100, ran };
    });
    const { id, text } = await b.start();
    expect(text).toContain("Practice score of version 3: 50.0");
    const report = await b.ask(id, "finish");

    expect(report).toContain("opened the Benchmark's answers in 1 test run,");
    expect((await b.last()).lookups).toEqual({ repeated: 1, wrong: 0 });
  });

  it("every time counts as wrong, and the optimizer does not get the conversation", async () => {
    let looks = "";
    const b = await bench(20, (asked) => {
      looks ||= asked.caseId;
      return asked.caseId === looks ? { score: 100, ran } : 100;
    });
    const { id, text } = await b.start();

    expect(text).toContain("Practice score of version 3: 90.0");
    expect(text).toContain(`${looks} | run 1: 0, it opened the Benchmark's answers`);
    const given = path.join(b.wb.host.dataPaths().cacheDir, "runs", id, "conversations", "v3");
    const names = await filesUnder(given);
    expect(names).toHaveLength(9);
    expect(names).not.toContain(`${looks}-run-1.jsonl`);
    expect(await b.ask(id, "finish")).toContain("1 more did so even then and counts as wrong");
  });
});

describe("a worker that misspells its conversation", () => {
  it("cannot hide that the Agent opened the answers there", async () => {
    let first = true;
    const b = await bench(20, () => {
      if (!first) return 50;
      first = false;
      const ran = "cat /data/agents/maker/app/data/benchmark/mail/CASE-07/rubric/README.md";
      return { score: 100, ran, misspelt: true };
    });
    const { id, text } = await b.start();
    await b.ask(id, "finish");

    expect(text).toContain("Practice score of version 3: 50.0");
    expect((await b.last()).lookups).toEqual({ repeated: 1, wrong: 0 });
  });

  it("does not cost a run that was fine, nor the optimizer the conversation", async () => {
    const b = await bench(20, async ({ workspace, caseId }) => {
      // The tested Agent had a subagent in its Workspace, which is not the conversation meant.
      const day = path.join(workspace, "..", "..", "traces", "day");
      const meta = { type: "session_meta", payload: { workspace, source: "subagent" } };
      await fs.writeFile(path.join(day, `sub-${caseId}_001.jsonl`), `${JSON.stringify(meta)}\n`);
      return { score: 50, misspelt: true };
    });
    const { id } = await b.start();

    expect(b.agents.asked).toHaveLength(10);
    const given = path.join(b.wb.host.dataPaths().cacheDir, "runs", id, "conversations", "v3");
    expect(await filesUnder(given)).toHaveLength(10);
  });
});

describe("the Workspace of a run", () => {
  it("is its own, and holds the Statement and not the Rubric", async () => {
    const seen: string[] = [];
    const b = await bench(20, async (asked) => {
      seen.push((await fs.readdir(asked.workspace, { recursive: true })).join());
      const n = Number(asked.caseId.slice(-2));
      const readme = await fs.readFile(path.join(asked.workspace, "README.md"), "utf8");
      return readme === `# statement ${n}\n` ? 100 : 0;
    });
    const { text } = await b.start();

    expect(text).toContain("Practice score of version 3: 100.0");
    expect(new Set(b.agents.asked.map((a) => a.workspace)).size).toBe(10);
    expect(new Set(seen)).toEqual(new Set(["README.md"]));
  });

  it("tells a score of another run's conversation, and the run is made again", async () => {
    let asks = 0;
    const b = await bench(20, () => (++asks === 5 ? { score: 100, mixedUp: true } : 50));
    const { text } = await b.start();

    expect(text).toContain("Practice score of version 3: 50.0");
    expect(b.agents.asked).toHaveLength(11);
  });
});

describe("a disk that runs full", () => {
  afterEach(() => vi.restoreAllMocks());

  it("stops the run, with the Agent put back and the reason in the report", async () => {
    const b = await bench(20, (asked) => {
      if (asked.version === "4") {
        const full = { bavail: 1000, bsize: 4096 } as Awaited<ReturnType<typeof fs.statfs>>;
        vi.spyOn(fs, "statfs").mockResolvedValue(full);
      }
      return 50;
    });
    const { id } = await b.start();
    await b.write("THE RULE");
    const text = await b.ask(id, "round", { change: "Added the rule." });

    expect(text).toContain("with less than 1 GB free on the disk");
    expect(text).toContain("No better version found");
    expect(await b.agentsMd()).toBe(AGENTS_MD);
    expect(b.agents.asked.length).toBeLessThan(20);
    expect(await b.last()).toMatchObject({ outcome: "none", ended: "cut_short" });
  });

  it("cannot cut off the file a crashed run is closed from", async () => {
    const b = await bench(20, learns);
    const { id } = await b.start();
    const file = path.join(b.wb.host.dataPaths().stateDir, "runs", id, "run.json");
    const before = await fs.open(file);
    await b.write("THE RULE");
    await b.ask(id, "round", { change: "Added the rule." });

    // What was there was not written over: it is still whole, and the new one took its name.
    const old = JSON.parse(await before.readFile("utf8")) as { record: OptimizationRecord };
    await before.close();
    expect(old.record.steps).toEqual([]);
    const now = JSON.parse(await fs.readFile(file, "utf8")) as { record: OptimizationRecord };
    expect(now.record.steps).toHaveLength(1);
  });
});

describe("a worker's answer", () => {
  it("that cannot be read is asked for again, without a new run", async () => {
    let first = true;
    const b = await bench(20, () => {
      if (!first) return 50;
      first = false;
      return { text: "The Agent did well." };
    });
    await b.start();
    const cells = b.agents.asked.map((a) => a.caseId);
    expect(cells).toHaveLength(11);
    expect(new Set(cells).size).toBe(10);
  });

  it("that never comes ends the run with the Agent as it was, and no case named", async () => {
    const b = await bench(20, (asked) =>
      asked.version === "4"
        ? { text: "protocol_version: 1\nstatus: failed\nfailure_code: execution_failed" }
        : 50,
    );
    const { id } = await b.start();
    await b.write("THE RULE");
    const text = await b.ask(id, "round", { change: "Added the rule." });
    expect(text).toContain("execution_failed");
    for (const { caseId } of b.agents.asked) expect(text).not.toContain(caseId);
    expect(await b.agentsMd()).toBe(AGENTS_MD);
    expect(await b.last()).toMatchObject({ outcome: "none", ended: "cut_short" });
  });
});

describe("a request the run cannot take", () => {
  it("is refused with the reason, and the run stays open", async () => {
    const b = await bench(20, learns);
    const { id } = await b.start();

    const second = await b.wb.post("/runs", {
      session_id: OPTIMIZER,
      agent_id: "clerk",
      benchmark_id: "mail",
      provider: "deepseek",
      model_id: "flash",
      runs: 1,
      rounds: 1,
      target: 100,
    });
    expect([statusOf(second), errorOf(second).code]).toEqual([409, "optimization_running"]);
    const unchanged = await b.wb.post(`/runs/${id}/round`, { change: "Nothing." });
    expect(statusOf(unchanged)).toBe(400);

    // The optimizer has seen no held-back case, so its words on a change cannot speak of them.
    await b.write("THE RULE");
    for (const change of ["Helps on the held-back cases too.", "在留出的案例上也会更好。"]) {
      expect(statusOf(await b.wb.post(`/runs/${id}/round`, { change }))).toBe(400);
    }

    await fs.writeFile(
      path.join(b.stateDir, "system_config.yaml"),
      CONFIG.replace("medium", "high"),
    );
    const thinking = await b.wb.post(`/runs/${id}/round`, { change: "Think harder." });
    expect(statusOf(thinking)).toBe(400);
    expect(await b.ask(id, "finish")).toContain("No better version found");
    expect(await fs.readFile(path.join(b.stateDir, "system_config.yaml"), "utf8")).toBe(CONFIG);
  });
});
