/**
 * Optimize on a copy: what an Agent's export holds, the copy made from it, how the two differ
 * later, and the package that takes the copy's State into the original (PRFC-0036, optimizing on a
 * copy). Everything goes through the Web App's own export and import, as the viewer: the page reads
 * and writes the zip, and the host decides who may do what.
 *
 * A copy carries the State that shapes the answers — instructions, settings, Skills, hooks and
 * memories — and leaves out the apps, their data and the schedules, which would run twice. The
 * vault never leaves an Agent. Taking the result over carries the same but the memories: the
 * original keeps its own, as it keeps its name and description.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { parseDocument } from "yaml";
import type { AgentCopyOrigin } from "../api";
import { ApiError, type HostApi } from "./api";

/** An Agent State as an export carries it: each file's bytes by its path below `agent_state/`. */
export type AgentState = ReadonlyMap<string, Uint8Array>;

/** Who an Agent is, which a copy and its original never share. */
export interface AgentIdentity {
  name?: string;
  description?: string;
  version: number;
}

const STATE = "agent_state/";
const CONFIG = "system_config.yaml";
const MEMORY = "memory/";
/** How many ids are tried before a copy is given up (another person may take one meanwhile). */
const ID_TRIES = 5;
const MAX_AGENT_ID = 64;

/** The State in an export (`<agentId>/agent_state/…`). */
export function readState(zip: Uint8Array): AgentState {
  const files = new Map<string, Uint8Array>();
  for (const [name, data] of Object.entries(unzipSync(zip))) {
    const rel = name.slice(name.indexOf("/") + 1);
    if (rel.startsWith(STATE) && !rel.endsWith("/")) files.set(rel.slice(STATE.length), data);
  }
  return files;
}

/** The package an import takes for `agentId`. */
export function packState(agentId: string, state: AgentState): Uint8Array {
  return zipSync(
    Object.fromEntries([...state].map(([path, data]) => [`${agentId}/${STATE}${path}`, data])),
  );
}

function configOf(state: AgentState) {
  const doc = parseDocument(strFromU8(state.get(CONFIG) ?? new Uint8Array()));
  if (doc.errors.length > 0) throw new ApiError(0, "agent_config_unreadable", "");
  return doc;
}

export function identityOf(state: AgentState): AgentIdentity {
  const doc = configOf(state);
  const [name, description, version] = ["name", "description", "version"].map((k) => doc.get(k));
  return {
    ...(typeof name === "string" ? { name } : {}),
    ...(typeof description === "string" ? { description } : {}),
    version: typeof version === "number" && Number.isInteger(version) && version >= 1 ? version : 1,
  };
}

/** `state` under another identity; the rest of its settings file stays as it is written. */
export function withIdentity(state: AgentState, identity: AgentIdentity): AgentState {
  const doc = configOf(state);
  for (const key of ["name", "description", "version"] as const) {
    const value = identity[key];
    if (value === undefined) doc.delete(key);
    else doc.set(key, value);
  }
  return new Map(state).set(CONFIG, strToU8(doc.toString()));
}

const without = (state: AgentState, folder: string): AgentState =>
  new Map([...state].filter(([path]) => !path.startsWith(folder)));

/** The State less who it is and what it remembers: what a copy and its original are compared by. */
const comparable = (state: AgentState): AgentState =>
  withIdentity(without(state, MEMORY), { version: 1 });

/**
 * A mark of what a State holds (53 bits, not for security: a page on plain http has no
 * `crypto.subtle`). It changes with any file but the memories, and not with the name, the
 * description or the version.
 */
