/**
 * The rules an optimization decides by (PRFC-0061), on their own.
 *
 * - Split: about half of the cases are held back, the same ones for everybody; a case once
 *   practised on is never held back later, when the Benchmark has grown or shrunk.
 * - Acceptance: only a lead counts, ten answers at least, and not one that chance gives more often
 *   than in one of five tries; the chance is that of the sign patterns counted out.
 * - Past cases: many of them go into a Skill with a line that sends the Agent there; taking them
 *   out leaves the instructions as they were; a Skill the user wrote under that name stays.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  compare,
  isBetter,
  luckOf,
  type Scores,
} from "../../workbenches/benchmark/lib/optimize/accept.js";
import { readExamples, writeExamples } from "../../workbenches/benchmark/lib/optimize/examples.js";
import { splitCases } from "../../workbenches/benchmark/lib/optimize/split.js";
import { tempRoot } from "../helpers/workbench.js";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `case-${i + 1}`);

describe("the split", () => {
  it("holds about half back, whatever order the cases come in", () => {
    const split = splitCases("mail", ids(21));
    expect(split.practice).toHaveLength(11);
    expect(split.heldBack).toHaveLength(10);
    expect(splitCases("mail", ids(21).reverse())).toEqual(split);
    expect([...split.practice, ...split.heldBack].sort()).toEqual(ids(21).sort());
  });

  it("never holds back a case an earlier run practised on", () => {
    const first = splitCases("mail", ids(4));
    const all = { practice: ids(4), heldBack: [] };
    const grown = splitCases("mail", ids(30), [first, all]);
    for (const id of ids(4)) expect(grown.practice).toContain(id);
    expect(grown.heldBack).toHaveLength(15);
  });
});

describe("the acceptance", () => {
  const scores = (values: number[]): Scores =>
    Object.fromEntries(values.map((score, i) => [`c${i}`, [{ score, sessionId: "s" }]]));

  it("counts the chance of a lead over every sign pattern", () => {
    expect(luckOf([])).toBe(0.5);
    expect(luckOf([5, -5])).toBe(0.5);
    // All ten for it: one pattern of 1,024, half counted.
    expect(luckOf(Array<number>(10).fill(3))).toBeCloseTo(1 / 2048, 12);
    // Three of four for it: 1 pattern above, 4 equal, of 16.
    expect(luckOf([1, 1, 1, -1])).toBeCloseTo((1 + 4 / 2) / 16, 12);
  });

  it("takes a clear lead, and neither a fall, a tie, a shaky lead nor fewer than ten answers", () => {
    const zeros = Array<number>(10).fill(0);
    const taken = (n: number, before = zeros) =>
      isBetter(compare(scores(before), scores(before.map((v, i) => (i < n ? 100 : v)))));
    expect(taken(6)).toBe(true);
    expect(taken(1)).toBe(false);
    expect(taken(0)).toBe(false);
    expect(taken(9, zeros.slice(1))).toBe(false);
    expect(isBetter(compare(scores(Array<number>(10).fill(100)), scores(zeros)))).toBe(false);
  });
});

describe("the past cases in an Agent's State", () => {
  const roots: string[] = [];
  afterEach(async () => {
    for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true });
  });
  const state = async () => {
    const root = await tempRoot();
    roots.push(root);
    await fs.writeFile(path.join(root, "AGENTS.md"), "# Clerk\n");
    return root;
  };
  const many = new Map([
    ["mail/a", "x".repeat(30_000)],
    ["mail/b", "y".repeat(30_000)],
  ]);
  const agentsMd = (root: string) => fs.readFile(path.join(root, "AGENTS.md"), "utf8");

  it("go into a Skill when they are long, and leave no trace when they are taken out", async () => {
    const root = await state();
    await writeExamples(root, many);
    expect((await agentsMd(root)).length).toBeLessThan(1000);
    expect(await agentsMd(root)).toContain("`past-cases`");
    expect(await readExamples(root)).toEqual(many);

    await writeExamples(root, new Map([["mail/a", "short"]]));
    expect(await agentsMd(root)).toContain("short");
    await writeExamples(root, new Map());
    expect(await agentsMd(root)).toBe("# Clerk\n");
    await expect(fs.access(path.join(root, "skills", "past-cases"))).rejects.toThrow();
  });

  it("leave a Skill of the user's own under that name alone", async () => {
    const root = await state();
    const skill = path.join(root, "skills", "past-cases", "SKILL.md");
    await fs.mkdir(path.dirname(skill), { recursive: true });
    await fs.writeFile(skill, "mine\n");
    await writeExamples(root, many);
    expect(await fs.readFile(skill, "utf8")).toBe("mine\n");
    expect(await readExamples(root)).toEqual(many);
  });
});
