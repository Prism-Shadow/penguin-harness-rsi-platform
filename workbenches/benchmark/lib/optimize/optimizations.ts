/**
 * The default loop's optimizations (PRFC-0061). The optimizer, an Agent in a conversation, writes
 * the changes; everything that decides is here: which cases are held back, every measurement,
 * whether a version is taken, the way back, the record and the report.
 *
 * A run goes: the present version on the practice cases; the practice cases themselves with their
 * right answers as the first candidate; then the optimizer's own changes, one a round, each kept
 * while it leads on the practice cases. The held-back cases are asked at most twice: for the first
 * candidate, and at the end for the best of the changes.
 *
 * Between two requests the Agent holds the version the optimizer works from. However a run ends —
 * finished, its conversation over, the server stopped — the Agent holds the last version taken.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { WorkbenchHost } from "@prismshadow/penguin-server/plugin";
import type { ModelRef, OptimizationRecord, OptimizationResult, OptimizationStep } from "../api.js";
import { WorkbenchError, badRequest, notFound } from "../errors.js";
import { MIN_UNITS, compare, isBetter, meanOf, type Scores } from "./accept.js";
import {
  highestSnapshot,
  keepSnapshot,
  packState,
  restoreState,
  saveState,
  stateDiffers,
  stateFacts,
  writeVersion,
} from "./agent-state.js";
import { atomicWriteFile } from "../format/atomic-write.js";
import { copyConversations } from "./conversations.js";
import { DiskLow } from "./disk.js";
import { breaksMarkers, readExamples, writeExamples, type Examples } from "./examples.js";
import { measure, type MeasureTarget } from "./measure.js";
import { Progress } from "./progress.js";
import { readRecords, writeRecord } from "./records.js";
import { reportOf } from "./report.js";
import { splitCases } from "./split.js";

/** A start as its route checked it. */
export interface OptimizationRequest {
  /** The optimizer's conversation: the run ends with it. */
  sessionId: string;
  agentId: string;
  benchmarkId: string;
  model: ModelRef;
  judge: ModelRef;
  runs: number;
  rounds: number;
  /** The practice score at which the rounds may stop. */
  target: number;
  language: "en" | "zh";
  note: string;
}

/** What the engine needs to know of the Benchmark it runs on. */
export interface BenchmarkFacts {
  caseIds: string[];
  /** Run through Harbor: each run takes a container, so fewer at once. */
  harbor: boolean;
  /** Versions of the Agent its scoreboard already names. */
  versions: number[];
}

/** One version of the Agent in a run, with what it scored. */
interface Candidate {
  /** Where its State is saved. */
  copy: string;
  version: number | string;
  practice?: Scores;
  heldBack?: Scores;
}

interface Run {
  request: OptimizationRequest;
  record: OptimizationRecord;
  benchmarkDir: string;
  agentDir: string;
  stateDir: string;
  /** The run's folder the optimizer never hears of. */
  sealed: string;
  /** The optimizer's folder: the practice cases, its conversations on them, the examples it writes. */
  open: string;
  harbor: boolean;
  fixed: string;
  nextVersion: number;
  start: Candidate;
  /** The last version taken: what the Agent goes back to. */
  present: Candidate;
  /** The best on the practice cases: what the next change is made on. */
  best: Candidate;
  examplesTried: boolean;
  rounds: number;
  /** The work under way, or the last that was. */
  progress: Progress;
  busy: boolean;
  stop: AbortController;
  timer: ReturnType<typeof setInterval>;
  unfollow: () => void;
  /** Looks in a row that found the conversation over and nothing under way. */
  idle: number;
  /** Whether the conversation was told to go on and has asked nothing since. */
  reminded: boolean;
  closed: boolean;
}

/** What is kept of an open run for the next load of the workbench. */
interface Kept {
  record: OptimizationRecord;
  /** The saved State of the last version taken. */
  present: string;
  benchmarkDir: string;
  stateDir: string;
}

