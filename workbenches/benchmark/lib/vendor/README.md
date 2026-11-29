# Vendored libraries

The workbench folder is all the handler has at runtime: the host copies it into each Agent's `agent_state/workbenches/benchmark/`, compiles its TypeScript and nothing else (no `allowJs`), and `npm pack` drops nested `node_modules`. So the two parsers the format needs travel here, one bundled ES module each, at the versions this repository's lockfile pins for `./format`:

| File | Package | Licence |
| --- | --- | --- |
| `smol-toml.js` | [smol-toml](https://github.com/squirrelchat/smol-toml) | BSD-3-Clause |
| `yaml.js` | [yaml](https://github.com/eemeli/yaml) | ISC |

`scripts/build-vendor.mjs` writes each bundle with esbuild from the installed npm package: only the functions the format calls, with the package's version and licence text as the first comment.

The handler never imports a bundle statically. `lib/toml.ts` and `lib/yaml.ts` load it with `import()` from the workbench's source folder (`lib/source-folder.ts`) and type what it exports by hand, just the functions the format calls, so the host neither type-checks nor emits the libraries on a load, and a later TypeScript in the host cannot refuse a load over a library's internals. The types are in those `.ts` files, not in a `.d.ts` here: the desktop app packs its built-in plugins without any `*.d.ts`, and a workbench whose types went missing would not compile there.

To move a version: pin the new version of the npm package in `package.json`, run `node scripts/build-vendor.mjs`, and check the types in `lib/toml.ts` and `lib/yaml.ts` still describe what the format calls. `pnpm typecheck` runs `build-vendor --check`, which fails when a bundle is not what the pinned package builds.
