/**
 * Whether a tested Agent looked the answers up (PRFC-0061). Every Agent of a server works on the
 * same disk, so a stuck one can find the Benchmark and read its Rubrics, and a score made that way
 * says nothing. Its Trace shows it, by the path of a Rubric or by its text. This sees a lookup, it
 * does not prevent one, and it reads the run's own conversation, not those of its subagents.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { traceOf } from "./conversations.js";

/** A text shorter than this may be an answer the Agent found by itself. */
const MIN_TEXT = 40;

async function textsUnder(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
  const files = entries.filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));
  return Promise.all(files.map((file) => fs.readFile(file, "utf8").catch(() => "")));
}

const linesOf = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

const quoted = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export class AnswerKey {
  private constructor(
    private readonly agentDir: string,
    /** A Rubric's path, with the Benchmark before it where the path names one. */
    private readonly rubricPath: RegExp,
    private readonly benchmarkId: string,
    private readonly folder: RegExp,
    /** The Rubrics' files, each as its lines. */
    private readonly rubrics: readonly string[][],
  ) {}

  /** What to look for in the conversations of the Agent in `agentDir`, as its State is now. */
  static async of(agentDir: string, benchmarkDir: string): Promise<AnswerKey> {
    const entries = await fs.readdir(benchmarkDir, { withFileTypes: true }).catch(() => []);
    const cases = entries.filter((e) => e.isDirectory() && !e.name.startsWith("."));
    const state = path.join(agentDir, "agent_state");
    const own = [
      await fs.readFile(path.join(state, "AGENTS.md"), "utf8").catch(() => ""),
      ...(await textsUnder(path.join(state, "skills"))),
    ].join("\n");
    const rubrics = (
      await Promise.all(cases.map((c) => textsUnder(path.join(benchmarkDir, c.name, "rubric"))))
    )
      .flat()
      .map(linesOf)
      // What the Agent carries as a past case is its to read.
      .filter((rubric) => rubric.join("").length >= MIN_TEXT)
      .filter((rubric) => !rubric.every((line) => own.includes(line)));
    const id = path.basename(benchmarkDir);
    const names = cases.map((c) => quoted(c.name)).join("|");
    return new AnswerKey(
      agentDir,
      new RegExp(`(?:benchmark/([^/\\s]+)/)?\\b(?:${names})/rubric\\b`, "g"),
      id,
      new RegExp(`/${quoted(id)}(?![\\w-])`),
      rubrics,
    );
  }

  /** Whether the conversation `sessionId` shows a Rubric of the Benchmark. One not here is an error. */
  async opened(sessionId: string): Promise<boolean> {
    const trace = await traceOf(this.agentDir, sessionId);
    if (trace === "") throw new Error("A test's conversation is missing, so it cannot be checked.");
    for (const line of trace.split("\n")) {
      let payload: { type?: unknown; arguments?: unknown; output?: unknown } | undefined;
      try {
        payload = (JSON.parse(line) as { payload?: typeof payload }).payload;
      } catch {
        continue;
      }
      if (payload?.type === "tool_call") {
        const call = this.outsideWorkspace(payload.arguments);
        if (this.showsPath(call) || (/\brubric\b/.test(call) && this.folder.test(call)))
          return true;
      } else if (payload?.type === "tool_call_output") {
        const output = this.outsideWorkspace(payload.output);
        if (this.showsPath(output)) return true;
        if (this.rubrics.some((rubric) => rubric.every((l) => output.includes(l)))) return true;
      }
    }
    return false;
  }

  /** `value` as text, without the paths of the Agent's own Workspaces. */
  private outsideWorkspace(value: unknown): string {
    const text = typeof value === "string" ? value : JSON.stringify(value ?? "", null, 1);
    const own = quoted(path.basename(this.agentDir));
    return text.replace(new RegExp(`[^\\s"'\`]*/${own}/workspaces/[^\\s"'\`:;]*`, "g"), " ");
  }

  private showsPath(text: string): boolean {
    for (const [, benchmark] of text.matchAll(this.rubricPath)) {
      if (benchmark === undefined || benchmark === this.benchmarkId) return true;
    }
    return false;
  }
}