/** Looks before an idle conversation counts as over: a request that just ended may still wake it. */
const IDLE_LOOKS = 15;
const PARALLEL = 8;
const PARALLEL_HARBOR = 4;
const RUN_FILE = "run.json";

const points = (value: number) => value.toFixed(1);

export class Optimizations {
  private readonly runs = new Map<string, Run>();
  private writing: Promise<unknown> = Promise.resolve();
  private disposed = false;
  private readonly folders: { dataDir: string; cacheDir: string; stateDir: string };
  private readonly projectDir: string;

  constructor(
    private readonly host: WorkbenchHost,
    private readonly pollMs = 2000,
  ) {
    this.folders = host.dataPaths();
    // <project>/agents/<agent>/app/data/benchmark
    this.projectDir = path.resolve(this.folders.dataDir, "..", "..", "..", "..", "..");
  }

  /** Stops watching and writing; the next load of the workbench closes what was open (`recover`). */
  dispose(): void {
    this.disposed = true;
    for (const run of this.runs.values()) {
      clearInterval(run.timer);
      run.unfollow();
      run.stop.abort();
    }
  }

  /** Closes the runs a stopped server or a reload left open, each Agent at its last version taken. */
  async recover(): Promise<void> {
    const dir = path.join(this.folders.stateDir, "runs");
    for (const id of await fs.readdir(dir).catch(() => [] as string[])) {
      const sealed = path.join(dir, id);
      try {
        // Renamed first: an instance still winding down finds its run taken over and writes no more.
        const taken = path.join(sealed, "closing.json");
        await fs.rename(path.join(sealed, RUN_FILE), taken).catch(() => undefined);
        const text = await fs.readFile(taken, "utf8").catch(() => null);
        // No file: the run ended before it touched the Agent.
        if (text !== null) {
          const left = JSON.parse(text) as Kept;
          await restoreState(left.present, left.stateDir);
          await this.save(left.benchmarkDir, settled(left.record, "cut_short"));
        }
        await fs.rm(sealed, { recursive: true, force: true });
        await fs.rm(path.join(this.folders.cacheDir, "runs", id), { recursive: true, force: true });
      } catch (error) {
        // The folder stays, with the State to go back to: the next load tries again.
        this.host.log(`An optimization could not be closed (${id}): ${String(error)}`);
      }
    }
  }

  async list(benchmarkId: string): Promise<OptimizationRecord[]> {
    return (await readRecords(path.join(this.folders.dataDir, benchmarkId))).reverse();
  }

  // --- The optimizer's requests -----------------------------------------------------------------

