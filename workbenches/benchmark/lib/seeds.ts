/**
 * The Example and built-in Benchmarks, written into the data folder from the workbench folder's
 * seeds archive (seeds-archive.ts; PRFC-0036, "Data") before the handler answers its first request.
 *
 * The data folder's `.seeded` marker (seed-marker.ts) says which seed set it was last seeded at and
 * every id seeding has dealt with. When the archive's version is not newer than the marker's,
 * nothing is looked at again. When it is — or there is no marker yet — every seed whose id the
 * marker does not list is written: staged under `.seeding/` and renamed into place (place.ts), so a
 * Benchmark lands whole or not at all. An id the data folder already holds is left as it is and
 * counted as dealt with. So a Benchmark that is there is never touched, a seed someone deleted
 * never comes back, and a later version's new seeds still arrive. The marker is then rewritten
 * with the archive's version and the ids dealt with; it travels with the workbench's data in an
 * Agent export.
 *
 * A seed whose files cannot be written leaves the marker as it was, so the next load tries again
 * (the ids already in place are left alone then); the load itself never fails over it. Each file
 * is created new (`wx`) in folders made one level at a time in the fresh staging folder, so
 * nothing already standing there — a link above all — is written through.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { compareDateVersions } from "./format/dates.js";
import { placeBenchmark } from "./place.js";
import { readSeedMarker, writeSeedMarker } from "./seed-marker.js";
import { readSeedsArchive } from "./seeds-archive.js";

/** Whether anything is at `p`; a link counts, wherever it points. */
async function occupied(p: string): Promise<boolean> {
  try {
    await fs.lstat(p);
    return true;
  } catch {
    return false;
  }
}

/** Writes one seed's `files` into `stage`, a folder made empty for it (see the module doc). */
async function writeSeed(stage: string, files: ReadonlyMap<string, string>): Promise<void> {
  const made = new Set<string>();
  for (const rel of [...files.keys()].sort()) {
    const segments = rel.split("/");
    for (let i = 1; i < segments.length; i++) {
      const dir = segments.slice(0, i).join("/");
      if (made.has(dir)) continue;
      await fs.mkdir(path.join(stage, ...segments.slice(0, i)));
      made.add(dir);
    }
    await fs.writeFile(path.join(stage, ...segments), files.get(rel)!, {
      encoding: "utf8",
      flag: "wx",
    });
  }
}

/** What a seeding did: the seed set it seeded at, the ids it wrote and the ones already there. */
export interface SeedResult {
  /** False when the marker already names this seed set (or a later one) and nothing was looked at. */
  ran: boolean;
  /** The archive's version; null when the workbench folder carries no archive. */
  version: string | null;
  placed: string[];
  kept: string[];
}

/**
 * Seeds `dataDir` from the archive at `archiveFile` as the module doc says. Throws when a seed
 * could not be written, after writing the rest; the marker is then left as it was.
 */
export async function seedDataFolder(dataDir: string, archiveFile: string): Promise<SeedResult> {
  const marker = await readSeedMarker(dataDir);
  const archive = await readSeedsArchive(archiveFile);
  if (archive === null) return { ran: false, version: null, placed: [], kept: [] };
  if (marker !== null && compareDateVersions(archive.version, marker.seedsVersion) <= 0) {
    return { ran: false, version: archive.version, placed: [], kept: [] };
  }
  await fs.mkdir(dataDir, { recursive: true, mode: 0o700 });
  const dealtWith = new Set(marker?.ids ?? []);
  const placed: string[] = [];
  const kept: string[] = [];
  const failures: string[] = [];
  for (const id of [...archive.seeds.keys()].sort()) {
    if (dealtWith.has(id)) continue;
    if (await occupied(path.join(dataDir, id))) {
      kept.push(id);
      continue;
    }
    try {
      await placeBenchmark(dataDir, id, (stage) => writeSeed(stage, archive.seeds.get(id)!));
      placed.push(id);
    } catch (error) {
      // Another writer placed the id first: it is held, which is all a seed asks.
      const taken =
        (error as NodeJS.ErrnoException).code === "EEXIST" &&
        (await occupied(path.join(dataDir, id)));
      if (taken) kept.push(id);
      else failures.push(`${id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failures.length > 0) {
    throw new Error(`Could not seed ${failures.length} Benchmark(s): ${failures.join("; ")}`);
  }
  await writeSeedMarker(dataDir, {
    seedsVersion: archive.version,
    ids: [...dealtWith, ...placed, ...kept],
  });
  return { ran: true, version: archive.version, placed, kept };
}
