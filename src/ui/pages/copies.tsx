/**
 * The copies Optimize worked on, on the Benchmark's page: one ruled row each — the copy (its name
 * opens its settings), what it was made from, its score beside the original's, and Compare. The
 * comparison dialog lists what the copy changed, file by file, and takes the result into the
 * original in one step (../agent-copy.ts): its footer is the only way there, so nobody replaces an
 * Agent without the changes in front of them.
 *
 * A copy whose Agent is gone is not listed. While a task the viewer can see still changes the
 * copy, the comparison shows it as it stands and offers no step into the original.
 */
import { useEffect, useState } from "react";
import {
  Button,
  DiffViewer,
  HelpFold,
  ICON_SIZE,
  Modal,
  NoticeStrip,
  RuledSection,
  StatusIcon,
  Waiting,
} from "@prismshadow/penguin-ui";
import type { AgentCopy, MergedEvaluation, WorkbenchTask } from "../../api";
import { compareCopy, takeOver, type Comparison } from "../agent-copy";
import { ApiError } from "../api";
import { openInHost } from "../bridge";
import { useStrings, useWorkbench } from "../context";
import { formatDateTime, formatScore } from "../format";
import { copyScores } from "../metrics";
import { AgentPicture } from "./agent-picture";
import { FailureLine, errorText } from "./failure";

/** "60 → 85", "60" while the copy has no score of its own, or nothing at all. */
function ScoreChange({
  copy,
  evaluations,
}: {
  copy: AgentCopy;
  evaluations: readonly MergedEvaluation[];
}) {
  const s = useStrings();
  const { before, after } = copyScores(evaluations, copy);
  if (before === null && after === null) return null;
  const words = [before, after].map((v) => (v === null ? "—" : formatScore(v)));
  return (
    <span
      className="shrink-0 font-mono text-xs tabular-nums"
      aria-label={s.copies.scoreLabel(words[0]!, words[1]!)}
    >
      <span className="text-fg-subtle">{words[0]}</span>
      <span className="text-fg-subtle">{" → "}</span>
      <span className="font-semibold text-fg">{words[1]}</span>
    </span>
  );
}

function CopyRow({
  copy,
  evaluations,
  running,
  onCompare,
}: {
  copy: AgentCopy;
  evaluations: readonly MergedEvaluation[];
  running: boolean;
  onCompare: () => void;
}) {
  const s = useStrings();
  const wb = useWorkbench();
  const name = wb.agentName(copy.original.agentId);
  return (
    <li className="flex min-w-0 items-center gap-3 border-b border-line-muted py-1.5 last:border-b-0">
      <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm">
        <AgentPicture agentId={copy.agentId} size={ICON_SIZE.rowLead} />
        <button
          type="button"
          className="min-w-0 truncate font-medium text-fg hover:underline"
          onClick={() => openInHost(`/agents/${encodeURIComponent(copy.agentId)}`)}
        >
          {wb.agentName(copy.agentId)}
        </button>
        <span className="min-w-0 truncate text-xs text-fg-muted">
          {copy.takenOver !== undefined
            ? s.copies.usedIn(name, copy.takenOver.version, formatDateTime(copy.takenOver.at))
            : s.copies.madeFrom(name, copy.original.version)}
        </span>
      </span>
      {running && (
        <span className="inline-flex shrink-0 items-center gap-1 text-xs text-fg-muted">
          <StatusIcon state="running" size="sm" />
          {s.tasks.states.running}
        </span>
      )}
      <ScoreChange copy={copy} evaluations={evaluations} />
      <Button size="sm" variant="ghost" onClick={onCompare}>
        {s.copies.compare}
      </Button>
    </li>
  );
}

/** The files the copy changed, each opening on its lines. */
function Changes({ compared }: { compared: Comparison }) {
  const s = useStrings();
  return (
    <RuledSection title={s.copies.changes(compared.changes.length)} level={3}>
      <div className="space-y-2 pt-1">
        {compared.changes.map((change) => (
          <HelpFold key={change.path} title={`${s.copies.kinds[change.kind]} ${change.path}`} flush>
            {change.texts === null ? (
              <p className="text-xs text-fg-muted">{s.copies.notText}</p>
            ) : (
              <div className="max-h-80 overflow-auto rounded-md border border-line text-xs text-fg">
                <DiffViewer
                  before={change.texts.before}
                  after={change.texts.after}
                  highlight={false}
                  wrap
                  label={change.path}
                />
              </div>
            )}
          </HelpFold>
        ))}
      </div>
    </RuledSection>
  );
}

