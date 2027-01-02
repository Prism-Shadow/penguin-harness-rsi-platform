/**
 * The optimizations made on a Benchmark, in its folder as `optimizations.json` (PRFC-0061): this
 * copy's own, like its scoreboard, and no part of its package. Written by the workbench alone.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { OptimizationRecord } from "../api.js";
import { atomicWriteFile } from "../format/atomic-write.js";
import { readPlainText } from "../format/plain-file.js";

export const OPTIMIZATIONS_FILE = "optimizations.json";

const isRecord = (v: unknown): v is OptimizationRecord => {
  const r = v as Partial<OptimizationRecord> | null;
  return (
    typeof r?.id === "string" &&
    typeof r.agentId === "string" &&
    typeof r.startedAt === "string" &&
    typeof r.outcome === "string" &&
    [r.practice, r.heldBack, r.steps].every(Array.isArray)
  );
};

/** The records of the Benchmark in `benchmarkDir`, oldest first; none for a file that is no list. */
export async function readRecords(benchmarkDir: string): Promise<OptimizationRecord[]> {
  try {
    const text = await readPlainText(path.join(benchmarkDir, OPTIMIZATIONS_FILE));
    const records: unknown = JSON.parse(text);
    return Array.isArray(records) ? records.filter(isRecord) : [];
  } catch {
    return [];
  }
}

/** Writes `record` over the one of its id, or after the others. */
export async function writeRecord(benchmarkDir: string, record: OptimizationRecord): Promise<void> {
  // A Benchmark deleted meanwhile takes its records with it.
  if (!(await fs.stat(benchmarkDir).catch(() => null))?.isDirectory()) return;
  const records = await readRecords(benchmarkDir);
  const at = records.findIndex((r) => r.id === record.id);
  if (at < 0) records.push(record);
  else records[at] = record;
  await atomicWriteFile(
    path.join(benchmarkDir, OPTIMIZATIONS_FILE),
    `${JSON.stringify(records, null, 2)}\n`,
  );
}
