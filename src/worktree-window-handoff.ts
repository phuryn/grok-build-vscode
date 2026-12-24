import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { isInternalProvider, type AcpProvider } from "./acp-backend";
import type { FileChip } from "./chips";
import type { DeepSeekHarness } from "./deepseek-backend";
import { isModeId, type ModeId } from "./mode-prefs";
import type { ProviderContinuation } from "./provider-continuation";
import { isValidSessionId } from "./sessions";

type WindowSession = { project: string; provider: AcpProvider; modelId?: string; deepseekHarness?: DeepSeekHarness };
export type WorktreeWindowHandoff =
  | { kind: "resume"; id: string }
  | (WindowSession & (
    | { kind: "start"; text: string; promptText?: string; chips: FileChip[]; mode?: ModeId }
    | { kind: "continue"; continuation: ProviderContinuation }
  ));

const PREFIX = ".window-handoff-";
const FILE = /^\.window-handoff-[a-f0-9-]{36}\.json$/;
const OPEN_TIMEOUT_MS = 5 * 60_000;

type HandoffResult = "started" | "draft" | "failed";
export interface ClaimedWorktreeWindowHandoff {
  handoff: WorktreeWindowHandoff;
  complete(result: HandoffResult): Promise<void>;
}

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}

function unavailable(error: unknown): boolean {
  // Windows can return EPERM for a file another process has marked for deletion.
  return missing(error) || (process.platform === "win32" && (error as NodeJS.ErrnoException).code === "EPERM");
}

async function exists(file: string): Promise<boolean> {
  try { await fs.lstat(file); return true; }
  catch (error) {
    if (!unavailable(error)) throw error;
    return false;
  }
}

async function unlink(file: string): Promise<boolean> {
  try { await fs.unlink(file); return true; }
  catch (error) {
    if (!missing(error)) throw error;
    return false;
  }
}

function validChip(value: unknown): value is FileChip {
  if (!value || typeof value !== "object") return false;
  const chip = value as Partial<FileChip>;
  return typeof chip.id === "string" && typeof chip.path === "string" && path.isAbsolute(chip.path)
    && typeof chip.relPath === "string" && typeof chip.hidden === "boolean";
}

function validHandoff(value: unknown): value is WorktreeWindowHandoff {
  if (!value || typeof value !== "object") return false;
  const handoff = value as Record<string, unknown>;
  if (handoff.kind === "resume") return isValidSessionId(handoff.id);
  if ((handoff.kind !== "start" && handoff.kind !== "continue")
    || typeof handoff.project !== "string" || !path.isAbsolute(handoff.project) || !isInternalProvider(handoff.provider)
    || (handoff.modelId !== undefined && typeof handoff.modelId !== "string")
    || (handoff.deepseekHarness !== undefined && handoff.deepseekHarness !== "default" && handoff.deepseekHarness !== "minimal")) return false;
  return handoff.kind === "continue" ? validContinuation(handoff.continuation)
    : typeof handoff.text === "string" && Array.isArray(handoff.chips) && handoff.chips.every(validChip)
      && (handoff.promptText === undefined || typeof handoff.promptText === "string")
      && (handoff.mode === undefined || isModeId(handoff.mode));
}

function validContinuation(value: unknown): value is ProviderContinuation {
  if (!value || typeof value !== "object") return false;
  const continuation = value as Partial<ProviderContinuation>;
  return continuation.keepSource === true && isValidSessionId(continuation.parent?.id)
    && typeof continuation.parent.title === "string" && typeof continuation.name === "string"
    && typeof continuation.prompt === "string" && typeof continuation.file === "string"
    && path.isAbsolute(continuation.file);
}

