/**
 * Whose conversation a worker scored (PRFC-0061). No two runs share a Workspace
 * (../test-workspace.ts), so the one that worked in this run's is this run's, whatever the worker
 * calls it: it copies the id by hand, and may get it wrong.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { traceOf } from "./conversations.js";

/**
 * The Workspace a Trace's first record names; null when it is no such record, or that of a subagent,
 * which the tested Agent may start in its own Workspace.
 */
async function workspaceOf(first: string): Promise<string | null> {
  try {
    const { type, payload } = JSON.parse(first) as {
      type?: unknown;
      payload?: { workspace?: unknown; source?: unknown };
    };
    if (type !== "session_meta" || payload?.source === "subagent") return null;
    return await fs.realpath(String(payload?.workspace));
  } catch {
    return null;
  }
}

async function firstLine(file: string): Promise<string> {
  const handle = await fs.open(file);
  try {
    for await (const line of handle.readLines({ autoClose: false })) return line;
    return "";
  } finally {
    await handle.close();
  }
}

/**
 * The id of the Agent's conversation in `workspace`, which the worker reported as `reported`. Null
 * when it reported one that worked elsewhere, as the score is then that one's, and when there is no
 * single conversation in `workspace`.
 */
export async function conversationIn(
  agentDir: string,
  workspace: string,
  reported: string,
): Promise<string | null> {
  const trace = await traceOf(agentDir, reported);
  if (trace !== "") {
    return (await workspaceOf(trace.slice(0, trace.indexOf("\n")))) === workspace ? reported : null;
  }
  const traces = path.join(agentDir, "traces");
  const files = await fs.readdir(traces, { recursive: true }).catch(() => [] as string[]);
  const found: string[] = [];
  for (const file of files.filter((name) => name.endsWith("_001.jsonl"))) {
    const at = await workspaceOf(await firstLine(path.join(traces, file)));
    if (at === workspace) found.push(path.basename(file, "_001.jsonl"));
  }
  return found.length === 1 ? found[0]! : null;
}
