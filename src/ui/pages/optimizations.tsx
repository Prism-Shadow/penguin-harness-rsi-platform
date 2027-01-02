/**
 * What the default loop's optimizations of this Benchmark came to, newest first: one ruled row
 * each, with the scores on the held-back cases, or that no better version was found. A practice
 * score shows only where nothing could be held back, and is called that. Read again whenever the
 * folder's `revision` moves, which a run's every step does.
 */
import { useEffect, useState } from "react";
import { Button, RuledSection } from "@prismshadow/penguin-ui";
import type { OptimizationRecord } from "../../api";
import { useStrings, useWorkbench } from "../context";
import { formatDateTime } from "../format";

const points = (value: number) => value.toFixed(1);

function OptimizationRow({ run }: { run: OptimizationRecord }) {
  const s = useStrings();
  const wb = useWorkbench();
  const { outcome, result } = run;
  const scores = result === undefined ? null : [points(result.before), points(result.after)];
  const text =
    outcome === "better" && scores !== null
      ? s.optimizations.better(scores[0]!, scores[1]!)
      : outcome === "unchecked" && scores !== null
        ? s.optimizations.unchecked(scores[0]!, scores[1]!)
        : outcome === "running"
          ? s.optimizations.running
          : s.optimizations.none;
  const detail =
    outcome === "better" && result !== undefined
      ? s.optimizations.betterDetail(
          Math.max(1, Math.round(result.luck * 100)),
          result.units,
          run.runs,
        )
      : null;
  const facts = [
    wb.agentName(run.agentId),
    run.modelId,
    ...(run.version !== run.startVersion
      ? [s.optimizations.version(String(run.startVersion), String(run.version))]
      : []),
    ...(run.ended === "cut_short" ? [s.optimizations.cutShort] : []),
    formatDateTime(run.startedAt),
  ];
  return (
    <li className="flex min-w-0 items-center gap-3 border-b border-line-muted py-1.5 last:border-b-0">
      <span className="min-w-0 flex-1 text-sm">
        <span className="block font-medium text-fg">{text}</span>
        {detail !== null && <span className="block text-xs text-fg-muted">{detail}</span>}
        {run.lookups !== undefined && (
          <span className="block text-xs text-fg-muted">
            {s.optimizations.lookups(run.lookups.repeated, run.lookups.wrong)}
          </span>
        )}
        <span className="block truncate text-xs text-fg-subtle">{facts.join(" · ")}</span>
      </span>
      <Button size="sm" variant="ghost" onClick={() => wb.openSession(run.sessionId)}>
        {s.tasks.openChat}
      </Button>
    </li>
  );
}

export function OptimizationsSection({
  benchmarkId,
  revision,
}: {
  benchmarkId: string;
  revision: string | undefined;
}) {
  const s = useStrings();
  const wb = useWorkbench();
  const [runs, setRuns] = useState<OptimizationRecord[]>([]);
  useEffect(() => {
    let live = true;
    wb.api.optimizations(benchmarkId).then(
      (res) => {
        if (live) setRuns(res.optimizations);
      },
      () => {
        // A failed read leaves the rows as they were; the next change reads again.
      },
    );
    return () => {
      live = false;
    };
  }, [wb.api, benchmarkId, revision]);
  if (runs.length === 0) return null;
  return (
    <RuledSection title={s.optimizations.title} level={2} className="mt-6">
      <ul aria-label={s.optimizations.title}>
        {runs.map((run) => (
          <OptimizationRow key={run.id} run={run} />
        ))}
      </ul>
    </RuledSection>
  );
}
