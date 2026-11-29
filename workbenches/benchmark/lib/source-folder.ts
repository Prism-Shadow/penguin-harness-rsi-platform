/**
 * The workbench's own folder, from wherever the handler runs. The host emits the handler into
 * `<folder>/.build/<revision>/` and runs it there (its compile.ts), so a file the folder carries
 * beside the TypeScript — the seeds archive, the bundled parsers — is not next to the code that
 * reads it; a suite runs the sources from the folder itself. This module sits at `lib/` in both.
 */
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The workbench folder: where `index.ts`, `lib/` and `seeds.json.gz.b64` are. */
export function sourceFolder(): string {
  const emitted = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const build = path.dirname(emitted);
  return path.basename(build) === ".build" ? path.dirname(build) : emitted;
}

/** The file URL of `segments` under the workbench folder, as `import()` takes it. */
export function sourceFileUrl(...segments: string[]): string {
  return pathToFileURL(path.join(sourceFolder(), ...segments)).href;
}
