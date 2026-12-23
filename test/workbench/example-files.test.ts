/**
 * The Example Benchmark as the workbench seeds it: what its two tasks work on, and what its CSV
 * task accepts as done.
 *
 * Given the archive the workbench carries:
 * - Each task's workspace (its `statement/` folder) holds the file the task tells the Agent to read.
 * - A table cleaned as the CSV task asks has the rows its rubric expects, whichever order the steps
 *   are taken in, whatever way the CSV is written, and in any order of rows.
 * - A table still holding a repeated row, an upper-case email or a row without an email, or with
 *   its columns moved, does not.
 */
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { readSeedsArchive } from "../../workbenches/benchmark/lib/seeds-archive.js";

const ARCHIVE = fileURLToPath(
  new URL("../../workbenches/benchmark/seeds.json.gz.b64", import.meta.url),
);

type Row = string[];

const EMAIL = 2;
const lowercase = (rows: Row[]) =>
  rows.map((row) => row.map((cell, i) => (i === EMAIL ? cell.toLowerCase() : cell)));
const dropWithoutEmail = (rows: Row[]) => rows.filter((row) => row[EMAIL] !== "");
const dropRepeated = (rows: Row[]) => [
  ...new Map(rows.map((row) => [JSON.stringify(row), row])).values(),
];

/** The Example's tables have no quoted comma, so quotes only wrap whole cells. */
const parse = (csv: string): Row[] =>
  csv
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(",").map((cell) => cell.replace(/^"(.*)"$/, "$1")));
const write = (rows: Row[]) => `${rows.map((row) => row.join(",")).join("\n")}\n`;

describe("the Example Benchmark's files", () => {
  let files: ReadonlyMap<string, string>;
  let header: Row;
  let users: Row[];

  const read = (rel: string): string => {
    const text = files.get(rel);
    if (text === undefined) throw new Error(`the Example has no ${rel}`);
    return text;
  };
  /** Whether `csv` is what the rubric expects: the columns in order, and the same rows. */
  const accepted = (csv: string): boolean => {
    const rowSet = (text: string) => {
      const [columns, ...rows] = parse(text);
      return [columns, rows.map((row) => row.join(",")).sort()];
    };
    const expected = read("CASE-002-data-cleanup/rubric/users_clean.csv");
    return JSON.stringify(rowSet(csv)) === JSON.stringify(rowSet(expected));
  };

  beforeAll(async () => {
    const archive = await readSeedsArchive(ARCHIVE);
    files = archive!.seeds.get("example-benchmark")!;
    [header, ...users] = parse(read("CASE-002-data-cleanup/statement/users.csv")) as [
      Row,
      ...Row[],
    ];
  });

  it("puts the file each task reads beside its statement", () => {
    expect(read("CASE-001-file-summary/statement/README.md")).toContain("notes.txt");
    expect(read("CASE-001-file-summary/statement/notes.txt").trim()).not.toBe("");
    expect(read("CASE-002-data-cleanup/statement/README.md")).toContain("users.csv");
    expect(users.length).toBeGreaterThan(0);
  });

  it.each([
    ["lowercase, drop rows without an email, drop repeated rows", [0, 1, 2]],
    ["lowercase, drop repeated rows, drop rows without an email", [0, 2, 1]],
    ["drop rows without an email, lowercase, drop repeated rows", [1, 0, 2]],
    ["drop rows without an email, drop repeated rows, lowercase", [1, 2, 0]],
    ["drop repeated rows, lowercase, drop rows without an email", [2, 0, 1]],
    ["drop repeated rows, drop rows without an email, lowercase", [2, 1, 0]],
  ])("accepts the steps in this order: %s", (_name, order) => {
    const steps = [lowercase, dropWithoutEmail, dropRepeated];
    const cleaned = order.reduce((rows, i) => steps[i]!(rows), users);
    expect(accepted(write([header, ...cleaned]))).toBe(true);
  });

  it("accepts the same rows sorted, quoted and with Windows line endings", () => {
    const cleaned = dropRepeated(dropWithoutEmail(lowercase(users))).reverse();
    const csv = [header, ...cleaned].map((row) => row.map((cell) => `"${cell}"`).join(","));
    expect(accepted(csv.join("\r\n"))).toBe(true);
  });

  it("does not accept a table with a step left out, or with its columns moved", () => {
    const done = dropRepeated(dropWithoutEmail(lowercase(users)));
    expect(accepted(write([header, ...dropWithoutEmail(lowercase(users))]))).toBe(false);
    expect(accepted(write([header, ...dropRepeated(dropWithoutEmail(users))]))).toBe(false);
    expect(accepted(write([header, ...dropRepeated(lowercase(users))]))).toBe(false);
    expect(accepted(write([header, ...done].map((row) => [...row].reverse())))).toBe(false);
  });
});