/** Callers verify the checkout's ownership before using its private parent directory. */
export async function publishWorktreeWindowHandoff(
  cwd: string, handoff: WorktreeWindowHandoff, open: () => PromiseLike<void>,
  { timeoutMs = OPEN_TIMEOUT_MS, signal }: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<HandoffResult | "opening" | "unclaimed" | "cancelled"> {
  signal?.throwIfAborted();
  const file = path.join(path.dirname(cwd), PREFIX + randomUUID() + ".json");
  const temp = file + ".tmp";
  const resultFile = file + ".result";
  const expires = Date.now() + timeoutMs;
  try {
    if (handoff.kind !== "resume") await fs.writeFile(resultFile, "", { flag: "wx", mode: 0o600 });
    await fs.writeFile(temp, JSON.stringify({ handoff, expires }), { flag: "wx", mode: 0o600 });
    signal?.throwIfAborted();
    await fs.rename(temp, file);
    try {
      signal?.throwIfAborted();
      let openFailure: { error: unknown } | undefined;
      // The window command itself can still be pending when the person cancels.
      void Promise.resolve(open()).catch(error => { openFailure = { error }; });
      while (Date.now() < expires) {
        signal?.throwIfAborted();
        if (openFailure) throw openFailure.error;
        if (handoff.kind === "resume") {
          if (!await exists(file)) return "started";
        } else {
          const result = await fs.readFile(resultFile, "utf8");
          if (result === "started" || result === "draft" || result === "failed") return result;
        }
        await delay(Math.min(100, Math.max(0, expires - Date.now())), undefined, { signal });
      }
      return await claim(file) ? (signal?.aborted ? "cancelled" : "unclaimed") : "opening";
    } catch (error) {
      if (!await claim(file)) return "opening";
      if (signal?.aborted) return "cancelled";
      throw error;
    }
  } finally {
    await unlink(temp);
    await unlink(resultFile).catch(() => {});
  }
}

/** Creating `<file>.claim` exclusively is the claim, for a window and for the sender withdrawing.
 *  On Windows, Node renames and unlinks through an open handle, so two windows can both "succeed"
 *  at unlinking or renaming one file; only an exclusive create picks a single owner. The marker
 *  stays until its owner removes the request. A late reader still has to find the request. */
async function claim(file: string): Promise<boolean> {
  if (!await exists(file)) return false;
  const marker = file + ".claim";
  try { await fs.writeFile(marker, "", { flag: "wx", mode: 0o600 }); }
  catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EEXIST") return false;
    // On Windows a racing create can see a marker whose deletion is pending.
    // The vanished request confirms that the other claimant already took it.
    if (process.platform === "win32" && code === "EPERM" && !await exists(file)) return false;
    throw error;
  }
  try { return await unlink(file); }
  finally { await unlink(marker); }
}

async function pendingFiles(cwd: string): Promise<string[]> {
  return (await fs.readdir(path.dirname(cwd))).filter(name => FILE.test(name));
}

export async function hasWorktreeWindowHandoff(cwd: string): Promise<boolean> {
  return (await pendingFiles(cwd)).length > 0;
}

export async function takeWorktreeWindowHandoff(cwd: string): Promise<ClaimedWorktreeWindowHandoff | undefined> {
  for (const name of await pendingFiles(cwd)) {
    const file = path.join(path.dirname(cwd), name);
    try {
      if (!(await fs.lstat(file)).isFile()) continue;
      const { handoff, expires } = JSON.parse(await fs.readFile(file, "utf8")) ?? {};
      if (typeof expires !== "number" || expires > Date.now() + OPEN_TIMEOUT_MS || !validHandoff(handoff)) continue;
      if (expires <= Date.now()) {
        // The sender withdraws at expiry. Clean up after a sender that crashed.
        if (expires + OPEN_TIMEOUT_MS < Date.now()) {
          await unlink(file);
          await unlink(file + ".claim");
          await unlink(file + ".result");
        }
        continue;
      }
      if (await claim(file)) {
        return {
          handoff,
          async complete(result) {
            if (handoff.kind === "resume" || Date.now() >= expires) return;
            // The sender removes this file when it stops waiting. A late result
            // must never recreate it.
            const handle = await fs.open(file + ".result", "r+").catch(error => {
              if (!unavailable(error)) throw error;
            });
            if (!handle) return;
            try { await handle.writeFile(result); }
            finally { await handle.close(); }
          },
        };
      }
    } catch (error) {
      if (!unavailable(error) && !(error instanceof SyntaxError)) throw error;
    }
  }
}
