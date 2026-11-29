/**
 * The seeds archive as the handler reads it (workbenches/benchmark/lib/seeds-archive.ts). The
 * archive sits in the Agent-writable workbench folder, so a load reads it as untrusted.
 *
 * Given a fresh data folder beside a folder outside it:
 * - When the archive names a path that leaves its seed — `..`, an absolute path, a drive letter, a
 *   backslash, a first folder that is not an id, an empty or `.` segment, or a control character —
 *   nothing is written anywhere, the load still answers, and the host's log says why.
 * - When the archive is not one at all (not base64 of gzip'd JSON, no date version), the same.
 * - When the archive holds two paths of one seed that a disk ignoring letter case takes for one
 *   file, the same.
 */
import fs from "node:fs/promises";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { stringify as stringifyToml } from "smol-toml";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BenchmarksResponse } from "../../workbenches/benchmark/lib/api.js";
import { createWorkbench } from "../../workbenches/benchmark/lib/workbench.js";
import { entriesOf } from "../helpers/files.js";
import {
  agentFolders,
  fakeHost,
  requestOf,
  tempRoot,
  writeSeedsArchive,
  type FakeHost,
} from "../helpers/workbench.js";

const SET = "2026.12.01.1";

const good = {
  "seed-a/benchmark_config.toml": stringifyToml({ id: "seed-a", title: "A", status: "published" }),
  "seed-a/CASE-001-a/statement/README.md": "# A case\n",
  "seed-a/CASE-001-a/rubric/README.md": "- 100 pts\n",
};

describe("a seeds archive that names what it may not", () => {
  let root: string;
  let archive: string;
  let dataDir: string;
  let outside: string;
  let host: FakeHost;

  beforeEach(async () => {
    root = await tempRoot("rsi-seeds-guard-");
    archive = path.join(root, "workbench", "seeds.json.gz.b64");
    host = await fakeHost(root);
    dataDir = agentFolders(root).dataDir;
    outside = path.join(root, "outside");
    await fs.mkdir(outside);
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  /** Loads the workbench and lists its Benchmarks; the load must still answer. */
  async function load(): Promise<BenchmarksResponse["benchmarks"]> {
    const main = createWorkbench(host, { seedsArchive: archive });
    const res = await main.handle(requestOf("GET", "/benchmarks"));
    return (res.body as BenchmarksResponse).benchmarks;
  }

  it.each([
    ["a .. segment", "seed-a/../../outside/planted.md"],
    ["an absolute path", "/tmp/planted.md"],
    ["a drive letter", "C:/planted.md"],
    ["a backslash", "seed-a\\..\\..\\outside\\planted.md"],
    ["a first folder that is not an id", "..planted/README.md"],
    ["a file with no seed folder", "planted.md"],
    ["an empty segment", "seed-a//planted.md"],
    ["a . segment", "seed-a/./planted.md"],
    ["a control character", "seed-a/CASE-001-a/statement/pla\u0000nted.md"],
  ])("refuses the whole archive for %s, writing nothing", async (_, name) => {
    await writeSeedsArchive(archive, SET, { ...good, [name]: "planted\n" });

    expect(await load()).toEqual([]);

    expect(await entriesOf(dataDir)).toEqual([]);
    expect(await entriesOf(outside)).toEqual([]);
    expect(host.lines.some((line) => line.includes("seeds archive cannot be used"))).toBe(true);
  });

  it("refuses two paths a disk that ignores letter case takes for one file", async () => {
    await writeSeedsArchive(archive, SET, {
      ...good,
      "seed-a/CASE-001-a/statement/readme.md": "# Another\n",
    });

    expect(await load()).toEqual([]);
    expect(await entriesOf(dataDir)).toEqual([]);
  });

  it.each([
    ["text that is not base64 of gzip", "not an archive\n"],
    [
      "a document with no date version",
      `${gzipSync(JSON.stringify({ version: "0.2.1", files: good })).toString("base64")}\n`,
    ],
    [
      "a document whose files are not text",
      `${gzipSync(JSON.stringify({ version: SET, files: { "seed-a/x.md": 1 } })).toString("base64")}\n`,
    ],
  ])("refuses %s, writing nothing", async (_, text) => {
    await fs.mkdir(path.dirname(archive), { recursive: true });
    await fs.writeFile(archive, text);

    expect(await load()).toEqual([]);
    expect(await entriesOf(dataDir)).toEqual([]);
    expect(host.lines.some((line) => line.includes("seeds archive cannot be used"))).toBe(true);
  });
});
