/**
 * The conversations an optimization opens and watches, faked at the host's Session members: every
 * conversation the workbench opens is a worker asked to run one case, and its answer comes from
 * the suite's `agent`, which sees the case and the State the tested Agent has at that moment. The
 * optimizer's own conversation is `OPTIMIZER`; a suite moves it between running and idle, and
 * presses its Stop.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { WorkbenchHost } from "@prismshadow/penguin-server/plugin";

export const OPTIMIZER = "session-optimizer";

export interface Asked {
  caseId: string;
  run: number;
  version: string;
  /** The tested Agent's `AGENTS.md` when the case was run. */
  agentsMd: string;
  /** The Workspace the worker was given for it. */
  workspace: string;
}

/** What a run of a case comes to: a score, or the worker's answer word for word. */
export type Outcome =
  | number
  | {
      score: number;
      items?: number[];
      /** A command the tested Agent ran on the way. */
      ran?: string;
      /** The worker names the first run's conversation instead of the one it started. */
      mixedUp?: boolean;
      /** The worker misspells the id of the conversation it started. */
      misspelt?: boolean;
    }
  | { text: string };

export class Agents {
  /** Every run asked for, in order. */
  readonly asked: Asked[] = [];
  /** What the workbench said to the optimizer's conversation. */
  readonly told: string[] = [];
  optimizerStatus = "running";
  private readonly answers = new Map<string, string>();
  private readonly listeners = new Set<(record: never) => void>();
  private count = 0;
  private first: string | undefined;

  constructor(
    private readonly projectDir: () => string,
    public agent: (asked: Asked) => Outcome | Promise<Outcome>,
  ) {}

  /** The user presses Stop in the optimizer's conversation. */
  stop(): void {
    this.optimizerStatus = "idle";
    for (const listener of this.listeners) listener({ payload: { type: "abort" } } as never);
  }

  readonly host: Partial<WorkbenchHost> = {
    createSession: async () => ({ sessionId: `session-${++this.count}` }),
    run: async (sessionId, input) => {
      const text = (input as { text: string }[]).map((part) => part.text).join("\n");
      if (sessionId === OPTIMIZER) this.told.push(text);
      else this.answers.set(sessionId, await this.work(sessionId, text));
      return { sessionId, queued: false };
    },
    sessionStatus: (sessionId) => {
      if (sessionId !== OPTIMIZER) throw new Error(`no such session: ${sessionId}`);
      if (this.optimizerStatus === "deleted") throw new Error(`no such session: ${sessionId}`);
      return this.optimizerStatus;
    },
    sessionResult: async (sessionId) =>
      sessionId === OPTIMIZER
        ? {
            status: this.optimizerStatus === "running" ? "running" : "completed",
            text: "",
            error: null,
          }
        : { status: "completed", text: this.answers.get(sessionId) ?? "", error: null },
    subscribe: (_sessionId, listener) => {
      this.listeners.add(listener as never);
      return () => void this.listeners.delete(listener as never);
    },
  };

  private readonly requests = new Map<string, Record<string, string>>();

  private async work(sessionId: string, text: string): Promise<string> {
    const fields =
      this.requests.get(sessionId) ??
      Object.fromEntries([...text.matchAll(/^(\w+): (.*)$/gm)].map((m) => [m[1]!, m[2]!] as const));
    this.requests.set(sessionId, fields);
    const agentsFile = path.join(
      this.projectDir(),
      "agents",
      fields.test_agent_id!,
      "agent_state",
      "AGENTS.md",
    );
    const asked: Asked = {
      caseId: fields.case_id!,
      run: Number(fields.run),
      version: fields.expected_version!,
      agentsMd: await fs.readFile(agentsFile, "utf8"),
      workspace: fields.workspace ?? "",
    };
    this.asked.push(asked);
    const traces = path.join(this.projectDir(), "agents", fields.test_agent_id!, "traces", "day");
    await fs.mkdir(traces, { recursive: true });
    const outcome = await this.agent(asked);
    const ran = typeof outcome === "object" && "ran" in outcome ? outcome.ran : undefined;
    await fs.writeFile(
      path.join(traces, `tested-${sessionId}_001.jsonl`),
      [
        { type: "session_meta", payload: { workspace: asked.workspace } },
        { type: "model_msg", payload: { type: "text", text: `on ${asked.caseId}` } },
        {
          type: "model_msg",
          payload: {
            type: "tool_call",
            arguments: JSON.stringify({ cmd: ran ?? "cat README.md" }),
          },
        },
      ]
        .map((record) => `${JSON.stringify(record)}\n`)
        .join(""),
    );
    this.first ??= sessionId;
    const mixedUp = typeof outcome === "object" && "mixedUp" in outcome && outcome.mixedUp;
    if (typeof outcome === "object" && "text" in outcome) return outcome.text;
    const misspelt = typeof outcome === "object" && "misspelt" in outcome && outcome.misspelt;
    const { score, items } =
      typeof outcome === "number" ? { score: outcome, items: undefined } : outcome;
    return [
      "protocol_version: 1",
      "status: ok",
      `case_id: ${fields.case_id}`,
      `agent_id: ${fields.test_agent_id}`,
      `expected_version: ${fields.expected_version}`,
      `provider: ${fields.provider}`,
      `model_id: ${fields.model_id}`,
      `session_id: ${misspelt ? "wrong-day" : "tested"}-${mixedUp ? this.first : sessionId}`,
      `score: ${score}`,
      ...(items !== undefined ? [`items: [${items.join(", ")}]`] : []),
    ].join("\n");
  }
}
