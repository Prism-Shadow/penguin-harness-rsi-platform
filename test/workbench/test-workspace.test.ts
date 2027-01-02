/**
 * The Workspace of a test run, as the Agent that evaluates asks the workbench for it.
 *
 * - Given an Agent, a Benchmark and a case by their ids, a new folder in that Agent's `workspaces/`
 *   holds the case's Statement and nothing else.
 * - Given anything but an id for one of them — a path, a blank before a slash, `~`, `..`, nothing —
 *   or a folder that is a link or holds one, it is refused, and nothing is copied or left behind.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  canCreateSymlink,
  createTestWorkbench,
  errorOf,
  statusOf,
  type TestWorkbench,
} from "../helpers/workbench.js";

const links = await canCreateSymlink();
const ids = { test_agent_id: "clerk", benchmark_id: "mail", case_id: "CASE-01" };

let wb: TestWorkbench;
let agentDir = "";
let caseDir = "";

beforeEach(async () => {
  wb = await createTestWorkbench();
  agentDir = path.join(wb.root, "projects", "p1", "agents", "clerk");
  caseDir = path.join(wb.dataDir, "mail", "CASE-01");
  const files = {
    [path.join(agentDir, "agent_state", "system_config.yaml")]: "version: 1\n",
    [path.join(wb.dataDir, "mail", "benchmark_config.toml")]: 'id = "mail"\ntitle = "Mail"\n',
    [path.join(caseDir, "statement", "README.md")]: "# Sort the mail\n",
    [path.join(caseDir, "statement", "files", "mail.txt")]: "Dear all\n",
    [path.join(caseDir, "rubric", "README.md")]: "The answer is SHOP.\n",
    [path.join(wb.root, "keys.txt")]: "secret\n",
  };
  for (const [file, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, text);
  }
});
afterEach(() => wb.dispose());

const made = () => fs.readdir(path.join(agentDir, "workspaces")).catch(() => []);

describe("a Workspace asked for by ids", () => {
  it("is a new folder of the Agent with the Statement alone", async () => {
    const answers = [await wb.post("/workspaces", ids), await wb.post("/workspaces", ids)];
    const [one, two] = answers.map((res) => (res.body as { workspace: string }).workspace);

    expect(answers.map(statusOf)).toEqual([201, 201]);
    expect(one).not.toBe(two);
    expect(path.dirname(one!)).toBe(path.join(agentDir, "workspaces"));
    expect((await fs.readdir(one!, { recursive: true })).sort()).toEqual([
      "README.md",
      "files",
      path.join("files", "mail.txt"),
    ]);
  });

  it("is refused for an Agent, a Benchmark or a case that is not there", async () => {
    for (const other of [
      { test_agent_id: "nobody" },
      { benchmark_id: "post" },
      { case_id: "CASE-02" },
    ]) {
      expect(statusOf(await wb.post("/workspaces", { ...ids, ...other }))).toBe(404);
    }
    expect(await made()).toEqual([]);
  });
});

describe("a copy command gone wrong has no counterpart here", () => {
  // `cp -r <case>/statement / <workspace>/` and its relatives, as the field a model would fill.
  const slips = [
    "CASE-01/statement /",
    "CASE-01 /",
    "/",
    "~",
    "..",
    "../../..",
    ".",
    "",
    "$CASE",
    "CASE-*",
    "CASE-01/../../..",
    "/etc",
  ];

  it.each(Object.keys(ids).flatMap((field) => slips.map((slip) => [field, slip] as const)))(
    "%s %j is refused, and nothing is copied",
    async (field, slip) => {
      const status = statusOf(await wb.post("/workspaces", { ...ids, [field]: slip }));
      expect([400, 404]).toContain(status);
      expect(await made()).toEqual([]);
    },
  );

  it("nor does a missing field", async () => {
    expect(statusOf(await wb.post("/workspaces", { test_agent_id: "clerk" }))).toBe(400);
    expect(await made()).toEqual([]);
  });
});

describe.runIf(links)("a link that leads out", () => {
  it("in the Statement is refused, and nothing of it is copied", async () => {
    await fs.symlink(wb.root, path.join(caseDir, "statement", "files", "all"));

    const res = await wb.post("/workspaces", ids);
    expect(statusOf(res)).toBe(400);
    expect(errorOf(res).code).toBe("statement_invalid");
    expect(await made()).toEqual([]);
  });

  it("in place of the Statement or of the case is refused", async () => {
    await fs.rename(path.join(caseDir, "statement"), path.join(caseDir, "kept"));
    await fs.symlink(wb.root, path.join(caseDir, "statement"));
    expect(statusOf(await wb.post("/workspaces", ids))).toBe(404);

    await fs.mkdir(path.join(wb.root, "statement"));
    await fs.symlink(wb.root, path.join(wb.dataDir, "mail", "CASE-09"));
    const res = await wb.post("/workspaces", { ...ids, case_id: "CASE-09" });
    expect(statusOf(res)).toBe(404);
    expect(await made()).toEqual([]);
  });

  it("in place of the Agent's workspaces folder is refused, and nothing lands behind it", async () => {
    const outside = path.join(wb.root, "outside");
    await fs.mkdir(outside);
    await fs.symlink(outside, path.join(agentDir, "workspaces"));

    expect(statusOf(await wb.post("/workspaces", ids))).toBe(400);
    expect(await fs.readdir(outside)).toEqual([]);
  });
});
