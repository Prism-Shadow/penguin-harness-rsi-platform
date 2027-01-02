/**
 * Whose conversation a worker scored (PRFC-0061): no two runs share a Workspace
 * (../test-workspace.ts), so the one that worked in this run's is this run's.
 */
import fs from "node:fs/promises";
import { traceOf } from "./conversations.js";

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
