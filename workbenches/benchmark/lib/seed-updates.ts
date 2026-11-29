/**
 * Newer seeds, offered and never written over a copy (PRFC-0036, "Data"). A seed only ever lands
 * in an id the data folder has never had (seeds.ts), so a Benchmark already there keeps its
 * content when a later plugin version ships a newer revision of it. Instead, the list marks it:
 * a Benchmark whose id is a seed's, whose manifest `version` and the seed's are both `x.y.z` or
 * both date versions, and whose seed is the newer, carries `seedUpdate`. A member who applies it
 * sends the seed's package through the overwrite import (store.ts `importArchive`): the directory
 * is replaced whole, its evaluation records with it, and a copy still being evaluated is refused
 * with `benchmark_busy`.
 *
 * The seeds' versions are read from the archive once per load of the handler; a package is read
 * from it again each time one is applied.
 */
import type { BenchmarkSummary } from "./api.js";
import { compareDateVersions, parseDateVersion } from "./format/dates.js";
import { BENCHMARK_MANIFEST, parseBenchmarkManifest } from "./format/manifest.js";
import { readSeedsArchive } from "./seeds-archive.js";
import { writeZip } from "./zip.js";

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/**
 * Whether `candidate` is a later version than `current`: both `x.y.z`, compared part by part, or
 * both date versions. Versions of two kinds, or either one missing, say nothing about which is
 * later, so neither is.
 */
export function isLaterVersion(
  candidate: string | undefined,
  current: string | undefined,
): boolean {
  if (candidate === undefined || current === undefined) return false;
  const a = SEMVER.exec(candidate);
  const b = SEMVER.exec(current);
  if (a !== null && b !== null) {
    for (let i = 1; i <= 3; i++) {
      const delta = Number(a[i]) - Number(b[i]);
      if (delta !== 0) return delta > 0;
    }
    return false;
  }
  if (parseDateVersion(candidate) !== null && parseDateVersion(current) !== null) {
    return compareDateVersions(candidate, current) > 0;
  }
  return false;
}

/** The files of a seed that make its package: the manifest and every `CASE-*` tree. */
function packageFiles(files: ReadonlyMap<string, string>): Array<[string, string]> {
  return [...files]
    .filter(([rel]) => rel === BENCHMARK_MANIFEST || /^CASE-[^/]+\//.test(rel))
    .filter(([rel]) => !rel.split("/").some((segment) => segment.startsWith(".")))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

export class SeedUpdates {
  private versions: Promise<Map<string, string>> | null = null;

  /** `archiveFile`: the workbench folder's seeds archive. */
  constructor(private readonly archiveFile: string) {}

  /** Each seed's manifest version by id; a seed with none, or none that reads, is left out. */
  private seedVersions(): Promise<Map<string, string>> {
    this.versions ??= readSeedsArchive(this.archiveFile).then((archive) => {
      const out = new Map<string, string>();
      for (const [id, files] of archive?.seeds ?? []) {
        const text = files.get(BENCHMARK_MANIFEST);
        if (text === undefined) continue;
        try {
          const { version } = parseBenchmarkManifest(text, id);
          if (version !== undefined) out.set(id, version);
        } catch {
          // A seed whose manifest does not read offers nothing.
        }
      }
      return out;
    });
    // An archive that cannot be read now may be fixed by the next load; this one offers nothing.
    return this.versions.catch(() => new Map());
  }

  /** `benchmarks` with `seedUpdate` set on each whose seed is a later version, as the module says. */
  async mark(benchmarks: BenchmarkSummary[]): Promise<BenchmarkSummary[]> {
    const versions = await this.seedVersions();
    return benchmarks.map((benchmark) => {
      const version = versions.get(benchmark.id);
      return benchmark.manifestError === undefined && isLaterVersion(version, benchmark.version)
        ? { ...benchmark, seedUpdate: { version: version! } }
        : benchmark;
    });
  }

  /** The seed `id`'s package as a zip under one `<id>/` folder; null when no seed has that id. */
  async packageOf(id: string): Promise<Uint8Array | null> {
    const files = (await readSeedsArchive(this.archiveFile))?.seeds.get(id);
    if (files === undefined) return null;
    const utf8 = new TextEncoder();
    return writeZip(
      packageFiles(files).map(([rel, text]) => [`${id}/${rel}`, utf8.encode(text)] as const),
    );
  }
}
