/**
 * The Workspace of one test run (PRFC-0061). The workbench makes it, so the worker that scores the
 * run copies nothing; and as no two runs share one, it also tells whose conversation a worker
 * scored.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { traceOf } from "./conversations.js";

/** A new Workspace of the Agent in `agentDir` that holds the case's Statement; its real path. */
export async function makeWorkspace(agentDir: string, caseDir: string): Promise<string> {
  // The name says nothing about the case to the Agent that works in it.
  const dir = path.join(agentDir, "workspaces", `eval-${randomBytes(4).toString("hex")}`);
  await fs.cp(path.join(caseDir, "statement"), dir, { recursive: true, verbatimSymlinks: true });
  return fs.realpath(dir);
}

/** Whether the Agent's conversation `sessionId` worked in `workspace`. */
export async function ranIn(
  agentDir: string,
  sessionId: string,
  workspace: string,
): Promise<boolean> {
  for (const line of (await traceOf(agentDir, sessionId)).split("\n")) {
    try {
      const record = JSON.parse(line) as { type?: unknown; payload?: { workspace?: unknown } };
      if (record.type !== "session_meta") continue;
      return (await fs.realpath(String(record.payload?.workspace))) === workspace;
    } catch {
      continue;
    }
  }
  return false;
}