  async start(request: OptimizationRequest, facts: BenchmarkFacts): Promise<Progress> {
    const agentDir = path.join(this.projectDir, "agents", request.agentId);
    const stateDir = path.join(agentDir, "agent_state");
    if (!this.exists(request.sessionId)) {
      throw badRequest("session_id is not a conversation of this Project.");
    }
    const config = await stateFacts(stateDir).catch(() => {
      throw notFound(`Agent does not exist: ${request.agentId}`);
    });
    const benchmarkDir = path.join(this.folders.dataDir, request.benchmarkId);
    const earlier = await readRecords(benchmarkDir);
    const snapshots = await highestSnapshot(agentDir);
    // Nothing is awaited from here until the run is listed, so two starts cannot both pass.
    for (const other of this.runs.values()) {
      if (other.request.agentId === request.agentId) {
        throw new WorkbenchError(
          409,
          "optimization_running",
          `The Agent is already being optimized: run ${other.record.id}.`,
        );
      }
    }
    const split = splitCases(request.benchmarkId, facts.caseIds, earlier);
    const id = `opt-${new Date().toISOString().slice(0, 10)}-${randomBytes(4).toString("hex")}`;
    const sealed = path.join(this.folders.stateDir, "runs", id);
    const start: Candidate = { copy: path.join(sealed, "start"), version: config.version };
    const numbers = [config.version, ...facts.versions].concat(
      earlier
        .filter((r) => r.agentId === request.agentId)
        .flatMap((r) => r.steps.map((step) => step.version)),
    );
    const run: Run = {
      request,
      record: {
        id,
        startedAt: new Date().toISOString(),
        sessionId: request.sessionId,
        agentId: request.agentId,
        provider: request.model.provider,
        modelId: request.model.modelId,
        runs: request.runs,
        ...split,
        startVersion: config.version,
        version: config.version,
        steps: [],
        outcome: "running",
      },
      benchmarkDir,
      agentDir,
      stateDir,
      sealed,
      open: path.join(this.folders.cacheDir, "runs", id),
      harbor: facts.harbor,
      fixed: config.fixed,
      nextVersion:
        1 + Math.max(snapshots, ...numbers.filter((v): v is number => typeof v === "number")),
      start,
      present: start,
      best: start,
      examplesTried: false,
      rounds: 0,
      progress: new Progress(),
      busy: false,
      stop: new AbortController(),
      timer: setInterval(() => void this.watch(run), this.pollMs),
      unfollow: () => {},
      idle: 0,
      reminded: false,
      closed: false,
    };
    run.timer.unref();
    this.runs.set(id, run);
    return this.work(run, async (say) => {
      await saveState(stateDir, start.copy);
      await this.keep(run);
      await packState(agentDir, path.join(sealed, "start.tar.gz"));
      if (!(await this.canCheck(run))) {
        // Too few cases to hold any back: all are practised on, and the report says what that means.
        run.record.practice = [...split.practice, ...split.heldBack];
        run.record.heldBack = [];
      }
      const { practice, heldBack } = run.record;
      for (const caseId of practice) {
        for (const part of ["statement", "rubric"]) {
          await fs.cp(
            path.join(benchmarkDir, caseId, part),
            path.join(run.open, "practice", caseId, part),
            { recursive: true },
          );
        }
      }
      await fs.mkdir(path.join(run.open, "examples"), { recursive: true });
      await this.keep(run);
      say(`Run ${id}`);
      say(
        heldBack.length > 0
          ? `${practice.length} practice cases; ${heldBack.length} are held back, and you are not told which.`
          : `${practice.length} practice cases. Too few to hold any back: nothing can be checked on cases not practised on.`,
      );
      say(
        `Practice cases, with their rubrics and right answers: ${path.join(run.open, "practice")}`,
      );
      say(`The Agent to improve: ${stateDir} (version ${start.version})`);
      start.practice = await this.practise(run, start, say);
      await this.tellPractice(run, start, say);
      say(
        `Next: write the past cases to ${path.join(run.open, "examples")} and POST /runs/${id}/examples, or go on to /round.`,
      );
    });
  }

  /** The first candidate: the practice cases with their right answers, as the optimizer wrote them. */
  async examples(id: string): Promise<Progress> {
    const run = this.runOf(id);
    if (run.examplesTried || run.rounds > 0) {
      throw badRequest("The past cases are tried once, before the first round.");
    }
    const dir = path.join(run.open, "examples");
    const written: Examples = new Map();
    for (const name of (await fs.readdir(dir)).sort()) {
      const caseId = name.replace(/\.md$/, "");
      if (!name.endsWith(".md") || !run.record.practice.includes(caseId)) {
        throw badRequest(`${name} is not named after a practice case (<case_id>.md).`);
      }
      const text = await fs.readFile(path.join(dir, name), "utf8");
      if (breaksMarkers(text)) throw badRequest(`${name} holds a marker of the past-cases part.`);
      if (text.trim() !== "") written.set(`${run.request.benchmarkId}/${caseId}`, text);
    }
    if (written.size === 0) throw badRequest(`There is no past case in ${dir}.`);
    this.runOf(id);
    run.examplesTried = true;
    return this.work(run, async (say) => {
      await restoreState(run.best.copy, run.stateDir);
      const all = new Map([...(await readExamples(run.stateDir)), ...written]);
      await writeExamples(run.stateDir, all);
      const { candidate, step } = await this.tryVersion(
        run,
        "examples",
        "Past cases with their right answers.",
        say,
      );
      if (step.kept) await this.check(run, candidate, step, say);
      this.goOn(run, say);
    });
  }

