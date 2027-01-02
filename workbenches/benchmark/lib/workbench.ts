/**
 * The workbench as the host loads it: the Benchmarks in its agent-level data folder, the tasks in
 * its state document, and the seeds written in from the seeds archive before the first request is
 * answered. index.ts hands this its host and the archive its folder carries; a suite hands it a
 * fake host and an archive of its own.
 */
import type {
  WorkbenchHost,
  WorkbenchMain,
  WorkbenchRequest,
  WorkbenchResponse,
} from "@prismshadow/penguin-server/plugin";
import { Optimizations } from "./optimize/optimizations.js";
import { benchmarkRoutes } from "./routes.js";
import { SeedUpdates } from "./seed-updates.js";
import { seedDataFolder } from "./seeds.js";
import { BenchmarkStore } from "./store.js";
import { TaskLog } from "./task-log.js";

export interface WorkbenchOptions {
  /** The seeds archive (seeds-archive.ts) the data folder is seeded from. */
  seedsArchive: string;
  /** Registers what runs when the workbench is unloaded (the host's `effect`). */
  effect?: (dispose: () => void) => void;
  /** How often conversations under way are asked for their answer. */
  pollMs?: number;
}

/** The handler of a workbench over `host`, seeding its data folder from the archive (seeds.ts). */
export function createWorkbench(host: WorkbenchHost, options: WorkbenchOptions): WorkbenchMain {
  const { dataDir } = host.dataPaths();
  const log = (line: string) => host.log(line);
  // A seed that fails is said in the log and tried again on the next load; requests are answered
  // either way, after the attempt, so the first list a page reads already holds what landed.
  const seeded = seedDataFolder(dataDir, options.seedsArchive).then(
    (result) => {
      if (result.ran) {
        log(
          `Seeded ${result.placed.length} Benchmark(s) at ${result.version}; ${result.kept.length} already here.`,
        );
      }
    },
    (error: unknown) =>
      log(
        `Could not seed the Benchmarks: ${error instanceof Error ? error.message : String(error)}`,
      ),
  );
  const optimizations = new Optimizations(host, options.pollMs);
  options.effect?.(() => optimizations.dispose());
  const recovered = optimizations.recover();
  const route = benchmarkRoutes({
    optimizations,
    store: new BenchmarkStore(dataDir),
    seedUpdates: new SeedUpdates(options.seedsArchive),
    tasks: new TaskLog(host),
    dataDir,
    log,
  });
  return {
    async handle(request: WorkbenchRequest): Promise<WorkbenchResponse> {
      await seeded;
      await recovered;
      return route(request);
    },
  };
}
