/**
 * YAML for the handler: yaml, bundled as `vendor/yaml.js` (scripts/build-vendor.mjs) and loaded
 * from the workbench folder when this module loads, so the host compiles none of it.
 *
 * The bundle's types are written here, by hand, as much as the handler uses. They live in a `.ts`
 * file rather than a `.d.ts` beside the bundle: the desktop app's packing leaves every `*.d.ts` out
 * of its built-in plugins, and the handler would then fail to compile there.
 */
import { sourceFileUrl } from "./source-folder.js";

/** What the bundle exports, as far as the handler calls it. */
interface Yaml {
  /** Reads a YAML document as plain values; throws for text that is not YAML. */
  parse(src: string): unknown;
  /** Writes `value` as a YAML document. */
  stringify(value: unknown): string;
}

const yaml = (await import(sourceFileUrl("lib", "vendor", "yaml.js"))) as Yaml;

export const { parse, stringify } = yaml;