  /** One change of the optimizer's own, as it now stands in the Agent's State. */
  async round(id: string, change: string): Promise<Progress> {
    const run = this.runOf(id);
    if (run.rounds >= run.request.rounds) {
      throw badRequest(`All ${run.request.rounds} rounds are used: POST /runs/${id}/finish.`);
    }
    if (/held[- ]back|留出(的)?(案例|题)/i.test(change)) {
      throw badRequest("You have not seen the held-back cases: say only what you changed and why.");
    }
    if ((await stateFacts(run.stateDir)).fixed !== run.fixed) {
      throw badRequest("system_prompt and model.thinking_level are not to be changed: undo that.");
    }
    if (!(await stateDiffers(run.best.copy, run.stateDir))) {
      throw badRequest(`Nothing has changed in ${run.stateDir} (AGENTS.md, skills/, limits).`);
    }
    // Asked again after the reads above: of two requests at once, one goes on.
    this.runOf(id);
    run.rounds++;
    return this.work(run, async (say) => {
      // The past cases are this module's: whatever a change did to them, they stand as they were.
      await writeExamples(run.stateDir, await readExamples(run.best.copy));
      await this.tryVersion(run, "change", change, say);
      this.goOn(run, say);
    });
  }

  async finish(id: string): Promise<Progress> {
    const run = this.runOf(id);
    return this.work(run, (say) => this.conclude(run, "complete", say));
  }

  /** What the run's last request said, and goes on saying while it is at work. */
  follow(id: string): Progress {
    const run = this.runs.get(id);
    if (run === undefined) throw notFound(`No optimization is open under ${id}.`);
    run.reminded = false;
    return run.progress;
  }

  // --- One request's work -----------------------------------------------------------------------

  private runOf(id: string): Run {
    const run = this.runs.get(id);
    if (run === undefined) throw notFound(`No optimization is open under ${id}.`);
    if (run.busy) {
      throw new WorkbenchError(409, "optimization_busy", `Still measuring: GET /runs/${id}.`);
    }
    return run;
  }

  /** Runs `job` and answers with what it says; whatever stops it closes the run. */
  private work(run: Run, job: (say: (line: string) => void) => Promise<void>): Progress {
    const progress = new Progress();
    run.progress = progress;
    run.busy = true;
    run.reminded = false;
    // A subscription ends by itself once its conversation has sat idle, so each request renews it.
    run.unfollow();
    if (this.exists(run.request.sessionId)) {
      run.unfollow = this.host.subscribe(run.request.sessionId, (record) => {
        // The user's Stop, the only thing that aborts a conversation: nothing more is spent.
        if (record.payload.type === "abort" && (record.origin?.length ?? 0) === 0) run.stop.abort();
      });
    }
    const say = (line: string) => progress.say(line);
    void job(say)
      .catch(async (error: unknown) => {
        if (this.disposed) return;
        if (!run.stop.signal.aborted) {
          say(`The run stops here: ${error instanceof Error ? error.message : String(error)}`);
          if (error instanceof DiskLow) run.record.stoppedBy = "disk";
        }
        await this.close(run, "cut_short", say);
      })
      .catch((error: unknown) => this.host.log(`optimization ${run.record.id}: ${String(error)}`))
      .finally(() => {
        run.busy = false;
        progress.end();
      });
    return progress;
  }

