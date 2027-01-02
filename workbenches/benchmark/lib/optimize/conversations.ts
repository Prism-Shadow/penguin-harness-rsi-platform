/**
 * The tested Agent's conversations on the practice cases, copied for the optimizer (PRFC-0061). Its
 * own folder also holds those on held-back cases, so the optimizer is sent to the copies.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { Scores } from "./accept.js";

/** Copies each run's Trace to `<to>/<case>-run-<n>.jsonl`; a run with no Trace here is left out. */
export async function copyConversations(
  agentDir: string,
  scores: Scores,
  to: string,
): Promise<void> {
  const traces = path.join(agentDir, "traces");
  const files = (await fs.readdir(traces, { recursive: true }).catch(() => [] as string[])).sort();
  await fs.mkdir(to, { recursive: true });
  for (const [caseId, runs] of Object.entries(scores)) {
    for (const [i, { sessionId }] of runs.entries()) {
      const copy = path.join(to, `${caseId}-run-${i + 1}.jsonl`);
      await fs.rm(copy, { force: true });
      // A long conversation continues in `<session>_002.jsonl` and so on.
      for (const file of files.filter((f) => path.basename(f).startsWith(`${sessionId}_`))) {
        await fs.appendFile(copy, await fs.readFile(path.join(traces, file)));
      }
    }
  }
}
