/**
 * The data folder's `.seeded` marker: which seed set the folder was last seeded at, and every seed
 * id that has ever been written there — or found already taken when its turn came. seeds.ts reads
 * it before it writes anything and rewrites it once it is done, so a later seed set adds only ids
 * the folder has never had, and a seed someone deleted stays deleted.
 *
 * Written as `{ "seedsVersion": "<date version>", "ids": [...] }`, whole (a temporary file renamed
 * over it, which replaces a link standing there rather than writing through it). The folder is
 * Agent-writable, so the marker is read only as a plain file; one that is a link, is not this
 * form, or cannot be read reads as an older marker would (legacy-seeds.ts).
 */
import path from "node:path";
import { atomicWriteFile } from "./format/atomic-write.js";
import { DATE_VERSION_PATTERN } from "./format/dates.js";
import { isValidId } from "./format/ids.js";
import { readPlainText } from "./format/plain-file.js";
import { legacySeedMarker } from "./legacy-seeds.js";

/** The marker's name in the data folder. */
export const SEEDED_MARKER = ".seeded";

export interface SeedMarker {
  /** The version of the seed set the folder was last seeded at. */
  seedsVersion: string;
  /** Every seed id written into the folder or found taken there, sorted. */
  ids: string[];
}

/** The marker in `text`, when it is the form this module writes. */
function parseSeedMarker(text: string): SeedMarker | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const { seedsVersion, ids } = parsed as Record<string, unknown>;
  if (typeof seedsVersion !== "string" || !DATE_VERSION_PATTERN.test(seedsVersion)) return null;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string" && isValidId(id))) {
    return null;
  }
  return { seedsVersion, ids: [...(ids as string[])].sort() };
}

/** The marker of `dataDir`, or null when the folder has never been seeded. */
export async function readSeedMarker(dataDir: string): Promise<SeedMarker | null> {
  let text: string;
  try {
    text = await readPlainText(path.join(dataDir, SEEDED_MARKER));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    // There, but a link or unreadable: the folder was seeded at some point all the same.
    return legacySeedMarker();
  }
  return parseSeedMarker(text) ?? legacySeedMarker();
}

/** Writes `marker` as the marker of `dataDir`, replacing whatever stands there. */
export async function writeSeedMarker(dataDir: string, marker: SeedMarker): Promise<void> {
  const ids = [...new Set(marker.ids)].sort();
  await atomicWriteFile(
    path.join(dataDir, SEEDED_MARKER),
    `${JSON.stringify({ seedsVersion: marker.seedsVersion, ids }, null, 1)}\n`,
  );
}