function CompareDialog({
  copy,
  evaluations,
  running,
  onClose,
}: {
  copy: AgentCopy;
  evaluations: readonly MergedEvaluation[];
  running: boolean;
  onClose: () => void;
}) {
  const s = useStrings();
  const wb = useWorkbench();
  const { agentId, original } = copy;
  const name = wb.agentName(original.agentId);
  const originalGone = !wb.agents.some((a) => a.agentId === original.agentId);
  const [compared, setCompared] = useState<Comparison | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ version: number; backup?: string } | null>(null);
  const [reading, setReading] = useState(0);

  useEffect(() => {
    if (originalGone) return;
    let live = true;
    compareCopy(wb.host, agentId, original).then(
      (next) => {
        if (live) setCompared(next);
      },
      (e: unknown) => {
        if (live) setError(e);
      },
    );
    return () => {
      live = false;
    };
    // Read once as the dialog opens, and again when asked: what is on screen is what is taken over.
  }, [reading, running]);

  const use = async () => {
    if (compared === null) return;
    setBusy(true);
    setError(null);
    try {
      const res = await takeOver(wb.host, original.agentId, compared);
      // The original has the result whether or not the record lands; the row then does not say so.
      await wb.api.recordTakenOver(agentId, res.version).catch(() => undefined);
      setDone(res);
      wb.agentsChanged();
    } catch (e) {
      setError(e);
      if (e instanceof ApiError && e.code === "original_moved") setReading((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };

  const usable = compared !== null && compared.changes.length > 0 && !running && done === null;
  return (
    <Modal
      open
      title={s.copies.compareTitle(wb.agentName(agentId), name)}
      widthClass="sm:max-w-3xl"
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose} disabled={busy}>
            {s.common.close}
          </Button>
          {usable && (
            <Button size="sm" variant="primary" loading={busy} onClick={() => void use()}>
              {s.copies.use(name)}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-3">
        <p className="flex items-center gap-2 text-sm text-fg-muted">
          <span className="min-w-0 flex-1">{s.copies.madeFrom(name, original.version)}</span>
          <ScoreChange copy={copy} evaluations={evaluations} />
        </p>
        {originalGone && <p className="text-sm text-fg-muted">{s.copies.originalGone}</p>}
        {done !== null && (
          <NoticeStrip
            tone="success"
            role="status"
            className="space-y-1 rounded-md border px-3 py-2 text-xs"
          >
            <p>{s.copies.done(name, done.version)}</p>
            {done.backup !== undefined && (
              <p className="break-words">
                {s.copies.backup(`agents/${original.agentId}/snapshots/${done.backup}`)}
              </p>
            )}
          </NoticeStrip>
        )}
        {compared === null && error === null && !originalGone && (
          <Waiting label={s.common.loading} />
        )}
        {compared !== null && done === null && (
          <>
            {compared.changes.length === 0 ? (
              <p className="text-sm text-fg-muted">
                {running
                  ? s.copies.noChangesYet
                  : copy.takenOver !== undefined
                    ? s.copies.alreadyUsed(name)
                    : s.copies.noChanges(name)}
              </p>
            ) : (
              <>
                <p className="text-sm text-fg-muted">
                  {running ? s.copies.stillRunning : s.copies.whatUseDoes(name)}
                </p>
                {compared.originalMoved && !running && (
                  <NoticeStrip tone="attention" className="rounded-md border px-3 py-2 text-xs">
                    {s.copies.originalMoved(name)}
                  </NoticeStrip>
                )}
                <Changes compared={compared} />
              </>
            )}
          </>
        )}
        {error !== null && <FailureLine text={errorText(error, s)} />}
      </div>
    </Modal>
  );
}

/** The copies optimized on `benchmarkId`, newest first, or nothing when there are none. */
export function CopiesSection({
  benchmarkId,
  copies,
  tasks,
  evaluations,
}: {
  benchmarkId: string;
  copies: readonly AgentCopy[];
  tasks: readonly WorkbenchTask[] | null;
  evaluations: readonly MergedEvaluation[];
}) {
  const s = useStrings();
  const wb = useWorkbench();
  const [comparing, setComparing] = useState<string | null>(null);
  const shown = copies.filter(
    (c) => c.benchmarkIds.includes(benchmarkId) && wb.agents.some((a) => a.agentId === c.agentId),
  );
  if (shown.length === 0) return null;
  const running = (copy: AgentCopy): boolean =>
    tasks?.some((t) => t.targetAgentId === copy.agentId && t.state !== "done") ?? false;
  const compared = shown.find((c) => c.agentId === comparing) ?? null;
  return (
    <section>
      <p className="mb-1 border-b border-line pb-1 text-xs font-semibold text-fg-muted">
        {s.copies.title}
      </p>
      <ul aria-label={s.copies.title}>
        {shown.map((copy) => (
          <CopyRow
            key={copy.agentId}
            copy={copy}
            evaluations={evaluations}
            running={running(copy)}
            onCompare={() => setComparing(copy.agentId)}
          />
        ))}
      </ul>
      {compared !== null && (
        <CompareDialog
          key={compared.agentId}
          copy={compared}
          evaluations={evaluations}
          running={running(compared)}
          onClose={() => setComparing(null)}
        />
      )}
    </section>
  );
}