  /** Saves the State as the next version, measures it on the practice cases and keeps the better. */
  private async tryVersion(
    run: Run,
    kind: OptimizationStep["kind"],
    change: string,
    say: (line: string) => void,
  ): Promise<{ candidate: Candidate; step: OptimizationStep }> {
    const version = run.nextVersion++;
    await this.own(run);
    await writeVersion(run.stateDir, version);
    const candidate: Candidate = { copy: path.join(run.sealed, `v${version}`), version };
    await this.own(run);
    await saveState(run.stateDir, candidate.copy);
    candidate.practice = await this.practise(run, candidate, say);
    const practice = compare(run.best.practice!, candidate.practice);
    const kept = practice.after > practice.before;
    const step: OptimizationStep = { kind, version, change, practice, kept };
    run.record.steps.push(step);
    await this.tellPractice(run, candidate, say);
    say(
      kept
        ? `On the practice cases it leads: ${points(practice.before)} before, ${points(practice.after)} with it.`
        : `On the practice cases it does not lead: ${points(practice.before)} before, ${points(practice.after)} with it. The change is undone.`,
    );
    if (kept) run.best = candidate;
    await this.put(run, run.best);
    await this.keep(run);
    return { candidate, step };
  }

  /**
   * Asks the held-back cases whether `candidate`, ahead on the practice cases, is taken. Without
   * any, the practice cases have decided, and the record says it is unchecked.
   */
  private async check(
    run: Run,
    candidate: Candidate,
    step: OptimizationStep,
    say: (line: string) => void,
  ): Promise<void> {
    const { present, start, record } = run;
    let taken = true;
    if (record.heldBack.length > 0) {
      for (const version of [present, candidate]) {
        if (version.heldBack !== undefined) continue;
        await this.put(run, version);
        version.heldBack = await this.ask(
          run,
          version,
          record.heldBack,
          say,
          "the held-back cases",
        );
      }
      const result = compare(present.heldBack!, candidate.heldBack!);
      taken = isBetter(result);
      step.heldBack = result;
      step.kept = taken;
      say(
        `On the held-back cases: ${points(result.before)} before, ${points(result.after)} with it; a lead like this comes by luck in about ${Math.round(result.luck * 100)} of 100 tries. ${taken ? "Taken" : "Not taken"}.`,
      );
      if (taken) record.result = compare(start.heldBack!, candidate.heldBack!);
      else if (present === start) record.result = closer(record.result, result);
    } else {
      record.result = compare(start.practice!, candidate.practice!);
    }
    if (taken) {
      await keepSnapshot(path.join(run.sealed, "start.tar.gz"), run.agentDir, record.startVersion);
      run.present = candidate;
      record.version = candidate.version;
    }
    run.best = run.present;
    await this.put(run, run.present);
    await this.keep(run);
  }

  /** Where the optimizer stands after a version was tried. */
  private goOn(run: Run, say: (line: string) => void): void {
    const left = run.request.rounds - run.rounds;
    const score = meanOf(run.best.practice!);
    say(`The Agent is at version ${run.best.version}; the next change goes on top of it.`);
    say(
      left === 0
        ? `No round is left: POST /runs/${run.record.id}/finish.`
        : score >= run.request.target
          ? `The practice score reaches the target of ${run.request.target}: POST /runs/${run.record.id}/finish.`
          : `Rounds left: ${left}. When you have no better idea, POST /runs/${run.record.id}/finish.`,
    );
  }

  private async conclude(
    run: Run,
    ended: "complete" | "cut_short",
    say: (line: string) => void,
  ): Promise<void> {
    if (run.best !== run.present) {
      const step = run.record.steps.find((s) => s.version === run.best.version)!;
      await this.check(run, run.best, step, say);
    }
    await this.close(run, ended, say);
  }

  /** Ends the run: the Agent at the last version taken, the record written, the folders gone. */
  private async close(
    run: Run,
    ended: "complete" | "cut_short",
    say: (line: string) => void,
  ): Promise<void> {
    if (run.closed) return;
    run.closed = true;
    clearInterval(run.timer);
    run.unfollow();
    this.runs.delete(run.record.id);
    await this.put(run, run.present);
    await this.save(run.benchmarkDir, settled(run.record, ended));
    for (const dir of [run.sealed, run.open]) await fs.rm(dir, { recursive: true, force: true });
    say("");
    say("Pass this on as it is, in the user's language. It is whole: add nothing to it.");
    say("The report for the user:");
    say(reportOf(run.record, run.request.language));
  }

