/**
 * The Agent tasks the page started, beside the conversations they run in. A Benchmark's page lists
 * the tasks started on it; the list page lists the newest create and import tasks, which belong to
 * no Benchmark. Each is one ruled row — what kind of task it is and its conversation's title (its
 * start time until it has one), where it stands, and Open chat.
 *
 * The workbench's handler keeps the records (`GET …/tasks`); where each conversation stands is read
 * from the Web App as the viewer (`GET /api/sessions/:id`): running (compacting, or idle while
 * background work it started goes on), waiting on an approval, or done. A conversation the viewer cannot read — someone else's, or one deleted — is
 * not listed. A task read as done is not asked about again while the page runs.
 *
 * The list is read every five seconds while the page can be seen, and not at all while it cannot —
 * the browser tab hidden, or the App Center window minimized (bridge.ts `pageShown`); it is read at
 * once when the tab shows again, within one interval when the window comes back, and when a task
 * starts. Each read also says what the Benchmarks folder holds now (`revision`); when that is not
 * what the list on screen was read from, the caller is told to read it again (`onStale`). A task's
 * state would not do for that: one that finishes before its first read, or records its score after
 * a pause, is never seen to finish.
 *
 * The confirmation a start shows lives here too: one line, Open chat, and a close.
 */
import { useEffect, useRef, useState } from "react";
import {
  Button,
  CloseButton,
  NoticeStrip,
  RuledSection,
  StatusIcon,
} from "@prismshadow/penguin-ui";
import type { AgentCopy, TaskRecord, TaskState, WorkbenchTask } from "../../api";
import type { HostApi, SessionView } from "../api";
import { pageShown } from "../bridge";
import { useStrings, useWorkbench } from "../context";
import { formatDateTime } from "../format";

/** How often a task list is read while it is visible. */
export const TASK_POLL_MS = 5000;

/** Where a conversation stands, from the Web App's view of it. */
export function taskOf(record: TaskRecord, session: SessionView["session"]): WorkbenchTask {
  const pendingApprovals = session.pendingApprovalCount ?? 0;
  const state: TaskState =
    pendingApprovals > 0
      ? "waiting"
      : session.status === "running" ||
          session.status === "compacting" ||
          session.backgroundTasks !== undefined
        ? "running"
        : "done";
  const title =
    typeof session.title === "string" && session.title !== "" ? session.title : undefined;
  return { ...record, state, ...(title !== undefined ? { title } : {}), pendingApprovals };
}

/**
 * The records with where each conversation stands, newest first: a done one from `settled` as it
 * was last read, every other one read now; a conversation that cannot be read is left out.
 */
export async function readTasks(
  host: Pick<HostApi, "session">,
  records: readonly TaskRecord[],
  settled: Map<string, WorkbenchTask>,
): Promise<WorkbenchTask[]> {
  const rows = await Promise.all(
    records.map(async (record): Promise<WorkbenchTask | null> => {
      const done = settled.get(record.sessionId);
      if (done !== undefined) return done;
      try {
        const task = taskOf(record, (await host.session(record.sessionId)).session);
        if (task.state === "done") settled.set(record.sessionId, task);
        return task;
      } catch {
        // Not the viewer's to read, gone, or no answer this time: not listed, asked again later.
        return null;
      }
    }),
  );
  return rows.filter((row): row is WorkbenchTask => row !== null);
}

/** What a page knows of the tasks: null until read. */
export interface Tasks {
  tasks: WorkbenchTask[] | null;
  /** Every copy made for Optimize, newest first. */
  copies: AgentCopy[];
}

/**
 * The tasks on `benchmarkId` (every task when undefined), newest first, and the copies.
 * `revision` is what the Benchmarks on screen were read from; `onStale` reads them again.
 */
