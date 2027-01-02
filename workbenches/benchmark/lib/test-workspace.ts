/**
 * The Workspace a test Agent works a case in. The workbench makes it, never the Agent that runs the
 * evaluation: a copy command written by a model needs one stray blank before a slash to copy the
 * whole disk there, keys among it.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { WorkbenchError } from "./errors.js";

/**
 * A new folder in the `workspaces/` of the Agent in `agentDir` with what `statementDir` holds, and
 * nothing else; its real path. A Statement that is a link or holds one is refused, as is a
 * `workspaces/` that is one: they lead out.
 */
export async function makeWorkspace(agentDir: string, statementDir: string): Promise<string> {
  if ((await fs.lstat(statementDir)).isSymbolicLink()) {
    throw new WorkbenchError(400, "statement_invalid", "The Statement is a link.");
  }
  const entries = await fs.readdir(statementDir, { recursive: true, withFileTypes: true });
  const odd = entries.find((entry) => !entry.isFile() && !entry.isDirectory());
  if (odd !== undefined) {
    throw new WorkbenchError(
      400,
      "statement_invalid",
      `The Statement holds something that is neither a file nor a folder: ${odd.name}`,
    );
  }
  const parent = path.join(agentDir, "workspaces");
  await fs.mkdir(parent, { recursive: true });
  const real = await fs.realpath(parent);
  if (real !== path.join(await fs.realpath(agentDir), "workspaces")) {
    throw new WorkbenchError(400, "workspaces_invalid", "The Agent's workspaces folder is a link.");
  }
  // The name says nothing about the case to the Agent that works in it.
  const workspace = path.join(real, `eval-${randomBytes(4).toString("hex")}`);
  await fs.mkdir(workspace);
  try {
    await fs.cp(statementDir, workspace, { recursive: true, verbatimSymlinks: true });
  } catch (error) {
    await fs.rm(workspace, { recursive: true, force: true });
    throw error;
  }
  return workspace;
}