  // --- Measuring ---------------------------------------------------------------------------------

  /**
   * Whether the held-back half can decide anything. Ten cases can; fewer only when each asks many
   * separate questions, which one run of one case shows.
   */
  private async canCheck(run: Run): Promise<boolean> {
    const { practice, heldBack } = run.record;
    if (heldBack.length >= MIN_UNITS) return true;
    if (heldBack.length === 0) return false;
    const first = practice[0]!;
    const probe = await this.ask(run, run.start, [first], () => {}, "", 1);
    return heldBack.length * (probe[first]![0]!.items?.length ?? 1) >= MIN_UNITS;
  }

  /**
   * The practice score. An Agent that carries the answers of these cases would only recite them, so
   * it is then asked in two halves, each with the other half's answers alone.
   */
  private async practise(
    run: Run,
    version: Candidate,
    say: (line: string) => void,
  ): Promise<Scores> {
    const { practice } = run.record;
    const all = await readExamples(version.copy);
    const key = (caseId: string) => `${run.request.benchmarkId}/${caseId}`;
    if (!practice.some((caseId) => all.has(key(caseId)))) {
      return this.ask(run, version, practice, say, "the practice cases");
    }
    const scores: Scores = {};
    for (const half of [0, 1]) {
      const asked = practice.filter((_, i) => i % 2 === half);
      if (asked.length === 0) continue;
      const others = new Map([...all].filter(([k]) => !asked.some((caseId) => key(caseId) === k)));
      await this.own(run);
      await writeExamples(run.stateDir, others);
      const which = `half ${half + 1} of the practice cases, without their own answers`;
      Object.assign(scores, await this.ask(run, version, asked, say, which));
    }
    await this.put(run, version);
    return scores;
  }

  private ask(
    run: Run,
    version: Candidate,
    cases: readonly string[],
    say: (line: string) => void,
    which: string,
    runs = run.request.runs,
  ): Promise<Scores> {
    const target: MeasureTarget = {
      agentId: run.request.agentId,
      agentDir: run.agentDir,
      version: version.version,
      benchmarkId: run.request.benchmarkId,
      benchmarkDir: run.benchmarkDir,
      model: run.request.model,
      judge: run.request.judge,
      harbor: run.harbor,
      note: run.request.note,
    };
    say(`Measuring version ${version.version} on ${which}: ${cases.length * runs} runs.`);
    let told = 0;
    return measure(this.host, target, {
      cases,
      runs,
      parallel: run.harbor ? PARALLEL_HARBOR : PARALLEL,
      signal: run.stop.signal,
      pollMs: this.pollMs,
      onDone: (done, all) => {
        const quarter = Math.floor((4 * done) / all);
        if (quarter > told && done < all) say(`  ${done} of ${all}`);
        told = quarter;
      },
      onLookup: (what) => {
        run.record.lookups ??= { repeated: 0, wrong: 0 };
        run.record.lookups[what]++;
      },
    });
  }

  /** What the optimizer learns of a version: its practice runs, one by one, and how they went. */
  private async tellPractice(
    run: Run,
    version: Candidate,
    say: (line: string) => void,
  ): Promise<void> {
    const folder = path.join(run.open, "conversations", `v${version.version}`);
    await copyConversations(run.agentDir, version.practice!, folder);
    say(
      `Practice score of version ${version.version}: ${points(meanOf(version.practice!))} of 100.`,
    );
    for (const caseId of run.record.practice) {
      const runs = version.practice![caseId]!.map((r, i) => {
        if (r.lookedUp === true) return `run ${i + 1}: 0, it opened the Benchmark's answers`;
        const wrong = (r.items ?? []).flatMap((mark, at) => (mark === 0 ? [at + 1] : []));
        const which = wrong.length > 0 ? `, wrong: ${wrong.join(" ")}` : "";
        return `run ${i + 1}: ${points(r.score)}${which}`;
      });
      say(`  ${caseId} | ${runs.join(" | ")}`);
    }
    say(`The Agent's conversations in these runs: ${folder}`);
  }

