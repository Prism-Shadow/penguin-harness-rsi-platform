/**
 * Runs an Agent on cases and reads its scores, for an optimization (PRFC-0061): each run of a case
 * is one conversation of this workbench's Agent with the `agent-evaluation` Skill, the worker every
 * evaluation goes through. The workbench opens them itself, so the optimizer never sees what comes
 * back for a held-back case. Such conversations are a program's: the sidebar does not list them.
 */
import path from "node:path";
import type { WorkbenchHost } from "@prismshadow/penguin-server/plugin";
import type { ModelRef } from "../api.js";
import { makeWorkspace } from "../test-workspace.js";
import { WorkbenchError } from "../errors.js";
import { parse } from "../yaml.js";
import type { CaseRun, Scores } from "./accept.js";
import { AnswerKey } from "./answer-key.js";
import { needRoom } from "./disk.js";
import { conversationIn } from "./workspace.js";

/** What every run of one measurement has in common. */
export interface MeasureTarget {
  agentId: string;
  agentDir: string;
  version: number | string;
  benchmarkId: string;
  benchmarkDir: string;
  model: ModelRef;
  /** The model the worker scores on. */
  judge: ModelRef;
  /** Its cases run in Harbor's containers, not in a Workspace here. */
  harbor: boolean;
  /** What the optimizer asks every worker to know (a shared Harbor adapter's commit, say). */
  note: string;
}

export interface MeasureOptions {
  cases: readonly string[];
  runs: number;
  parallel: number;
  signal: AbortSignal;
  pollMs: number;
  onDone: (done: number, all: number) => void;
  /** A run in which the Agent opened the answers: made again, or counted as wrong. */
  onLookup: (what: "repeated" | "wrong") => void;
}

/** A measurement that cannot be completed; the message names no case. */
export class MeasureFailed extends Error {}

/** How often one run of a case is started before the measurement is given up. */
const ATTEMPTS = 3;

function request(
  target: MeasureTarget,
  caseId: string,
  run: number,
  workspace: string | null,
): string {
  return [
    "Use the `agent-evaluation` Skill. Run the specified Test Agent on the specified Case exactly once, then score that single execution.",
    "protocol_version: 1",
    `case_id: ${caseId}`,
    `run: ${run}`,
    `expected_version: ${target.version}`,
    `test_agent_id: ${target.agentId}`,
    `benchmark_id: ${target.benchmarkId}`,
    `benchmark_dir: ${target.benchmarkDir}`,
    `provider: ${target.model.provider}`,
    `model_id: ${target.model.modelId}`,
    ...(workspace === null ? [] : [`workspace: ${workspace}`]),
    ...(target.note === "" ? [] : ["", target.note]),
  ].join("\n");
}

type Reply =
  | { kind: "scored"; run: CaseRun }
  | { kind: "unreadable"; ask: string; run?: CaseRun }
  | { kind: "failed"; code: string };

const RESEND =
  "Your answer could not be read. Send only the protocol YAML of the result you already have: no other text, no new run.";
const RECOUNT =
  "`items` and `score` do not agree. Go through your marks again and send the protocol YAML once more with both right, or without `items` when the Rubric is no list of separate questions. No new run.";

