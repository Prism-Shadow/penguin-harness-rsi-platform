/**
 * Links an Agent left in the workbench's data folder, which its sandboxed commands can write. The
 * handler reads and writes nothing through one (PRFC-0036, "Data": links).
 *
 * Given a data folder and, beside it, files and a folder outside it:
 * - When `.seeding/` is a link to a folder outside, the seeds are not written through it: the
 *   folder stays empty, the host's log says so, and no marker is written. An upload staged there
 *   is refused the same way, writing nothing outside.
 * - When a Benchmark's `benchmark_config.toml` is a link, the Benchmark lists as unreadable
 *   (`benchmark_manifest_invalid`), never with the linked file's title, and does not export.
 * - When a Benchmark's `scoreboard.yaml` is a link, the Benchmark lists with no evaluations, never
 *   with the linked file's.
 * - When `.seeded` is a link, it is not read: the folder counts as seeded at the 0.2.0 set, and
 *   the marker written replaces the link, leaving what it pointed to as it was.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { stringify as stringifyToml } from "smol-toml";
import { zipSync, strToU8 } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BenchmarksResponse } from "../../workbenches/benchmark/lib/api.js";
import { createWorkbench } from "../../workbenches/benchmark/lib/workbench.js";
import { entriesOf, write } from "../helpers/files.js";
import {
  agentFolders,
  canCreateSymlink,
  errorOf,
  fakeHost,
  requestOf,
  statusOf,
  tempRoot,
  writeSeedsArchive,
  type FakeHost,
} from "../helpers/workbench.js";

const describeWithSymlinks = describe.skipIf(!(await canCreateSymlink()));

const SET = "2026.12.01.1";

const manifest = (id: string, title: string) =>
  stringifyToml({ id, title, status: "published", runs: 1 });

/** A scoreboard with one well-formed evaluation, which a copy reading it would list. */
const EVALUATION = `evaluations:
  - time: "2026-11-01T00:00:00Z"
    agent_id: elsewhere-agent
    version: 1
    provider: deepseek
    model_id: deepseek-v4-pro
    thinking_level: medium
    score: 90
    cost: 0.01
    duration_ms: 1000
    cases:
      - case: CASE-001-a
        score: 90
        cost: 0.01
        duration_ms: 1000
        runs:
          - { score: 90, cost: 0.01, duration_ms: 1000, session_id: s1 }
`;

describeWithSymlinks("links in the data folder", () => {
  let root: string;
  let archive: string;
  let dataDir: string;
  let outside: string;
  let host: FakeHost;

  beforeEach(async () => {
    root = await tempRoot("rsi-links-");
    archive = path.join(root, "workbench", "seeds.json.gz.b64");
    await writeSeedsArchive(archive, SET, {
      "seed-a/benchmark_config.toml": manifest("seed-a", "Seed A"),
      "seed-a/CASE-001-a/statement/README.md": "# A case\n",
      "seed-a/CASE-001-a/rubric/README.md": "- 100 pts\n",
    });
    host = await fakeHost(root);
    dataDir = agentFolders(root).dataDir;
    outside = path.join(root, "outside");
    await fs.mkdir(outside);
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  const load = () => createWorkbench(host, { seedsArchive: archive });
  const listed = async (main = load()) =>
    ((await main.handle(requestOf("GET", "/benchmarks"))).body as BenchmarksResponse).benchmarks;

  it("writes no seed through a .seeding link, and says so", async () => {
    await fs.symlink(outside, path.join(dataDir, ".seeding"), "dir");

    expect(await listed()).toEqual([]);

    expect(await entriesOf(outside)).toEqual([]);
    expect(await entriesOf(dataDir)).toEqual([".seeding"]);
    expect(
      host.lines.some((line) => line.includes("Could not seed") && line.includes(".seeding")),
    ).toBe(true);
  });

  it("stages no upload through a .seeding link", async () => {
    const main = load();
    await listed(main);
    await fs.symlink(outside, path.join(dataDir, ".seeding"), "dir");
    const zip = zipSync({
      "bench-b/benchmark_config.toml": strToU8(manifest("bench-b", "Bench B")),
      "bench-b/CASE-001-a/statement/README.md": strToU8("# B case\n"),
      "bench-b/CASE-001-a/rubric/README.md": strToU8("- 100 pts\n"),
    });

    const res = await main.handle(requestOf("POST", "/benchmarks/archive", { bytes: zip }));

    expect(statusOf(res)).toBeGreaterThanOrEqual(400);
    expect(await entriesOf(outside)).toEqual([]);
    expect((await listed(main)).map((b) => b.id)).toEqual(["seed-a"]);
  });

  it("lists a Benchmark whose manifest is a link as unreadable, and exports nothing of it", async () => {
    const main = load();
    await listed(main);
    await write(outside, "benchmark_config.toml", manifest("linked", "Someone else's title"));
    await write(path.join(dataDir, "linked"), "CASE-001-a/statement/README.md", "# A case\n");
    await fs.symlink(
      path.join(outside, "benchmark_config.toml"),
      path.join(dataDir, "linked", "benchmark_config.toml"),
    );

    const linked = (await listed(main)).find((b) => b.id === "linked")!;

    expect(linked).toMatchObject({ title: "linked", status: "failed" });
    expect(linked.manifestError?.code).toBe("benchmark_manifest_invalid");
    const exported = await main.handle(requestOf("GET", "/benchmarks/linked/archive"));
    expect(statusOf(exported)).toBe(409);
    expect(errorOf(exported).code).toBe("benchmark_manifest_invalid");
  });

  it("lists a Benchmark whose scoreboard is a link with no evaluations", async () => {
    const main = load();
    await listed(main);
    const scoreboard = path.join(dataDir, "seed-a", "scoreboard.yaml");
    // As a file of its own, the scoreboard lists its evaluation.
    await fs.writeFile(scoreboard, EVALUATION);
    expect((await listed(main))[0]!.agentIds).toEqual(["elsewhere-agent"]);
    await write(outside, "scoreboard.yaml", EVALUATION);
    await fs.rm(scoreboard);
    await fs.symlink(path.join(outside, "scoreboard.yaml"), scoreboard);

    const [seedA] = await listed(main);

    expect(seedA).toMatchObject({ id: "seed-a", evaluations: [], agentIds: [] });
  });

  it("does not read a .seeded link, and replaces the link, not what it points to", async () => {
    const elsewhere = path.join(outside, "marker.json");
    await fs.writeFile(elsewhere, '{"seedsVersion":"2099.01.01.1","ids":[]}\n');
    await fs.symlink(elsewhere, path.join(dataDir, ".seeded"));

    // Read as the 0.2.0 set, which seed-a is not in: it lands.
    expect((await listed()).map((b) => b.id)).toEqual(["seed-a"]);

    expect(await fs.readFile(elsewhere, "utf8")).toBe('{"seedsVersion":"2099.01.01.1","ids":[]}\n');
    expect((await fs.lstat(path.join(dataDir, ".seeded"))).isFile()).toBe(true);
  });
});
