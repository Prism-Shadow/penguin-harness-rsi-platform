/**
 * The tested Agent's conversations on the practice cases, copied for the optimizer (PRFC-0061). Its
 * own folder also holds those on held-back cases, so the optimizer is sent to the copies.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { Scores } from "./accept.js";

/** The Trace of a conversation of the Agent in `agentDir`; "" when there is none here. */
export async function traceOf(agentDir: string, sessionId: string): Promise<string> {
  const traces = path.join(agentDir, "traces");
  const files = await fs.readdir(traces, { recursive: true }).catch(() => [] as string[]);
  // A long conversation continues in `<session>_002.jsonl` and so on.
  const own = files.filter((f) => path.basename(f).startsWith(`${sessionId}_`)).sort();
  return (await Promise.all(own.map((f) => fs.readFile(path.join(traces, f), "utf8")))).join("");
}

/**
 * Copies each run's Trace to `<to>/<case>-run-<n>.jsonl`; a run with no Trace here is left out, and
 * so is one that looked answers up, which may hold those of held-back cases.
 */
export async function copyConversations(
  agentDir: string,
  scores: Scores,
  to: string,
): Promise<void> {
  await fs.mkdir(to, { recursive: true });
  for (const [caseId, runs] of Object.entries(scores)) {
    for (const [i, { sessionId, lookedUp }] of runs.entries()) {
      const copy = path.join(to, `${caseId}-run-${i + 1}.jsonl`);
      await fs.rm(copy, { force: true });
      const trace = lookedUp === true ? "" : await traceOf(agentDir, sessionId);
      if (trace !== "") await fs.writeFile(copy, trace);
    }
  }
}
