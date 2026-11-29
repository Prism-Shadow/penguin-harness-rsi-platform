/**
 * BACKWARD COMPATIBILITY, kept until 1.0: the `.seeded` markers written before the marker named
 * its seed set (PRFC-0036, "Compatibility").
 *
 * - `{ seededAt, placed, kept }`: the 0.2.0 workbench's first load, once it had copied its seeds.
 * - `{ migratedAt }`: the harness's upgrade migration (rsi-workbench-migration.ts), beside the
 *   Benchmarks it moved into the default Agent's workbench data so the workbench would not seed
 *   over them.
 *
 * Either one — and a marker in any other form than seed-marker.ts writes, such as one cut short —
 * reads as seeded at the 0.2.0 set: its version and its 19 ids, below. So an Agent that has either
 * gets none of those seeds again after the upgrade, a deleted one included, and still gets every
 * seed a later version adds; its marker is rewritten in the new form the next time the seeds are
 * written. The user does nothing.
 *
 * Whoever prepares 1.0 removes this module and its one use in seed-marker.ts, and the tests of the
 * old markers.
 */
import type { SeedMarker } from "./seed-marker.js";

/** The 0.2.0 workbench's version, which names the seed set it wrote. */
export const LEGACY_SEEDS_VERSION = "2026.11.26.1";

/** Every id the 0.2.0 workbench seeded: the Example and the 18 built-in Benchmarks of 0.2.0. */
export const LEGACY_SEED_IDS: readonly string[] = [
  "example-benchmark",
  "penguinharness-benchmark-biomedical-repeated-measures",
  "penguinharness-benchmark-gdpevo-essential-court-clerk-operations-test",
  "penguinharness-benchmark-gdpevo-essential-court-clerk-operations-train",
  "penguinharness-benchmark-gdpevo-essential-coverage-review-test",
  "penguinharness-benchmark-gdpevo-essential-coverage-review-train",
  "penguinharness-benchmark-gdpevo-essential-engineering-portfolio-analytics-test",
  "penguinharness-benchmark-gdpevo-essential-engineering-portfolio-analytics-train",
  "penguinharness-benchmark-gdpevo-essential-financial-control-test",
  "penguinharness-benchmark-gdpevo-essential-financial-control-train",
  "penguinharness-benchmark-gdpevo-essential-portfolio-management-test",
  "penguinharness-benchmark-gdpevo-essential-portfolio-management-train",
  "penguinharness-benchmark-gdpevo-essential-service-ticket-resolution-test",
  "penguinharness-benchmark-gdpevo-essential-service-ticket-resolution-train",
  "penguinharness-benchmark-sec-a",
  "penguinharness-benchmark-sec-b",
  "penguinharness-benchmark-sec-c",
  "penguinharness-benchmark-sec-d",
  "penguinharness-benchmark-sec-e",
];

/** What a marker of an older form reads as: seeded at the 0.2.0 set. */
export function legacySeedMarker(): SeedMarker {
  return { seedsVersion: LEGACY_SEEDS_VERSION, ids: [...LEGACY_SEED_IDS] };
}
