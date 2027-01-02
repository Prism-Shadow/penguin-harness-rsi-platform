/**
 * The part of an Agent State an optimization may change — `AGENTS.md`, `skills/` and
 * `system_config.yaml` — saved, put back exactly, and numbered (PRFC-0061).
 */
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { parse } from "../yaml.js";

const PARTS = ["AGENTS.md", "skills", "system_config.yaml"];
const CONFIG = "system_config.yaml";

async function kindOf(p: string): Promise<"none" | "dir" | "file" | "link"> {
  try {
    const stat = await fs.lstat(p);
    return stat.isSymbolicLink() ? "link" : stat.isDirectory() ? "dir" : "file";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "none";
    throw error;
  }
}

/** Makes `to` what `from` is, writing only what differs; says whether anything did. */
async function mirror(from: string, to: string, write: boolean): Promise<boolean> {
  const [source, target] = await Promise.all([kindOf(from), kindOf(to)]);
  if (source === "dir" && target === "dir") {
    const names = new Set([...(await fs.readdir(from)), ...(await fs.readdir(to))]);
    let changed = false;
    for (const name of names) {
      if (await mirror(path.join(from, name), path.join(to, name), write)) changed = true;
      if (changed && !write) return true;
    }
    return changed;
  }
  if (source === target) {
    if (source === "none") return false;
    const same =
      source === "link"
        ? (await fs.readlink(from)) === (await fs.readlink(to))
        : (await fs.readFile(from)).equals(await fs.readFile(to));
    if (same) return false;
  }
  if (!write) return true;
  if (source === "file" && target === "file") {
    // Beside it and renamed in: on a full disk the file that is there stays whole.
    const next = `${to}.penguin-tmp`;
    try {
      await fs.copyFile(from, next);
      await fs.rename(next, to);
    } catch (error) {
      await fs.rm(next, { force: true });
      throw error;
    }
    return true;
  }
  if (target !== "none") await fs.rm(to, { recursive: true });
  if (source !== "none") await fs.cp(from, to, { recursive: true, verbatimSymlinks: true });
  return true;
}

/** Saves the parts of `stateDir` in `copy`. */
export async function saveState(stateDir: string, copy: string): Promise<void> {
  await fs.mkdir(copy, { recursive: true });
  for (const part of PARTS) await mirror(path.join(stateDir, part), path.join(copy, part), true);
}

/** Puts the parts back as `copy` has them: what was added since is gone, what was changed is undone. */
export async function restoreState(copy: string, stateDir: string): Promise<void> {
  for (const part of PARTS) await mirror(path.join(copy, part), path.join(stateDir, part), true);
}

/** Whether the State differs from `copy` in any part. */
export async function stateDiffers(copy: string, stateDir: string): Promise<boolean> {
  for (const part of PARTS) {
    if (await mirror(path.join(copy, part), path.join(stateDir, part), false)) return true;
  }
  return false;
}

/** What of `system_config.yaml` the runs depend on. */
export interface StateFacts {
  /** A build number, or a label someone wrote. */
  version: number | string;
  /** Not the optimizer's to change: every version is measured under the same ones. */
  fixed: string;
}

export async function stateFacts(stateDir: string): Promise<StateFacts> {
  const text = await fs.readFile(path.join(stateDir, CONFIG), "utf8");
  const config = (parse(text) ?? {}) as Record<string, unknown>;
  const model = (config.model ?? {}) as Record<string, unknown>;
  const version = config.version;
  return {
    version: typeof version === "number" || typeof version === "string" ? version : 1,
    fixed: JSON.stringify([config.system_prompt ?? null, model.thinking_level ?? null]),
  };
}

/** Writes the top-level `version`, leaving every other byte of the file as it is. */
export async function writeVersion(stateDir: string, version: number | string): Promise<void> {
  const file = path.join(stateDir, CONFIG);
  const text = await fs.readFile(file, "utf8");
  const line = `version: ${typeof version === "number" ? version : JSON.stringify(version)}`;
  const next = /^version:.*$/m.test(text)
    ? text.replace(/^version:.*$/m, line)
    : `${line}\n${text}`;
  if (next !== text) await fs.writeFile(file, next);
}

/** The highest version number this Agent has a snapshot of; 0 when it has none. */
export async function highestSnapshot(agentDir: string): Promise<number> {
  const names = await fs.readdir(path.join(agentDir, "snapshots")).catch(() => [] as string[]);
  return Math.max(0, ...names.map((name) => Number(/^v(\d+)\.tar\.gz$/.exec(name)?.[1] ?? 0)));
}

/** Packs the whole State as the harness's snapshots are: no secrets, nothing that is made again. */
export async function packState(agentDir: string, file: string): Promise<void> {
  const skip = [".vault.toml", ".git", ".build", "node_modules", "*.penguin-tmp*"];
  const args = ["-czf", path.basename(file), ...skip.map((name) => `--exclude=${name}`)];
  // Run beside the archive: a Windows tar reads a drive letter in `-f` as a host name.
  await promisify(execFile)("tar", [...args, "-C", agentDir, "agent_state"], {
    cwd: path.dirname(file),
  });
}

/** Keeps the packed State as the Agent's snapshot of `version`, unless it has one. */
export async function keepSnapshot(
  packed: string,
  agentDir: string,
  version: number | string,
): Promise<void> {
  const to = path.join(agentDir, "snapshots", `v${version}.tar.gz`);
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.copyFile(packed, to, fs.constants.COPYFILE_EXCL).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  });
}
