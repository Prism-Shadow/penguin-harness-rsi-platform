/** Room on the disk: a run stops while there is still enough to put the Agent back (PRFC-0061). */
import fs from "node:fs/promises";

const MIN_FREE = 1024 ** 3;

export class DiskLow extends Error {
  constructor() {
    super("less than 1 GB is free on the disk");
  }
}

/** Throws where the disk that holds `dir` is nearly full; one that cannot be asked counts as fine. */
export async function needRoom(dir: string): Promise<void> {
  const disk = await fs.statfs(dir).catch(() => null);
  if (disk !== null && disk.bavail * disk.bsize < MIN_FREE) throw new DiskLow();
}
