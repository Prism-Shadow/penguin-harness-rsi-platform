/**
 * The example Benchmark every new workbench starts with, as data: its manifest, two sample cases
 * (statement and rubric) and a scoreboard of three sample evaluations of default_agent, so the
 * workbench's charts have data out of the box. Its description says plainly that it is a built-in
 * example to delete or replace. build-seeds.mjs writes it into workbenches/benchmark/seeds/ beside
 * the built-in Benchmarks. Moved from the harness's core (state/example-benchmark.ts).
 *
 * Scoring numbers follow the scoreboard contract: every case is scored out of 100; case metrics
 * are model-written run averages and evaluation metrics model-written case averages. Cost ignores
 * unknown values; run cost keeps its recorded precision, score averages keep two decimals, cost
 * averages six, and durations are rounded to integer milliseconds.
 */

/** Directory name of the example Benchmark (the directory name is also its identifier). */
export const EXAMPLE_BENCHMARK_ID = "example-benchmark";

/**
 * The example's benchmark_config.toml (no model reference here — the model is recorded on each
 * evaluation instead). Its version names the revision of everything this file writes: move it on
 * whenever any of that changes.
 */
export const EXAMPLE_BENCHMARK_MANIFEST = {
  id: EXAMPLE_BENCHMARK_ID,
  title: "Example Benchmark",
  description:
    "A built-in example: two small tasks, and sample evaluations so the charts have data out of " +
    "the box. The files its tasks use are invented. Replace it with your own.",
  descriptionZh:
    "内置的示例 Benchmark：两道小题，外加几条示例评估，让图表开箱就有数据。题目用到的文件均为虚构。换成你自己的吧。",
  version: "2026.12.23.1",
  status: "published",
  runs: 2,
  origin: { kind: "builtin" },
};

/**
 * The notes CASE-001 summarizes: the harness's own example of the same task has them
 * (examples/self-improving-agent/self-improve.ts, Apache-2.0). The project they describe is invented.
 */
const NOTES = `Project Aurora — Internal Notes

Aurora is a real-time analytics platform launched in Q1 2026. At peak it ingests roughly
2 million events per second through a Kafka-based pipeline. The core query engine was rewritten
in Rust after the original Go version could not keep p99 latency under control; the rewrite cut
p99 from 800ms to 120ms.

The production deployment is single-region with no failover; a multi-region rollout is scheduled
for Q3 2026. Storage is the largest cost line at about $48,000/month, driven by a 90-day
hot-retention policy; cutting retention to 30 days would reduce storage cost by roughly 55%.
`;

/**
 * The table CASE-002 cleans, every person invented: mixed-case emails, two rows without one and
 * two rows given twice. No two rows differ in the email's case alone, so every order of the three
 * steps the statement asks for ends in the same rows (USERS_CLEAN).
 */
const USERS = `id,name,email,signup_date
1,Mara Ellison,MARA.ELLISON@example.com,2026-01-08
2,Tomas Reyes,tomas.reyes@example.com,2026-01-11
3,Ingrid Solheim,Ingrid.Solheim@Example.com,2026-01-19
4,Kofi Boateng,,2026-01-23
2,Tomas Reyes,tomas.reyes@example.com,2026-01-11
5,Lena Fischer,lena.fischer@example.com,2026-02-02
6,Noor Haddad,NOOR.HADDAD@EXAMPLE.COM,2026-02-06
7,Pedro Amaral,pedro.amaral@example.com,2026-02-14
6,Noor Haddad,NOOR.HADDAD@EXAMPLE.COM,2026-02-06
8,Yuki Tanabe,,2026-02-20
9,Clara Whitmore,Clara.Whitmore@example.com,2026-03-01
10,Ivan Petrov,ivan.petrov@example.com,2026-03-05
`;

const USERS_CLEAN = `id,name,email,signup_date
1,Mara Ellison,mara.ellison@example.com,2026-01-08
2,Tomas Reyes,tomas.reyes@example.com,2026-01-11
3,Ingrid Solheim,ingrid.solheim@example.com,2026-01-19
5,Lena Fischer,lena.fischer@example.com,2026-02-02
6,Noor Haddad,noor.haddad@example.com,2026-02-06
7,Pedro Amaral,pedro.amaral@example.com,2026-02-14
9,Clara Whitmore,clara.whitmore@example.com,2026-03-01
10,Ivan Petrov,ivan.petrov@example.com,2026-03-05
`;

