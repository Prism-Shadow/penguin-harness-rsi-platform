/**
 * The Benchmarks the workbench seeds its data folder with from its seeds archive
 * (workbenches/benchmark/lib/seeds.ts, through the handler's load), with the archive written as
 * scripts/build-seeds.mjs writes the shipped one.
 *
 * Given an archive of two seeds at one seed set, and a fresh data folder:
 * - When the workbench first loads, every seed is written byte for byte and the marker names the
 *   seed set and both ids; an id the data folder already holds is left as it is.
 * - When it loads again at the same seed set, nothing is written: a seed someone deleted stays
 *   deleted. An archive of an earlier set writes nothing either.
 * - When a later seed set arrives, only the ids the marker has never listed are written: a seed
 *   someone edited is left as it is, a deleted one stays deleted, and the marker moves on.
 * - Given a marker the 0.2.0 workbench wrote, or the one the harness's upgrade migration wrote,
 *   the folder counts as seeded at the 0.2.0 set: none of its seeds is written again, a new one
 *   is, and the marker is rewritten in the new form.
 * - When a seed cannot be written, the load still answers with the seeds that landed, says so in
 *   the host's log and leaves the marker as it was; the next load writes it and leaves the others
 *   alone.
 * - When requests arrive before the seeding has finished, they are answered after it.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { stringify as stringifyToml } from "smol-toml";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BenchmarksResponse } from "../../workbenches/benchmark/lib/api.js";
import { createWorkbench } from "../../workbenches/benchmark/lib/workbench.js";
import { entriesOf, exists, write } from "../helpers/files.js";
import {
  agentFolders,
  fakeHost,
  requestOf,
  statusOf,
  tempRoot,
  writeSeedsArchive,
  type FakeHost,
} from "../helpers/workbench.js";

const FIRST_SET = "2026.12.01.1";
const LATER_SET = "2026.12.08.1";

/** A seed's files as build-seeds writes them: its manifest, an empty scoreboard and one case. */
function seed(id: string, title = `Seed ${id}`, statement = `# The case of ${id}\n`) {
  return {
    [`${id}/benchmark_config.toml`]: stringifyToml({ id, title, status: "published", runs: 1 }),
    [`${id}/scoreboard.yaml`]: "evaluations: []\n",
    [`${id}/CASE-001-a/statement/README.md`]: statement,
    [`${id}/CASE-001-a/rubric/README.md`]: "- 100 pts\n",
  };
}

/** Every file under `dir`, "/"-separated, with its text. */
async function filesOf(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const entry of await fs.readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const abs = path.join(entry.parentPath, entry.name);
    out[path.relative(dir, abs).split(path.sep).join("/")] = await fs.readFile(abs, "utf8");
  }
  return out;
}

/** The files of `files` under `id/`, by their path inside the Benchmark. */
function within(files: Record<string, string>, id: string): Record<string, string> {
  return Object.fromEntries(
    Object.entries(files)
      .filter(([rel]) => rel.startsWith(`${id}/`))
      .map(([rel, text]) => [rel.slice(id.length + 1), text]),
  );
}

