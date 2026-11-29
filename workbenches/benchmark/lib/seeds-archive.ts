/**
 * The seeds archive the workbench folder carries, `seeds.json.gz.b64`: the Example and the
 * built-in Benchmarks as one text file, written by scripts/build-seeds.mjs. It is the base64 of a
 * gzip'd JSON document `{ version, files: { path: text } }`: `version` names the seed set (a date
 * version, moved on whenever the set or any seed changes) and each `path` is `<id>/<path inside
 * the Benchmark>`. One text file, since the plugin library installs a workbench's files as text
 * and leaves a binary one out.
 *
 * The workbench folder is Agent-writable like the rest of its source, so the archive is read as
 * untrusted: every path goes through the zip import's guard (zip-guards.ts `assertSafeEntryPath`:
 * no absolute path, backslash or `..`), and must also start with a valid id, hold a file below it
 * and no empty, `.` or control-character segment; within one seed, no two paths may be one file on
 * a disk that ignores letter case. What it inflates to is capped, so an archive edited into a
 * compression bomb fails rather than exhausting the server.
 */
import fs from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { DATE_VERSION_PATTERN } from "./format/dates.js";
import { isValidId } from "./format/ids.js";
import { CONTROL_CHARACTER, assertDistinctPaths, assertSafeEntryPath } from "./zip-guards.js";

/** The archive's name in the workbench folder. */
export const SEEDS_ARCHIVE = "seeds.json.gz.b64";

/** The most the archive may inflate to. */
const MAX_INFLATED_BYTES = 64 * 1024 * 1024;

/** The archive, read: its version, and each seed's files by id. */
export interface SeedsArchive {
  version: string;
  /** Per seed id, its files by path inside the Benchmark ("/"-separated), as text. */
  seeds: Map<string, Map<string, string>>;
}

/** The archive cannot be used: not one, out of shape, or naming a path it may not. */
export class SeedsArchiveError extends Error {
  constructor(message: string) {
    super(`The seeds archive cannot be used: ${message}`);
    this.name = "SeedsArchiveError";
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** Checks one path as the module doc says, and splits it into the seed's id and the rest. */
function splitPath(name: string): [string, string] {
  try {
    assertSafeEntryPath(name);
  } catch (error) {
    throw new SeedsArchiveError(error instanceof Error ? error.message : String(error));
  }
  const segments = name.split("/");
  if (
    CONTROL_CHARACTER.test(name) ||
    segments.length < 2 ||
    segments.some((segment) => segment === "" || segment === ".")
  ) {
    throw new SeedsArchiveError(`a path that is not a file inside a seed: ${JSON.stringify(name)}`);
  }
  const [id, ...rest] = segments;
  if (!isValidId(id!)) {
    throw new SeedsArchiveError(`a path whose first folder is not a Benchmark id: ${name}`);
  }
  return [id!, rest.join("/")];
}

/** The archive whose text is `text` (the file's contents), checked as the module doc says. */
export function parseSeedsArchive(text: string): SeedsArchive {
  let document: unknown;
  try {
    const inflated = gunzipSync(Buffer.from(text, "base64"), {
      maxOutputLength: MAX_INFLATED_BYTES,
    });
    document = JSON.parse(inflated.toString("utf8"));
  } catch (error) {
    throw new SeedsArchiveError(error instanceof Error ? error.message : String(error));
  }
  if (!isRecord(document) || !isRecord(document.files)) {
    throw new SeedsArchiveError("it is not a { version, files } document.");
  }
  const { version } = document;
  if (typeof version !== "string" || !DATE_VERSION_PATTERN.test(version)) {
    throw new SeedsArchiveError(`"version" is not a date version: ${JSON.stringify(version)}`);
  }
  const seeds = new Map<string, Map<string, string>>();
  for (const [name, content] of Object.entries(document.files)) {
    const [id, rel] = splitPath(name);
    if (typeof content !== "string") throw new SeedsArchiveError(`${name} is not text.`);
    let files = seeds.get(id);
    if (files === undefined) seeds.set(id, (files = new Map()));
    files.set(rel, content);
  }
  for (const [id, files] of seeds) {
    assertDistinctPaths(files.keys(), (message) => new SeedsArchiveError(`${id}: ${message}`));
  }
  return { version, seeds };
}

/** The archive at `file`, or null when the workbench folder carries none. */
export async function readSeedsArchive(file: string): Promise<SeedsArchive | null> {
  let text: string;
  try {
    text = await fs.readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  return parseSeedsArchive(text);
}