/**
 * Two sample cases: statement and scoring rubric (in English, 3-5 lines each), and the files that
 * go beside them. What is under `statement/` lands in the tested Agent's workspace; what is under
 * `rubric/` it never sees.
 */
export const EXAMPLE_CASES = [
  {
    id: "CASE-001-file-summary",
    statement: `# Task: Summarize a project file

Read the provided \`notes.txt\` in your workspace and write \`summary.md\` containing:
1. A one-paragraph overview of at most 3 sentences.
2. A bullet list of the three most important facts.
Keep the whole summary under 150 words.
`,
    rubric: `# Scoring rubric (max 100 points)

- 40 pts: \`summary.md\` exists and stays under 150 words.
- 40 pts: The three bullet facts are accurate and taken from \`notes.txt\`.
- 20 pts: The overview paragraph is coherent and at most 3 sentences.
Award partial credit per item; the case score is the sum.
`,
    files: { "statement/notes.txt": NOTES },
  },
  {
    id: "CASE-002-data-cleanup",
    statement: `# Task: Clean up a CSV dataset

The workspace contains \`users.csv\` with duplicate rows and inconsistent casing in the email column.
Produce \`users_clean.csv\` where:
1. Emails are lowercased and rows with an empty email are removed.
2. Exact duplicate rows are dropped, keeping the first occurrence.
Do not change the column order.
`,
    rubric: `# Scoring rubric (max 100 points)

- 40 pts: \`users_clean.csv\` exists and keeps the original column order.
- 40 pts: Emails are lowercased, empty-email rows removed, duplicates dropped (first kept).
- 20 pts: No unrelated rows or columns were modified.
Award partial credit per item; the case score is the sum.

\`users_clean.csv\` beside this rubric holds the expected rows. Compare the two files as parsed CSV:
quoting, line endings and a final newline do not matter, and neither does the order of the rows,
which the task does not ask to keep.
`,
    files: { "statement/users.csv": USERS, "rubric/users_clean.csv": USERS_CLEAN },
  },
];

/**
 * Raw runs for the three sample evaluations (case-level and evaluation-level metrics are
 * computed from these, keeping the numbers self-consistent). Each carries the Agent it tested
 * and the model actually used for that round; the examples all evaluate default_agent on
 * deepseek-v4-pro at medium thinking, so they share one chart series.
 */
