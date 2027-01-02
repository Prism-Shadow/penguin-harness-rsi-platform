/**
 * Past cases with their right answers, as the Agent itself carries them (PRFC-0061): one marked
 * part of `AGENTS.md`, or, when they are many, the Agent's own `past-cases` Skill with a line in
 * `AGENTS.md` that sends it there. Each case stands behind a marker naming it, so a run can leave
 * some out while it measures them.
 */
import fs from "node:fs/promises";
import path from "node:path";

/** Past cases by `<benchmark id>/<case id>`, in the order they are written. */
export type Examples = Map<string, string>;

/** Longer than this, they are read when needed instead of standing in every prompt. */
export const MAX_INLINE = 40_000;

const START = "<!-- past-cases: kept by the Self-Evolution Workbench -->";
const END = "<!-- past-cases: end -->";
const PART = /\n*<!-- past-cases: kept by[^\n]*-->[\s\S]*?<!-- past-cases: end -->\n*/;
const CASE = /<!-- past-case: (\S+) -->\n/;
const INTRO =
  "# Past cases with their right answers\n\nDecide a new case the way the cases closest to it were decided here.\n";
const POINTER =
  "# Past cases with their right answers\n\nBefore every task, read the `past-cases` Skill and decide the way the cases closest to it were decided there.\n";
const SKILL = `---
name: past-cases
description: Past cases with their right answers. Read it before every task.
version: 2027.01.02.1
---

`;

const agentsFile = (stateDir: string) => path.join(stateDir, "AGENTS.md");
const skillDir = (stateDir: string) => path.join(stateDir, "skills", "past-cases");

const readText = (file: string) =>
  fs.readFile(file, "utf8").catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  });

/** What an example may not hold: it would be read as the end of the part. */
export const breaksMarkers = (text: string): boolean => /<!-- past-cases?:/.test(text);

function partOf(text: string): string | null {
  return PART.exec(text)?.[0] ?? null;
}

/** The past cases the State holds. */
export async function readExamples(stateDir: string): Promise<Examples> {
  const examples: Examples = new Map();
  for (const file of [agentsFile(stateDir), path.join(skillDir(stateDir), "SKILL.md")]) {
    const part = partOf(await readText(file));
    if (part === null) continue;
    const pieces = part.replace(END, "").split(CASE);
    for (let i = 1; i < pieces.length; i += 2) examples.set(pieces[i]!, pieces[i + 1]!.trim());
  }
  return examples;
}

/** Makes `examples` the past cases the State holds; none leaves no trace of the part. */
export async function writeExamples(stateDir: string, examples: Examples): Promise<void> {
  const file = agentsFile(stateDir);
  const before = await readText(file);
  const own = before.replace(PART, "\n\n").trim();
  const cases = [...examples].map(([key, text]) => `<!-- past-case: ${key} -->\n${text.trim()}\n`);
  const body = `${START}\n${INTRO}\n${cases.join("\n")}${END}\n`;
  // The Skill is this part's alone: one the user wrote under the name has no marker and stays.
  const skill = path.join(skillDir(stateDir), "SKILL.md");
  if (partOf(await readText(skill)) !== null) await fs.rm(skillDir(stateDir), { recursive: true });
  if (examples.size === 0) {
    if (partOf(before) !== null) await fs.writeFile(file, own === "" ? "" : `${own}\n`);
    return;
  }
  // Where the user has a Skill of that name, the cases stay in `AGENTS.md` however long.
  const inline = body.length <= MAX_INLINE || (await readText(skill)) !== "";
  const part = inline ? body : `${START}\n${POINTER}${END}\n`;
  await fs.writeFile(file, own === "" ? part : `${own}\n\n${part}`);
  if (!inline) {
    await fs.mkdir(skillDir(stateDir), { recursive: true });
    await fs.writeFile(skill, SKILL + body);
  }
}
