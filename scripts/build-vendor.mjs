/**
 * build-vendor: writes the two parsers the workbench's handler loads at run time,
 * `workbenches/benchmark/lib/vendor/{smol-toml,yaml}.js`, from the npm packages this repository's
 * lockfile pins for `./format`.
 *
 *   node scripts/build-vendor.mjs           # write both bundles
 *   node scripts/build-vendor.mjs --check   # fail when either bundle on disk is not what it would write
 *
 * The host compiles a workbench's TypeScript and nothing else (no `allowJs`), and `npm pack` drops
 * a nested `node_modules`, so a library the handler needs travels in the workbench folder. Each one
 * travels as a single ES module bundled with esbuild — only the functions the format calls, the
 * package's licence as the first comment. The handler loads it with `import()` from its source
 * folder and types it by hand (lib/toml.ts, lib/yaml.ts: a `.ts`, since the desktop app packs a
 * built-in plugin without its `*.d.ts`), so the host neither type-checks nor emits the library on
 * every load. The bundles are committed, so a checkout's
 * handler runs and its suites pass before any build; esbuild writes the same bytes for the same
 * input on every platform, which `--check` relies on.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { build } from "esbuild";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = path.join(ROOT, "workbenches", "benchmark", "lib", "vendor");

/** Each bundle: the package, and the names the format imports from it. */
const BUNDLES = [
  { file: "smol-toml.js", pkg: "smol-toml", names: ["parse", "stringify", "TomlError"] },
  { file: "yaml.js", pkg: "yaml", names: ["parse", "stringify"] },
];

/** The folder of the installed package `pkg`: the nearest one above its entry naming it. */
async function packageDir(pkg) {
  let dir = path.dirname(fileURLToPath(import.meta.resolve(pkg)));
  for (;;) {
    const manifest = await fs.readFile(path.join(dir, "package.json"), "utf8").catch(() => null);
    if (manifest !== null && JSON.parse(manifest).name === pkg) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error(`No package.json names ${pkg}`);
    dir = parent;
  }
}

/** The package's version and licence text, read from its own folder. */
async function packageFacts(pkg) {
  const dir = await packageDir(pkg);
  const { version, license } = JSON.parse(
    await fs.readFile(path.join(dir, "package.json"), "utf8"),
  );
  const name = (await fs.readdir(dir)).find((entry) => /^licen[cs]e(\.(md|txt))?$/i.test(entry));
  if (name === undefined) throw new Error(`${pkg} ships no licence file`);
  const text = await fs.readFile(path.join(dir, name), "utf8");
  return { version, license, text: text.trim() };
}

/** The bundle `file` holds: the licence comment, then the module. */
async function bundleOf({ file, pkg, names }) {
  const facts = await packageFacts(pkg);
  const banner = [
    `/*! ${pkg} ${facts.version} (${facts.license}), bundled by scripts/build-vendor.mjs for the`,
    ` * workbench's handler, which loads it at run time (lib/vendor/README.md). Its licence:`,
    " *",
    ...facts.text.split("\n").map((line) => (line === "" ? " *" : ` * ${line}`)),
    " */",
  ].join("\n");
  const result = await build({
    stdin: {
      contents: `export { ${names.join(", ")} } from ${JSON.stringify(pkg)};\n`,
      resolveDir: ROOT,
      sourcefile: `${file}-entry.js`,
    },
    bundle: true,
    format: "esm",
    // The packages' ES module builds (yaml's `default` export condition, not its CommonJS `node`
    // one, whose `require("process")` an ES module bundle cannot carry), which need nothing of Node.
    platform: "neutral",
    target: "node24",
    legalComments: "none",
    banner: { js: banner },
    write: false,
    logLevel: "silent",
  });
  return { file, version: facts.version, text: result.outputFiles[0].text };
}

async function main() {
  const { values } = parseArgs({ options: { check: { type: "boolean" } } });
  const bundles = await Promise.all(BUNDLES.map(bundleOf));
  if (values.check) {
    const stale = [];
    for (const { file, text } of bundles) {
      const onDisk = await fs.readFile(path.join(VENDOR, file), "utf8").catch(() => null);
      if (onDisk !== text) stale.push(file);
    }
    if (stale.length > 0) {
      console.error(
        `workbenches/benchmark/lib/vendor/ differs from the pinned packages (${stale.join(", ")}): run node scripts/build-vendor.mjs`,
      );
      process.exitCode = 1;
      return;
    }
    console.log(
      `workbenches/benchmark/lib/vendor/ holds the pinned packages' bundles (${bundles
        .map(({ file, version }) => `${file} ${version}`)
        .join(", ")})`,
    );
    return;
  }
  await fs.mkdir(VENDOR, { recursive: true });
  for (const { file, text } of bundles) await fs.writeFile(path.join(VENDOR, file), text, "utf8");
  console.log(
    `workbenches/benchmark/lib/vendor/: ${bundles.map(({ file, version }) => `${file} ${version}`).join(", ")}`,
  );
}

await main();