export function useTasks(
  benchmarkId: string | undefined,
  revision: string | undefined,
  onStale: () => void,
): Tasks {
  const wb = useWorkbench();
  const [tasks, setTasks] = useState<WorkbenchTask[] | null>(null);
  const [copies, setCopies] = useState<AgentCopy[]>([]);
  const shown = useRef({ revision, onStale });
  shown.current = { revision, onStale };

  useEffect(() => {
    let live = true;
    let timer: number | undefined;
    let seq = 0;
    const done = new Map<string, WorkbenchTask>();
    const read = () => {
      const ask = ++seq;
      wb.api
        .tasks(benchmarkId)
        .then((res) => {
          const { revision: from, onStale: readAgain } = shown.current;
          if (live && ask === seq && from !== undefined && res.revision !== undefined) {
            if (res.revision !== from) readAgain();
          }
          if (live && ask === seq) setCopies(res.copies ?? []);
          return readTasks(wb.host, res.tasks, done);
        })
        .then(
          (rows) => {
            if (live && ask === seq) setTasks(rows);
          },
          () => {
            // A failed read leaves the rows as they were; the next one tries again.
          },
        );
    };
    const stop = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = undefined;
    };
    // A hidden tab stops the timer (its visibilitychange restarts it); a minimized window's page
    // keeps only the check, which costs no request.
    const schedule = () => {
      stop();
      if (document.visibilityState !== "visible") return;
      timer = window.setTimeout(() => {
        if (pageShown()) read();
        schedule();
      }, TASK_POLL_MS);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        if (pageShown()) read();
        schedule();
      } else {
        stop();
      }
    };
    if (pageShown()) read();
    schedule();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      live = false;
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [wb.api, wb.host, benchmarkId, wb.tasksKey]);

  return { tasks, copies };
}

function TaskRow({ task }: { task: WorkbenchTask }) {
  const s = useStrings();
  const wb = useWorkbench();
  const what =
    task.title !== undefined && task.title !== "" ? task.title : formatDateTime(task.createdAt);
  const state = task.state;
  return (
    <li className="flex min-w-0 items-center gap-3 border-b border-line-muted py-1.5 last:border-b-0">
      <span
        className="min-w-0 flex-1 truncate text-sm"
        data-tooltip={what}
        data-tooltip-content="text"
      >
        <span className="font-medium text-fg">{s.tasks.kinds[task.kind]}</span>
        <span className="text-fg-muted">{` · ${what}`}</span>
      </span>
      <span
        className="inline-flex shrink-0 items-center gap-1 text-xs text-fg-muted"
        {...(task.state === "waiting" && task.pendingApprovals > 0
          ? { "data-tooltip": s.tasks.pendingApprovals(task.pendingApprovals) }
          : {})}
      >
        <StatusIcon state={state} size="sm" />
        {s.tasks.states[task.state]}
      </span>
      <Button size="sm" variant="ghost" onClick={() => wb.openSession(task.sessionId)}>
        {s.tasks.openChat}
      </Button>
    </li>
  );
}

/**
 * A ruled section of task rows, or nothing while there are none to show. `limit` keeps the newest
 * few (the list page's compact section).
 */
export function TasksSection({
  title,
  tasks,
  limit,
  className = "",
}: {
  title: string;
  tasks: readonly WorkbenchTask[] | null;
  limit?: number;
  className?: string;
}) {
  const shown = (tasks ?? []).slice(0, limit);
  if (shown.length === 0) return null;
  return (
    <RuledSection title={title} level={2} className={className}>
      <ul aria-label={title}>
        {shown.map((task) => (
          <TaskRow key={task.sessionId} task={task} />
        ))}
      </ul>
    </RuledSection>
  );
}

/** The line a start leaves on the page: what started, and the way into its conversation. */
export function StartedNotice() {
  const s = useStrings();
  const wb = useWorkbench();
  const task = wb.lastStarted;
  if (task === null) return null;
  return (
    <NoticeStrip
      tone="success"
      role="status"
      className="mb-4 flex items-center gap-2 rounded-md border px-3 py-2 text-xs"
    >
      <span className="min-w-0 flex-1">{s.tasks.started(s.tasks.kinds[task.kind])}</span>
      <Button size="sm" variant="secondary" onClick={() => wb.openSession(task.sessionId)}>
        {s.tasks.openChat}
      </Button>
      <CloseButton onClose={wb.dismissStarted} label={s.tasks.dismiss} />
    </NoticeStrip>
  );
}
