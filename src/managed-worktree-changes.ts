import { randomUUID } from "node:crypto";
import { runGit, type GitExecResult } from "./git-run";
import { GIT_STATUS_ARGS, parseGitStatusPorcelain2 } from "./git-status";

function output(result: GitExecResult): string {
  if (!result.ok) throw new Error(result.stderr.trim() || "Git could not move the changes.");
  return result.stdout.trim();
}

export async function inspectWorktreeChanges(root: string, git = runGit) {
  const status = await git(root, GIT_STATUS_ARGS);
  if (!status.ok) output(status);
  const parsed = parseGitStatusPorcelain2(status.stdout);
  if (parsed.conflicted) throw new Error("Resolve the project's Git conflicts before moving its changes.");
  return {
    head: status.stdout.split("\0").find(field => field.startsWith("# branch.oid "))?.slice(13),
    files: parsed.files.map(file => file.origPath ? `${file.origPath} → ${file.path}` : file.path),
    status: status.stdout,
  };
}

/** Git carries the index, binary edits and untracked files together. Keep the
 *  stash until the destination chat is ready so a failed start can restore it. */
export async function moveWorktreeChanges(
  root: string, dest: string, expectedStatus: string, git = runGit,
): Promise<{ finish: (started: boolean) => Promise<void> }> {
  const snapshot = await inspectWorktreeChanges(root, git);
  if (snapshot.status !== expectedStatus) throw new Error("The changes in the project have changed. Review them and try again.");
  if (!snapshot.files.length) return { finish: async () => {} };
  const head = output(await git(dest, ["rev-parse", "HEAD"]));
  if (head !== snapshot.head) throw new Error("The project branch moved. Try again from its current HEAD.");

  const write = { readOnly: false };
  const marker = `AFK Pilot worktree transfer ${randomUUID()}`;
  output(await git(root, ["stash", "push", "--include-untracked", "--message", marker], write));
  const reflog = output(await git(root, ["stash", "list", "--format=%H%x09%s"]));
  const hash = reflog.split(/\r?\n/).find(line => line.endsWith(` ${marker}`))?.split("\t")[0];
  if (!hash || !/^[a-f0-9]{40,64}$/.test(hash)) throw new Error("Could not identify the transfer stash. Check git stash list.");

  const finish = async (started: boolean) => {
    if (!started) {
      try { output(await git(root, ["stash", "apply", "--index", hash], write)); }
      catch (error) { throw new Error(`The original changes are saved in Git stash ${hash}.`, { cause: error }); }
    }
    const tip = await git(root, ["rev-parse", "--verify", "refs/stash"]);
    // Another Git operation may have added a stash. Leave this backup in the
    // reflog when it has moved away from the top.
    if (tip.ok && tip.stdout.trim() === hash) await git(root, ["stash", "drop", "stash@{0}"], write);
  };
  try {
    if ((await inspectWorktreeChanges(root, git)).files.length) {
      throw new Error("Git could not move every listed change. The project still has local changes.");
    }
    output(await git(dest, ["stash", "apply", "--index", hash], write));
  } catch (error) {
    await finish(false);
    throw error;
  }
  return { finish };
}