describe("seeding the data folder", () => {
  let root: string;
  let archive: string;
  let dataDir: string;
  let host: FakeHost;

  beforeEach(async () => {
    root = await tempRoot("rsi-seeds-");
    archive = path.join(root, "workbench", "seeds.json.gz.b64");
    await writeSeedsArchive(archive, FIRST_SET, { ...seed("seed-a"), ...seed("seed-b") });
    host = await fakeHost(root);
    dataDir = agentFolders(root).dataDir;
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  /** A load of the workbench over `host`, as the host loads it after a start or a reload. */
  const load = () => createWorkbench(host, { seedsArchive: archive });
  const listed = async (main = load()) =>
    ((await main.handle(requestOf("GET", "/benchmarks"))).body as BenchmarksResponse).benchmarks;
  const marker = async () =>
    JSON.parse(await fs.readFile(path.join(dataDir, ".seeded"), "utf8")) as unknown;

  it("writes every seed on the first load, byte for byte, and marks the folder with the set and the ids", async () => {
    const benchmarks = await listed();

    expect(benchmarks.map((b) => [b.id, b.title, b.caseCount])).toEqual([
      ["seed-a", "Seed seed-a", 1],
      ["seed-b", "Seed seed-b", 1],
    ]);
    for (const id of ["seed-a", "seed-b"]) {
      expect(await filesOf(path.join(dataDir, id)), id).toEqual(within(seed(id), id));
    }
    expect(await entriesOf(dataDir)).toEqual([".seeded", "seed-a", "seed-b"]);
    expect(await marker()).toEqual({ seedsVersion: FIRST_SET, ids: ["seed-a", "seed-b"] });
  });

  it("leaves an id the data folder already holds as it is", async () => {
    await write(
      path.join(dataDir, "seed-a"),
      "benchmark_config.toml",
      stringifyToml({ id: "seed-a", title: "Mine", status: "published" }),
    );

    const benchmarks = await listed();

    expect(benchmarks.map((b) => [b.id, b.title])).toEqual([
      ["seed-a", "Mine"],
      ["seed-b", "Seed seed-b"],
    ]);
    expect(await exists(path.join(dataDir, "seed-a", "CASE-001-a"))).toBe(false);
  });

  it("writes nothing again at the same seed set, or an earlier one: a deleted seed stays deleted", async () => {
    const first = load();
    expect((await listed(first)).map((b) => b.id)).toEqual(["seed-a", "seed-b"]);
    expect(statusOf(await first.handle(requestOf("DELETE", "/benchmarks/seed-a")))).toBe(204);

    expect((await listed(load())).map((b) => b.id)).toEqual(["seed-b"]);

    await writeSeedsArchive(archive, "2026.11.30.1", { ...seed("seed-a"), ...seed("seed-c") });
    expect((await listed(load())).map((b) => b.id)).toEqual(["seed-b"]);
    expect(await marker()).toEqual({ seedsVersion: FIRST_SET, ids: ["seed-a", "seed-b"] });
  });

  it("at a later seed set writes only the ids never written: an edited seed and a deleted one stay as they are", async () => {
    const first = load();
    await listed(first);
    await write(path.join(dataDir, "seed-a"), "CASE-001-a/statement/notes.md", "mine\n");
    expect(statusOf(await first.handle(requestOf("DELETE", "/benchmarks/seed-b")))).toBe(204);
    await writeSeedsArchive(archive, LATER_SET, {
      ...seed("seed-a", "Seed seed-a, revised", "# Revised\n"),
      ...seed("seed-b"),
      ...seed("seed-c"),
    });

    const benchmarks = await listed(load());

    expect(benchmarks.map((b) => [b.id, b.title])).toEqual([
      ["seed-a", "Seed seed-a"],
      ["seed-c", "Seed seed-c"],
    ]);
    expect(await filesOf(path.join(dataDir, "seed-a"))).toEqual({
      ...within(seed("seed-a"), "seed-a"),
      "CASE-001-a/statement/notes.md": "mine\n",
    });
    expect(await marker()).toEqual({
      seedsVersion: LATER_SET,
      ids: ["seed-a", "seed-b", "seed-c"],
    });
  });

  describe.each([
    ["the 0.2.0 workbench's", { seededAt: "2026-11-27T01:00:00.000Z", placed: [], kept: [] }],
    ["the harness's upgrade migration's", { migratedAt: "2026-11-27T01:00:00.000Z" }],
  ])("given %s marker", (_, old) => {
    it("writes none of the 0.2.0 seeds again, a deleted one included, and writes a new one", async () => {
      // The folder holds one 0.2.0 seed; the Example was deleted after the 0.2.0 load.
      await write(
        path.join(dataDir, "penguinharness-benchmark-sec-a"),
        "benchmark_config.toml",
        "",
      );
      await write(dataDir, ".seeded", `${JSON.stringify(old)}\n`);
      await writeSeedsArchive(archive, LATER_SET, {
        ...seed("example-benchmark"),
        ...seed("penguinharness-benchmark-sec-a"),
        ...seed("seed-new"),
      });

      await listed();

      expect(await entriesOf(dataDir)).toEqual([
        ".seeded",
        "penguinharness-benchmark-sec-a",
        "seed-new",
      ]);
      expect(await filesOf(path.join(dataDir, "penguinharness-benchmark-sec-a"))).toEqual({
        "benchmark_config.toml": "",
      });
      const rewritten = (await marker()) as { seedsVersion: string; ids: string[] };
      expect(rewritten.seedsVersion).toBe(LATER_SET);
      expect(rewritten.ids).toContain("example-benchmark");
      expect(rewritten.ids).toContain("seed-new");
    });
  });

  it("a seed that cannot be written is logged and leaves the marker as it was, and the next load writes it alone", async () => {
    // A file name no disk takes (over 255 bytes) stands in for a write that fails.
    const unwritable = `${"x".repeat(300)}.md`;
    await writeSeedsArchive(archive, FIRST_SET, {
      ...seed("seed-a"),
      ...seed("seed-b"),
      [`seed-b/CASE-001-a/statement/${unwritable}`]: "too long a name\n",
    });

    const benchmarks = await listed();

    expect(benchmarks.map((b) => b.id)).toEqual(["seed-a"]);
    expect(host.lines.some((line) => line.includes("seed-b"))).toBe(true);
    // Neither the marker nor a half-written seed.
    expect(await entriesOf(dataDir)).toEqual(["seed-a"]);

    // Someone has worked on the seed that landed since, and the archive is right again.
    await write(path.join(dataDir, "seed-a"), "CASE-001-a/statement/notes.md", "mine\n");
    await writeSeedsArchive(archive, FIRST_SET, { ...seed("seed-a"), ...seed("seed-b") });
    const again = await listed();

    expect(again.map((b) => b.id)).toEqual(["seed-a", "seed-b"]);
    expect(await filesOf(path.join(dataDir, "seed-b"))).toEqual(within(seed("seed-b"), "seed-b"));
    expect(await exists(path.join(dataDir, "seed-a", "CASE-001-a", "statement", "notes.md"))).toBe(
      true,
    );
    expect(await marker()).toEqual({ seedsVersion: FIRST_SET, ids: ["seed-a", "seed-b"] });
  });

  it("answers requests sent before the seeding finished once it has, with the seeds in place", async () => {
    const main = load();

    const answers = await Promise.all([
      main.handle(requestOf("GET", "/benchmarks")),
      main.handle(requestOf("GET", "/benchmarks/seed-b/cases")),
    ]);

    expect((answers[0].body as BenchmarksResponse).benchmarks.map((b) => b.id)).toEqual([
      "seed-a",
      "seed-b",
    ]);
    expect(answers[1].body).toEqual({ cases: [{ id: "CASE-001-a", title: "The case of seed-b" }] });
  });
});