  // --- State, records, the conversation ---------------------------------------------------------

  /** Refuses to go on when a later load of the workbench has taken the run over. */
  private async own(run: Run): Promise<void> {
    if (this.disposed) throw new Error("the workbench was reloaded");
    await fs.access(path.join(run.sealed, RUN_FILE));
  }

  private async put(run: Run, version: Candidate): Promise<void> {
    await this.own(run);
    await restoreState(version.copy, run.stateDir);
  }

  /** What `recover` needs, and the record as it stands. */
  private async keep(run: Run): Promise<void> {
    if (this.disposed) throw new Error("the workbench was reloaded");
    const { record, benchmarkDir, stateDir, present, sealed } = run;
    // Whole or not at all: this file is the way back after a crash.
    await atomicWriteFile(
      path.join(sealed, RUN_FILE),
      JSON.stringify({ record, present: present.copy, benchmarkDir, stateDir } satisfies Kept),
    );
    await this.save(benchmarkDir, record);
  }

  /** One at a time: two runs on one Benchmark write the same file. */
  private save(benchmarkDir: string, record: OptimizationRecord): Promise<void> {
    const write = this.writing.then(() => writeRecord(benchmarkDir, record));
    this.writing = write.catch(() => undefined);
    return write;
  }

  /**
   * A conversation that is over while its run is open was cut short, or its Agent stopped to ask.
   * It is told once to go on; when that changes nothing, the run is brought to its end here and the
   * conversation gets the report to pass on.
   */
  private async watch(run: Run): Promise<void> {
    if (run.busy || run.closed || this.disposed) {
      run.idle = 0;
      return;
    }
    const { sessionId } = run.request;
    try {
      if (run.stop.signal.aborted || !this.exists(sessionId)) {
        this.work(run, (say) => this.close(run, "cut_short", say));
        return;
      }
      if (this.host.sessionStatus(sessionId) !== "idle") run.idle = 0;
      if (++run.idle < IDLE_LOOKS) return;
      if ((await this.host.sessionResult(sessionId)).status === "running") return;
      if (run.busy || run.closed || this.disposed || run.stop.signal.aborted) return;
      run.idle = 0;
      if (!run.reminded) {
        run.reminded = true;
        await this.tell(
          run,
          `The optimization ${run.record.id} is still open. Nobody is there to answer a question: read where it stands with GET /runs/${run.record.id} and go on, or POST /runs/${run.record.id}/finish.`,
        );
        return;
      }
      this.work(run, async (say) => {
        await this.conclude(run, "cut_short", say);
        await this.tell(
          run,
          `The optimization is over. Give the user this report in their language, and nothing beyond it:\n\n${reportOf(run.record, run.request.language)}`,
        );
      });
    } catch (error) {
      this.host.log(`optimization ${run.record.id}: ${String(error)}`);
    }
  }

  private exists(sessionId: string): boolean {
    try {
      this.host.sessionStatus(sessionId);
      return true;
    } catch {
      return false;
    }
  }

  private async tell(run: Run, text: string): Promise<void> {
    await this.host.run(run.request.sessionId, [{ text }]);
  }
}

/** The result of the better of two versions that were not taken. */
const closer = (a: OptimizationResult | undefined, b: OptimizationResult): OptimizationResult =>
  a !== undefined && a.after - a.before >= b.after - b.before ? a : b;

/** The record of a run that has ended: what it came to follows from the version the Agent is at. */
function settled(record: OptimizationRecord, ended: "complete" | "cut_short"): OptimizationRecord {
  record.ended = ended;
  record.endedAt = new Date().toISOString();
  record.outcome =
    record.version === record.startVersion
      ? "none"
      : record.heldBack.length > 0
        ? "better"
        : "unchecked";
  return record;
}
