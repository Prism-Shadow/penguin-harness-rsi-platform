/**
 * A built-in Benchmark's later revision, offered in the list and applied by a member
 * (workbenches/benchmark/lib/seed-updates.ts, through the handler's routes).
 *
 * Given a data folder seeded at one seed set, and then a workbench whose archive carries a later
 * revision of one seed:
 * - The list marks that Benchmark with the seed's version; one whose seed is the same version, one
 *   whose versions are of two kinds and a Benchmark of the member's own carry no mark.
 * - Applying it (`POST …/benchmarks/:id/seed`) replaces the copy whole with the seed's package:
 *   the new cases, no evaluations, origin `builtin`. The list then marks it no more.
 * - While an evaluation of it is still running, applying it is refused with `benchmark_busy`, and
 *   the copy is left as it was.
 * - An id no seed has, or a seed whose copy someone deleted, is a 404.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { parse as parseToml, stringify as stringifyToml } from "smol-toml";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BenchmarksResponse } from "../../workbenches/benchmark/lib/api.js";
import { createWorkbench } from "../../workbenches/benchmark/lib/workbench.js";
import { write } from "../helpers/files.js";
import {
  agentFolders,
  errorOf,
  fakeHost,
  requestOf,
  statusOf,
  tempRoot,
  writeSeedsArchive,
  type FakeHost,
} from "../helpers/workbench.js";

/** A seed as build-seeds writes one, at its manifest `version`, with one case. */
function seed(id: string, version: string, statement = `# The case of ${id}\n`) {
  return {
    [`${id}/benchmark_config.toml`]: stringifyToml({
      id,
      title: `Seed ${id}`,
      version,
      status: "published",
      runs: 1,
    }),
    [`${id}/scoreboard.yaml`]: "evaluations: []\n",
    [`${id}/CASE-001-a/statement/README.md`]: statement,
    [`${id}/CASE-001-a/rubric/README.md`]: "- 100 pts\n",
  };
}

const EVALUATED = `evaluations:
  - time: "2026-11-01T00:00:00Z"
    agent_id: default_agent
    version: 1
    provider: deepseek
    model_id: deepseek-v4-pro
    thinking_level: medium
    score: 50
    cost: 0.01
    duration_ms: 1000
    cases:
      - case: CASE-001-a
        score: 50
        cost: 0.01
        duration_ms: 1000
        runs:
          - { score: 50, cost: 0.01, duration_ms: 1000, session_id: s1 }
`;

describe("a seed's later revision", () => {
  let root: string;
  let archive: string;
  let dataDir: string;
  let host: FakeHost;

  beforeEach(async () => {
    root = await tempRoot("rsi-seed-updates-");
    archive = path.join(root, "workbench", "seeds.json.gz.b64");
    host = await fakeHost(root);
    dataDir = agentFolders(root).dataDir;
    await writeSeedsArchive(archive, "2026.12.01.1", {
      ...seed("seed-a", "0.1.2"),
      ...seed("seed-b", "0.1.2"),
      ...seed("seed-c", "2026.10.01.1"),
    });
    await list(createWorkbench(host, { seedsArchive: archive }));
    await write(path.join(dataDir, "seed-a"), "scoreboard.yaml", EVALUATED);
    await write(
      path.join(dataDir, "mine"),
      "benchmark_config.toml",
      stringifyToml({ id: "mine", title: "Mine", version: "0.0.1", status: "published" }),
    );
    // The plugin's next version: a later seed-a; seed-b as it was; seed-c's versions now of two
    // kinds; and a seed that shares an id with nothing here.
    await writeSeedsArchive(archive, "2026.12.08.1", {
      ...seed("seed-a", "0.1.3", "# Revised\n"),
      ...seed("seed-b", "0.1.2"),
      ...seed("seed-c", "0.2.0"),
      ...seed("seed-d", "0.1.0"),
    });
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  async function list(main = createWorkbench(host, { seedsArchive: archive })) {
    return ((await main.handle(requestOf("GET", "/benchmarks"))).body as BenchmarksResponse)
      .benchmarks;
  }
  const marks = (benchmarks: BenchmarksResponse["benchmarks"]) =>
    Object.fromEntries(benchmarks.map((b) => [b.id, b.seedUpdate?.version ?? null]));

  it("is offered on the copy it is later than, and on no other", async () => {
    expect(marks(await list())).toEqual({
      mine: null,
      "seed-a": "0.1.3",
      "seed-b": null,
      "seed-c": null,
      "seed-d": null,
    });
  });

  it("replaces the copy whole once applied: the new cases, no evaluations, origin builtin", async () => {
    const main = createWorkbench(host, { seedsArchive: archive });

    const res = await main.handle(requestOf("POST", "/benchmarks/seed-a/seed", { body: {} }));

    expect(statusOf(res)).toBe(201);
    const after = (await list(main)).find((b) => b.id === "seed-a")!;
    expect(after).toMatchObject({ version: "0.1.3", evaluations: [], origin: { kind: "builtin" } });
    expect(after.seedUpdate).toBeUndefined();
    expect(
      await fs.readFile(
        path.join(dataDir, "seed-a", "CASE-001-a", "statement", "README.md"),
        "utf8",
      ),
    ).toBe("# Revised\n");
    const written = parseToml(
      await fs.readFile(path.join(dataDir, "seed-a", "benchmark_config.toml"), "utf8"),
    );
    expect(written).toMatchObject({ id: "seed-a", version: "0.1.3", origin: { kind: "builtin" } });
  });

  it("is refused with benchmark_busy while an evaluation of the copy is running, which keeps the copy", async () => {
    await write(path.join(dataDir, "seed-a"), ".jobs/job-1.agent-state.tar.gz", "packed\n");
    const main = createWorkbench(host, { seedsArchive: archive });

    const res = await main.handle(requestOf("POST", "/benchmarks/seed-a/seed", { body: {} }));

    expect(statusOf(res)).toBe(409);
    expect(errorOf(res).code).toBe("benchmark_busy");
    const kept = (await list(main)).find((b) => b.id === "seed-a")!;
    expect(kept).toMatchObject({ version: "0.1.2", agentIds: ["default_agent"] });
  });

  it("is a 404 for an id no seed has, and for a seed whose copy was deleted", async () => {
    const main = createWorkbench(host, { seedsArchive: archive });
    expect(statusOf(await main.handle(requestOf("DELETE", "/benchmarks/seed-a")))).toBe(204);

    for (const id of ["mine", "seed-a"]) {
      const res = await main.handle(requestOf("POST", `/benchmarks/${id}/seed`, { body: {} }));
      expect(statusOf(res), id).toBe(404);
    }
  });
});
