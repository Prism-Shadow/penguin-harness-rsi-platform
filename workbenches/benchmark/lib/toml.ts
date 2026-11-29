/**
 * TOML for the handler: smol-toml, bundled as `vendor/smol-toml.js` (scripts/build-vendor.mjs)
 * and loaded from the workbench folder when this module loads, so the host compiles none of it.
 *
 * The bundle's types are written here, by hand, as much as the handler uses. They live in a `.ts`
 * file rather than a `.d.ts` beside the bundle: the desktop app's packing leaves every `*.d.ts` out
 * of its built-in plugins, and the handler would then fail to compile there.
 */
import { sourceFileUrl } from "./source-folder.js";

/** Why a document is not TOML, and where. */
export interface TomlError extends Error {
  readonly line: number;
  readonly column: number;
  readonly codeblock: string;
}

/** What the bundle exports, as far as the handler calls it. */
interface SmolToml {
  /** Reads a TOML document; throws a {@link TomlError} for text that is not one. */
  parse(toml: string): Record<string, unknown>;
  /** Writes `table` as a TOML document. */
  stringify(table: Record<string, unknown>): string;
  TomlError: { new (...args: never[]): TomlError; readonly prototype: TomlError };
}

const toml = (await import(sourceFileUrl("lib", "vendor", "smol-toml.js"))) as SmolToml;

export const { parse, stringify, TomlError } = toml;
