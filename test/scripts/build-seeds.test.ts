/**
 * build-seeds: the Benchmarks the workbench seeds its data folder with, the archive it carries
 * them in, and their catalog.
 *
 * Given a benchmark repository's `packages/` (a fixture here; the pinned commit in a release):
 * - only the built-in packages are taken — PenguinHarness Benchmark Sec A–E and GDPEVO Essential's
 *   Train and Test packages — and any other package is left out;
 * - each package taken is copied as its manifest and its cases' statements, rubrics and task
 *   configs, with an empty scoreboard, and nothing else of the package comes along;
 * - a package whose id is not its folder's, that is not published, or that has no case stops the
 *   build;
 * - the archive holds every file by `<id>/<path>` at the seed set's version, in path order however
 *   the files were given, as base64 of gzip with no name and no time, and packing the same files
 *   twice gives the same text;
 * - the catalog lists every seed folder by id, with its title, its Chinese title and its
 *   `data_url` when the manifest gives them (packages of one upstream suite share their
 *   `data_url`), in id order; a seed with no title goes by its id, and neither a file beside the
 *   seeds nor a folder without a manifest is listed.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stringify as stringifyToml } from "smol-toml";
import { tempRoot } from "../helpers/workbench.js";
// @ts-expect-error: a plain ES module script, no declarations
import { catalogOf, packSeedsArchive, stagePackages } from "../../scripts/build-seeds.mjs";
import { gunzipSync } from "node:zlib";

/** Every package name in a fixture is taken unless a test says otherwise. */
const ANY = /.*/;

interface PackageOptions {
  title?: string;
  titleZh?: string;
  dataUrl?: string;
  status?: string;
  cases?: string[];
  folder?: string;
}

async function writePackage(packages: string, id: string, options: PackageOptions = {}) {
  const dir = path.join(packages, options.folder ?? id);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, "benchmark_config.toml"),
    stringifyToml({
      id,
      title: options.title ?? id,
      ...(options.titleZh !== undefined ? { title_zh: options.titleZh } : {}),
      status: options.status ?? "published",
      ...(options.dataUrl !== undefined ? { data_url: options.dataUrl } : {}),
    }),
  );
  for (const caseId of options.cases ?? ["CASE-001-a"]) {
    for (const part of ["statement", "rubric"]) {
      await fs.mkdir(path.join(dir, caseId, part), { recursive: true });
      await fs.writeFile(path.join(dir, caseId, part, "README.md"), `# ${part} of ${caseId}\n`);
    }
    await fs.writeFile(path.join(dir, caseId, "task_config.toml"), 'image = "x"\n');
    await fs.writeFile(path.join(dir, caseId, "solution.py"), "print('the answer')\n");
  }
  await fs.writeFile(path.join(dir, "README.md"), "upstream notes\n");
}