export function stateMark(state: AgentState): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  const add = (byte: number) => {
    h1 = Math.imul(h1 ^ byte, 2654435761);
    h2 = Math.imul(h2 ^ byte, 1597334677);
  };
  const files = comparable(state);
  for (const path of [...files.keys()].sort()) {
    for (const byte of strToU8(path)) add(byte);
    add(256);
    for (const byte of files.get(path)!) add(byte);
    add(257);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

export interface StateChange {
  path: string;
  kind: "added" | "removed" | "changed";
  /** Both texts, "" on the side that has no such file; null when either is not text. */
  texts: { before: string; after: string } | null;
}

function textOf(data: Uint8Array | undefined): string | null {
  if (data === undefined) return "";
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);

/** What the copy changed: each file that differs from the original's, by path. */
export function stateChanges(original: AgentState, copy: AgentState): StateChange[] {
  const before = comparable(original);
  const after = comparable(copy);
  const out: StateChange[] = [];
  for (const path of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const was = before.get(path);
    const is = after.get(path);
    if (was !== undefined && is !== undefined && sameBytes(was, is)) continue;
    const texts = [textOf(was), textOf(is)] as const;
    out.push({
      path,
      kind: was === undefined ? "added" : is === undefined ? "removed" : "changed",
      texts: texts[0] === null || texts[1] === null ? null : { before: texts[0], after: texts[1] },
    });
  }
  return out;
}

/** The id for copy number `n` of `agentId`, in the form the host takes for a new Agent. */
function copyId(agentId: string, n: number): string {
  const suffix = n === 1 ? "_optimized" : `_optimized_${n}`;
  const base = agentId.toLowerCase().replace(/[^a-z0-9_]/g, "_");
  const named = /^[a-z]/.test(base) ? base : `a_${base}`;
  return named.slice(0, MAX_AGENT_ID - suffix.length) + suffix;
}

/** The first number whose copy id is free, and that id. */
export function nextCopy(agentId: string, taken: ReadonlySet<string>): { id: string; n: number } {
  let n = 1;
  while (taken.has(copyId(agentId, n))) n++;
  return { id: copyId(agentId, n), n };
}

/** How a copy is called and described, in the interface language. */
export interface CopyWords {
  copyName: (name: string, n: number) => string;
  copyDescription: (name: string, version: number) => string;
}

/** Makes a copy of `of` and answers its id and what it was made from. */
export async function makeCopy(
  host: Pick<HostApi, "exportAgent" | "importAgent">,
  of: { agentId: string; name: string },
  agentIds: readonly string[],
  words: CopyWords,
): Promise<{ agentId: string; original: AgentCopyOrigin }> {
  const { agentId, name } = of;
  const state = readState(await host.exportAgent(agentId, { memory: true }));
  const { version } = identityOf(state);
  const original = { agentId, version, mark: stateMark(state) };
  const taken = new Set(agentIds);
  for (let tried = 1; ; tried++) {
    const { id, n } = nextCopy(agentId, taken);
    const named = withIdentity(state, {
      name: words.copyName(name, n),
      description: words.copyDescription(name, version),
      version,
    });
    try {
      await host.importAgent(id, packState(id, named), { overwrite: false });
      return { agentId: id, original };
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== "agent_exists" || tried >= ID_TRIES) throw e;
      taken.add(id);
    }
  }
}

export interface Comparison {
  original: AgentState;
  copy: AgentState;
  changes: StateChange[];
  /** Whether the original has changed since the copy was made. */
  originalMoved: boolean;
}

/** Reads the copy and its original as they are now. */
export async function compareCopy(
  host: Pick<HostApi, "exportAgent">,
  copyAgentId: string,
  origin: AgentCopyOrigin,
): Promise<Comparison> {
  const [original, copy] = await Promise.all(
    [origin.agentId, copyAgentId].map(async (id) =>
      readState(await host.exportAgent(id, { memory: false })),
    ),
  );
  return {
    original: original!,
    copy: copy!,
    changes: stateChanges(original!, copy!),
    originalMoved: stateMark(original!) !== origin.mark,
  };
}

/**
 * Puts the compared copy's State into the original, which keeps its name, description, memories,
 * secrets, apps and schedules, and moves on to a later version. The host backs the original up
 * first. `original_moved` when the original is no longer what was compared.
 */
export async function takeOver(
  host: Pick<HostApi, "exportAgent" | "importAgent">,
  originalId: string,
  compared: Comparison,
): Promise<{ version: number; backup?: string }> {
  const now = readState(await host.exportAgent(originalId, { memory: false }));
  if (stateMark(now) !== stateMark(compared.original)) throw new ApiError(0, "original_moved", "");
  const { version, ...who } = identityOf(now);
  const next = withIdentity(compared.copy, {
    ...who,
    version: Math.max(version + 1, identityOf(compared.copy).version),
  });
  return host.importAgent(originalId, packState(originalId, next), { overwrite: true });
}
