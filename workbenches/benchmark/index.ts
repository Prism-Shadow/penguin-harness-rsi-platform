/**
 * The Self-Evolution Workbench's handler (PRFC-0036): the Benchmarks of the Agent this workbench is
 * installed on, kept in its agent-level data folder, served to the page in `ui/` under the
 * workbench's API mount (lib/routes.ts). The host compiles this folder's TypeScript alone, under
 * its own options, so what the handler needs travels in it: the format (lib/format, a copy of the
 * package's `./format`), a zip container over `node:zlib` (lib/zip.ts), the TOML and YAML parsers
 * as bundles loaded at run time (lib/vendor, lib/toml.ts, lib/yaml.ts) and the seeds as one
 * archive (`seeds.json.gz.b64`, lib/seeds-archive.ts) that the first load unpacks into the data
 * folder.
 */
import path from "node:path";
import type { WorkbenchPackage } from "@prismshadow/penguin-server/plugin";
import { sourceFolder } from "./lib/source-folder.js";
import { SEEDS_ARCHIVE } from "./lib/seeds-archive.js";
import { createWorkbench } from "./lib/workbench.js";

export default {
  modules: {
    Workbench: {
      create({ use, effect }) {
        return {
          api: {
            main: createWorkbench(use.host, {
              seedsArchive: path.join(sourceFolder(), SEEDS_ARCHIVE),
              effect,
            }),
          },
        };
      },
    },
  },
} satisfies WorkbenchPackage;