describe("build-seeds", () => {
  let base: string;
  let packages: string;
  let out: string;

  beforeEach(async () => {
    base = await tempRoot("rsi-seeds-test-");
    packages = path.join(base, "packages");
    out = path.join(base, "seeds");
    await fs.mkdir(packages);
    await fs.mkdir(out);
  });
  afterEach(async () => {
    await fs.rm(base, { recursive: true, force: true });
  });

  it("takes Sec A–E and GDPEVO Essential's Train and Test packages, and leaves any other out", async () => {
    for (const id of [
      "penguinharness-benchmark-sec-a",
      "penguinharness-benchmark-sec-e",
      "penguinharness-benchmark-sec-f",
      "penguinharness-benchmark-gdpevo-essential-financial-control-train",
      "penguinharness-benchmark-gdpevo-essential-financial-control-test",
      "penguinharness-benchmark-gdpevo-train",
      "penguinharness-benchmark-biomedical-repeated-measures",
    ]) {
      await writePackage(packages, id);
    }

    expect(await stagePackages(packages, out)).toEqual([
      "penguinharness-benchmark-gdpevo-essential-financial-control-test",
      "penguinharness-benchmark-gdpevo-essential-financial-control-train",
      "penguinharness-benchmark-sec-a",
      "penguinharness-benchmark-sec-e",
    ]);
    expect((await fs.readdir(out)).sort()).toEqual([
      "penguinharness-benchmark-gdpevo-essential-financial-control-test",
      "penguinharness-benchmark-gdpevo-essential-financial-control-train",
      "penguinharness-benchmark-sec-a",
      "penguinharness-benchmark-sec-e",
    ]);
  });

  it("packs the archive in path order at the set's version, with no name or time in its gzip, the same text every time", async () => {
    const files = {
      "seed-b/benchmark_config.toml": 'id = "seed-b"\n',
      "seed-a/CASE-001-a/statement/README.md": "# 题目\n",
      "seed-a/benchmark_config.toml": 'id = "seed-a"\n',
    };
    const pack = packSeedsArchive as (version: string, files: Record<string, string>) => string;

    const text = pack("2026.12.01.1", files);

    expect(text).toBe(pack("2026.12.01.1", { ...files }));
    expect(text.split("\n").every((line) => line.length <= 76)).toBe(true);
    const gzip = Buffer.from(text, "base64");
    // No file name flag, a zero mtime.
    expect([gzip[3], gzip.readUInt32LE(4)]).toEqual([0, 0]);
    const unpacked = JSON.parse(gunzipSync(gzip).toString("utf8")) as {
      version: string;
      files: Record<string, string>;
    };
    expect(unpacked.version).toBe("2026.12.01.1");
    expect(Object.keys(unpacked.files)).toEqual([
      "seed-a/CASE-001-a/statement/README.md",
      "seed-a/benchmark_config.toml",
      "seed-b/benchmark_config.toml",
    ]);
    expect(unpacked.files).toEqual(files);
  });

  it("copies a package's manifest and case materials with an empty scoreboard, and nothing else", async () => {
    await writePackage(packages, "bench-a", { dataUrl: "https://example.test/suite-a" });
    expect(await stagePackages(packages, out, ANY)).toEqual(["bench-a"]);
    const files = (await fs.readdir(path.join(out, "bench-a"), { recursive: true }))
      .map((file) => file.split(path.sep).join("/"))
      .sort();
    expect(files).toEqual([
      "CASE-001-a",
      "CASE-001-a/rubric",
      "CASE-001-a/rubric/README.md",
      "CASE-001-a/statement",
      "CASE-001-a/statement/README.md",
      "CASE-001-a/task_config.toml",
      "benchmark_config.toml",
      "scoreboard.yaml",
    ]);
    expect(await fs.readFile(path.join(out, "bench-a", "scoreboard.yaml"), "utf8")).toBe(
      "evaluations: []\n",
    );
  });

  it("stops on a package whose id is not its folder's, one not published, or one with no case", async () => {
    await writePackage(packages, "bench-a", { folder: "bench-b" });
    await expect(stagePackages(packages, out, ANY)).rejects.toThrow(/does not match its folder/);
    await fs.rm(path.join(packages, "bench-b"), { recursive: true });
    await writePackage(packages, "bench-c", { status: "draft" });
    await expect(stagePackages(packages, out, ANY)).rejects.toThrow(/not published/);
    await fs.rm(path.join(packages, "bench-c"), { recursive: true });
    await writePackage(packages, "bench-d", { cases: [] });
    await expect(stagePackages(packages, out, ANY)).rejects.toThrow(/no cases/);
  });

  it("catalogs every seed by id with its title, Chinese title and data_url, in id order", async () => {
    await writePackage(packages, "suite-train", {
      title: "Suite (train)",
      titleZh: "套件（训练）",
      dataUrl: "https://example.test/suite",
    });
    await writePackage(packages, "suite-test", {
      title: "Suite (test)",
      dataUrl: "https://example.test/suite",
    });
    await writePackage(packages, "local", { title: "Local" });
    await stagePackages(packages, out, ANY);

    expect(await catalogOf(out)).toEqual([
      { id: "local", title: "Local" },
      { id: "suite-test", title: "Suite (test)", data_url: "https://example.test/suite" },
      {
        id: "suite-train",
        title: "Suite (train)",
        title_zh: "套件（训练）",
        data_url: "https://example.test/suite",
      },
    ]);
  });

  it("names a seed without a title by its id, leaves blank keys out, and lists neither a file beside the seeds nor a folder without a manifest", async () => {
    await writePackage(packages, "untitled", { title: " ", titleZh: "", dataUrl: "" });
    await stagePackages(packages, out, ANY);
    // The previous build's catalog, and a folder that is no Benchmark.
    await fs.writeFile(path.join(out, "catalog.json"), "[]\n");
    await fs.mkdir(path.join(out, "scratch", "CASE-001-a"), { recursive: true });

    expect(await catalogOf(out)).toEqual([{ id: "untitled", title: "untitled" }]);
  });
});