/** Reads a worker's answer to the request for `caseId`. */
export function readReply(text: string, target: MeasureTarget, caseId: string): Reply {
  const at = text.search(/^protocol_version:/m);
  let fields: Record<string, unknown>;
  try {
    const document = parse(text.slice(Math.max(at, 0)).replace(/^\s*```.*$/gm, ""));
    if (at < 0 || document === null || typeof document !== "object") throw new Error("no protocol");
    fields = document as Record<string, unknown>;
  } catch {
    return { kind: "unreadable", ask: RESEND };
  }
  if (fields.status === "failed") return { kind: "failed", code: String(fields.failure_code) };
  const { score, items, session_id: sessionId } = fields;
  const agrees =
    fields.case_id === caseId &&
    fields.agent_id === target.agentId &&
    String(fields.expected_version) === String(target.version) &&
    fields.provider === target.model.provider &&
    fields.model_id === target.model.modelId;
  if (
    fields.status !== "ok" ||
    !agrees ||
    typeof score !== "number" ||
    !(score >= 0 && score <= 100) ||
    typeof sessionId !== "string"
  ) {
    return { kind: "unreadable", ask: RESEND };
  }
  if (items === undefined || items === null) return { kind: "scored", run: { score, sessionId } };
  const marks = Array.isArray(items) ? items : [];
  const right = marks.filter((mark) => mark === 1).length;
  const valid = marks.length > 1 && marks.every((mark) => mark === 0 || mark === 1);
  // A point of slack for a score the worker rounded.
  if (!valid || Math.abs((100 * right) / marks.length - score) > 1) {
    return { kind: "unreadable", ask: RECOUNT, run: { score, sessionId } };
  }
  return { kind: "scored", run: { score, sessionId, items: marks as number[] } };
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });

/** A conversation's answer once its turn is over. */
async function answerOf(
  host: WorkbenchHost,
  target: MeasureTarget,
  sessionId: string,
  o: MeasureOptions,
) {
  for (;;) {
    o.signal.throwIfAborted();
    await needRoom(target.agentDir);
    const result = await host.sessionResult(sessionId);
    if (result.status !== "running") return result;
    await wait(o.pollMs, o.signal);
  }
}

/** One run as its worker scored it. */
async function scoreOne(
  host: WorkbenchHost,
  target: MeasureTarget,
  caseId: string,
  run: number,
  o: MeasureOptions,
): Promise<CaseRun> {
  let why = "";
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    o.signal.throwIfAborted();
    await needRoom(target.agentDir);
    const workspace = target.harbor
      ? null
      : await makeWorkspace(
          target.agentDir,
          path.join(target.benchmarkDir, caseId, "statement"),
        ).catch((error: unknown) => {
          const why = error instanceof WorkbenchError ? ` ${error.message}` : "";
          throw new MeasureFailed(`The Workspace for a case could not be made.${why}`);
        });
    const { sessionId } = await host.createSession({
      model: target.judge,
      approvalMode: "allow-all",
    });
    await host.run(sessionId, [{ text: request(target, caseId, run, workspace) }]);
    let answer = await answerOf(host, target, sessionId, o);
    if (answer.status === "failed") {
      why = answer.error ?? "no answer";
      continue;
    }
    let reply = readReply(answer.text, target, caseId);
    if (reply.kind === "unreadable") {
      const first = reply;
      await host.run(sessionId, [{ text: reply.ask }]);
      answer = await answerOf(host, target, sessionId, o);
      reply = readReply(answer.text, target, caseId);
      // The score was fine and only the single marks were not: the case then counts as a whole.
      if (reply.kind !== "scored" && first.run !== undefined) {
        reply = { kind: "scored", run: first.run };
      }
    }
    if (reply.kind === "scored") {
      const { run } = reply;
      if (workspace === null) return run;
      const sessionId = await conversationIn(target.agentDir, workspace, run.sessionId);
      if (sessionId !== null) return { ...run, sessionId };
      why = "the worker scored no conversation of this run";
      continue;
    }
    why = reply.kind === "failed" ? reply.code : "the worker's answer could not be read";
    if (why === "version_changed" || why === "benchmark_invalid") break;
  }
  throw new MeasureFailed(`A case could not be measured: ${why}`);
}

/**
 * One run that stands: where the Agent looked the answers up, the run is made again. One that does
 * it every time is wrong, whatever it scored. A Harbor case runs in a container that holds no answers.
 */
async function measureOne(
  host: WorkbenchHost,
  target: MeasureTarget,
  caseId: string,
  run: number,
  o: MeasureOptions,
  answers: AnswerKey,
): Promise<CaseRun> {
  for (let attempt = 1; ; attempt++) {
    const scored = await scoreOne(host, target, caseId, run, o);
    if (target.harbor || !(await answers.opened(scored.sessionId))) return scored;
    o.onLookup(attempt < ATTEMPTS ? "repeated" : "wrong");
    if (attempt < ATTEMPTS) continue;
    const { sessionId, items } = scored;
    return {
      score: 0,
      sessionId,
      lookedUp: true,
      ...(items !== undefined ? { items: items.map(() => 0) } : {}),
    };
  }
}

/** The scores of `target` on `o.cases`, every case run `o.runs` times. */
export async function measure(
  host: WorkbenchHost,
  target: MeasureTarget,
  o: MeasureOptions,
): Promise<Scores> {
  const scores: Scores = Object.fromEntries(
    o.cases.map((id) => [id, new Array<CaseRun>(o.runs)] as const),
  );
  const cells = o.cases.flatMap((id) => Array.from({ length: o.runs }, (_, i) => ({ id, i })));
  const all = cells.length;
  const answers = await AnswerKey.of(target.agentDir, target.benchmarkDir);
  const failed = new AbortController();
  const options = { ...o, signal: AbortSignal.any([o.signal, failed.signal]) };
  let done = 0;
  const lane = async () => {
    for (let cell = cells.shift(); cell !== undefined; cell = cells.shift()) {
      scores[cell.id]![cell.i] = await measureOne(
        host,
        target,
        cell.id,
        cell.i + 1,
        options,
        answers,
      );
      o.onDone(++done, all);
    }
  };
  let error: unknown;
  await Promise.all(
    Array.from({ length: Math.min(o.parallel, all) }, () =>
      lane().catch((reason: unknown) => {
        error ??= reason;
        failed.abort();
      }),
    ),
  );
  o.signal.throwIfAborted();
  if (error !== undefined) throw error;
  return scores;
}
