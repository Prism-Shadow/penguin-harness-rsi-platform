/**
 * Which cases an optimization practises on and which it holds back (PRFC-0061): a fixed rule, so
 * nobody picks, and the same one for every run on the Benchmark.
 */
import { createHash } from "node:crypto";

export interface Split {
  practice: string[];
  heldBack: string[];
}

/**
 * The cases in the order of SHA-256 over `<benchmark id>/<case id>`, each to the side that has
 * fewer, practice first. A case an earlier run put on a side stays there, so a case an Agent has
 * practised on never becomes a held-back one.
 */
export function splitCases(
  benchmarkId: string,
  caseIds: readonly string[],
  earlier: readonly Split[] = [],
): Split {
  const key = (id: string) => createHash("sha256").update(`${benchmarkId}/${id}`).digest("hex");
  const ordered = [...caseIds].sort((a, b) => (key(a) < key(b) ? -1 : 1));
  const practised = new Set(earlier.flatMap((s) => s.practice));
  const held = new Set(earlier.flatMap((s) => s.heldBack).filter((id) => !practised.has(id)));
  const side = new Map<string, boolean>();
  let lead = 0;
  for (const id of ordered) {
    if (practised.has(id)) lead++;
    else if (held.has(id)) lead--;
    else continue;
    side.set(id, practised.has(id));
  }
  for (const id of ordered) {
    if (side.has(id)) continue;
    const practise = lead <= 0;
    side.set(id, practise);
    lead += practise ? 1 : -1;
  }
  return {
    practice: ordered.filter((id) => side.get(id)),
    heldBack: ordered.filter((id) => !side.get(id)),
  };
}
