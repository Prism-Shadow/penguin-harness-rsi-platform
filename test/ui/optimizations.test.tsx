/**
 * What the default loop's optimizations came to, on a Benchmark's page.
 *
 * - Given a version that was better on the held-back cases, the row gives those two scores and how
 *   often a lead like it comes by luck.
 * - Given none, it says so, and the practice scores appear nowhere.
 * - Given too few cases to check, it says so beside the practice scores, called that.
 * - Given no optimization, there is no section.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OptimizationRecord } from "../../src/api";
import { zh } from "../../src/ui/strings";
import {
  FakeServer,
  HANDLER,
  benchmark,
  mountApp,
  serveProject,
  shows,
  unmountAll,
  waitFor,
} from "./helpers";

afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

const run = (fields: Partial<OptimizationRecord>): OptimizationRecord => ({
  id: "opt-1",
  startedAt: "2027-01-02T08:00:00.000Z",
  endedAt: "2027-01-02T09:00:00.000Z",
  sessionId: "session-1",
  agentId: "ticket-agent",
  provider: "custom",
  modelId: "m-a",
  runs: 3,
  practice: ["a"],
  heldBack: ["b"],
  startVersion: 3,
  version: 3,
  steps: [
    {
      kind: "change",
      version: 4,
      change: "A memo.",
      practice: { before: 41, after: 97, units: 10, luck: 0.01 },
      kept: false,
    },
  ],
  outcome: "none",
  ended: "complete",
  ...fields,
});

async function openDetail(optimizations: OptimizationRecord[]) {
  const bench = benchmark({ title: "Ticket resolution" });
  const server = serveProject(new FakeServer(), { benchmarks: [bench] }).on(
    "GET",
    `${HANDLER}/runs`,
    { optimizations },
  );
  server.install();
  await mountApp({ at: `/${bench.id}` });
  await waitFor(() => server.seen("GET", `${HANDLER}/runs`).length > 0);
}

describe("the optimizations of a Benchmark", () => {
  it("give the held-back scores of a version that was taken, and how sure that is", async () => {
    await openDetail([
      run({
        outcome: "better",
        version: 4,
        result: { before: 52, after: 71.25, units: 20, luck: 0.04 },
      }),
    ]);
    await waitFor(() => shows(zh.optimizations.better("52.0", "71.3")));
    expect(shows(zh.optimizations.betterDetail(4, 20, 3))).toBe(true);
  });

  it("say when no better version was found, without the practice scores", async () => {
    await openDetail([run({ result: { before: 52, after: 50, units: 20, luck: 0.7 } })]);
    await waitFor(() => shows(zh.optimizations.none));
    expect(document.body.textContent).not.toContain("97");
  });

  it("say when there were too few cases to check", async () => {
    await openDetail([
      run({
        outcome: "unchecked",
        version: 4,
        heldBack: [],
        result: { before: 40, after: 90, units: 3, luck: 0.1 },
      }),
    ]);
    await waitFor(() => shows(zh.optimizations.unchecked("40.0", "90.0")));
  });

  it("have no section before the first one", async () => {
    await openDetail([]);
    expect(shows(zh.optimizations.title)).toBe(false);
  });
});