const EXAMPLE_EVALUATIONS = [
  {
    time: "2026-07-14T09:30:00Z",
    agent_id: "default_agent",
    version: 1,
    provider: "deepseek",
    model_id: "deepseek-v4-pro",
    thinking_level: "medium",
    summary_title: "Baseline before any optimization",
    summary:
      "Example data (not a real evaluation): baseline scores of the built-in sample " +
      "benchmark before any optimization. Hypothesis for the next round: the agent skips " +
      "a final self-check, losing points on completeness.",
    cases: [
      {
        case: "CASE-001-file-summary",
        runs: [
          {
            score: 50,
            cost: 0.012,
            duration_ms: 42000,
            session_id: "session-2026-07-14-09-05-11-1a2b3c01",
          },
          {
            score: 70,
            cost: 0.014,
            duration_ms: 48000,
            session_id: "session-2026-07-14-09-13-27-1a2b3c02",
          },
        ],
      },
      {
        case: "CASE-002-data-cleanup",
        runs: [
          {
            score: 60,
            cost: null,
            duration_ms: 66000,
            session_id: "session-2026-07-14-09-21-45-1a2b3c03",
          },
          {
            score: 60,
            cost: null,
            duration_ms: 74000,
            session_id: "session-2026-07-14-09-28-52-1a2b3c04",
          },
        ],
      },
    ],
  },
  {
    time: "2026-07-15T09:30:00Z",
    agent_id: "default_agent",
    version: 2,
    provider: "deepseek",
    model_id: "deepseek-v4-pro",
    thinking_level: "medium",
    summary_title: "Added an explicit planning step",
    summary:
      "Example data (not a real evaluation): after adding an explicit planning step to the " +
      "system prompt (hypothesis: written plans reduce missed requirements), both cases " +
      "improved. Next: tighten output formatting.",
    cases: [
      {
        case: "CASE-001-file-summary",
        runs: [
          {
            score: 70,
            cost: 0.011,
            duration_ms: 39000,
            session_id: "session-2026-07-15-09-04-33-2b3c4d01",
          },
          {
            score: 80,
            cost: 0.013,
            duration_ms: 45000,
            session_id: "session-2026-07-15-09-12-08-2b3c4d02",
          },
        ],
      },
      {
        case: "CASE-002-data-cleanup",
        runs: [
          {
            score: 70,
            cost: 0.016,
            duration_ms: 60000,
            session_id: "session-2026-07-15-09-19-40-2b3c4d03",
          },
          {
            score: 80,
            cost: 0.02,
            duration_ms: 68000,
            session_id: "session-2026-07-15-09-26-59-2b3c4d04",
          },
        ],
      },
    ],
  },
  {
    time: "2026-07-16T09:30:00Z",
    agent_id: "default_agent",
    version: 3,
    provider: "deepseek",
    model_id: "deepseek-v4-pro",
    thinking_level: "medium",
    summary_title: "Verify deliverables before finishing",
    summary:
      "Example data (not a real evaluation): after instructing the agent to verify its " +
      "deliverables against the statement before finishing (hypothesis: a final check " +
      "catches formatting slips), scores improved again. Replace this benchmark with your " +
      "own to track real progress.",
    cases: [
      {
        case: "CASE-001-file-summary",
        runs: [
          {
            score: 80,
            cost: 0.01,
            duration_ms: 36000,
            session_id: "session-2026-07-16-09-03-21-3c4d5e01",
          },
          {
            score: 90,
            cost: 0.012,
            duration_ms: 40000,
            session_id: "session-2026-07-16-09-10-46-3c4d5e02",
          },
        ],
      },
      {
        case: "CASE-002-data-cleanup",
        runs: [
          {
            score: 90,
            cost: 0.015,
            duration_ms: 55000,
            session_id: "session-2026-07-16-09-18-02-3c4d5e03",
          },
          {
            score: 80,
            cost: 0.017,
            duration_ms: 61000,
            session_id: "session-2026-07-16-09-25-30-3c4d5e04",
          },
        ],
      },
    ],
  },
];

function roundTwo(v) {
  return Math.round(v * 100) / 100;
}

function averageTwo(values) {
  return roundTwo(values.reduce((a, b) => a + b, 0) / values.length);
}

function averageSix(values) {
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 1_000_000) / 1_000_000;
}

function averageDuration(values) {
  return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
}

function averageKnownCost(values) {
  const known = values.filter((value) => value !== null);
  return known.length > 0 ? averageSix(known) : null;
}

/**
 * Builds the example Scoreboard exactly as the model is instructed to write it. This helper
 * exists only to provision deterministic sample data; runtime readers trust the stored values
 * and never call it to recompute a user Scoreboard.
 */
export function buildExampleScoreboard() {
  return {
    evaluations: EXAMPLE_EVALUATIONS.map((e) => {
      const cases = e.cases.map((c) => ({
        case: c.case,
        score: averageTwo(c.runs.map((r) => r.score)),
        cost: averageKnownCost(c.runs.map((r) => r.cost)),
        duration_ms: averageDuration(c.runs.map((r) => r.duration_ms)),
        runs: c.runs,
      }));
      return {
        time: e.time,
        agent_id: e.agent_id,
        version: e.version,
        provider: e.provider,
        model_id: e.model_id,
        thinking_level: e.thinking_level,
        summary_title: e.summary_title,
        summary: e.summary,
        score: averageTwo(cases.map((c) => c.score)),
        cost: averageKnownCost(cases.map((c) => c.cost)),
        duration_ms: averageDuration(cases.map((c) => c.duration_ms)),
        cases,
      };
    }),
  };
}
