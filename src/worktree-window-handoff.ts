import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { isInternalProvider, type AcpProvider } from "./acp-backend";
import type { FileChip } from "./chips";
import type { DeepSeekHarness } from "./deepseek-backend";
import { isModeId, type ModeId } from "./mode-prefs";
import { isValidSessionId } from "./sessions";

export type WorktreeWindowHandoff =
  | { kind: "resume"; id: string }
  | { kind: "start"; project: string; provider: AcpProvider; text: string; chips: FileChip[];
      modelId?: string; mode?: ModeId; deepseekHarness?: DeepSeekHarness };

const PREFIX = ".window-handoff-";
const FILE = /^\.window-handoff-[a-f0-9-]{36}\.json$/;
const OPEN_TIMEOUT_MS = 60_000;

type HandoffResult = "started" | "draft";
export interface ClaimedWorktreeWindowHandoff {
  handoff: WorktreeWindowHandoff;
  complete(result: HandoffResult): Promise<void>;
}

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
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
  const handoff = value as Partial<WorktreeWindowHandoff>;
  if (handoff.kind === "resume") return isValidSessionId(handoff.id);
  return handoff.kind === "start" && typeof handoff.project === "string" && path.isAbsolute(handoff.project)
    && isInternalProvider(handoff.provider) && typeof handoff.text === "string"
    && Array.isArray(handoff.chips) && handoff.chips.every(validChip)
    && (handoff.modelId === undefined || typeof handoff.modelId === "string")
    && (handoff.mode === undefined || isModeId(handoff.mode))
    && (handoff.deepseekHarness === undefined || handoff.deepseekHarness === "default" || handoff.deepseekHarness === "minimal");
}

/** Callers verify the checkout's ownership before using its private parent directory. */
export async function publishWorktreeWindowHandoff(
  cwd: string, handoff: WorktreeWindowHandoff, open: () => PromiseLike<void>, timeoutMs = OPEN_TIMEOUT_MS,
): Promise<HandoffResult | "opening" | "unclaimed"> {
  const file = path.join(path.dirname(cwd), PREFIX + randomUUID() + ".json");
  const temp = file + ".tmp";
  const expires = Date.now() + timeoutMs;
  try {
    await fs.writeFile(temp, JSON.stringify({ handoff, expires }), { flag: "wx", mode: 0o600 });
    await fs.rename(temp, file);
  } finally {
    await unlink(temp);
  }
  try {
    await open();
    while (Date.now() < expires) {
      if (handoff.kind === "resume") {
        try { await fs.lstat(file); }
        catch (error) { if (missing(error)) return "started"; throw error; }
      } else {
        try {
          const result = await fs.readFile(file + ".result", "utf8");
          if (result === "started" || result === "draft") return result;
        } catch (error) { if (!missing(error)) throw error; }
      }
      await delay(Math.min(100, Math.max(0, expires - Date.now())));
    }
    return await claim(file) ? "unclaimed" : "opening";
  } catch (error) {
    if (await claim(file)) throw error;
    return "opening";
  } finally {
    await unlink(file + ".result").catch(() => {});
    await unlink(file + ".claim").catch(() => {});
  }
}

/** Creating `<file>.claim` exclusively is the claim, for a window and for the sender withdrawing.
 *  On Windows, Node renames and unlinks through an open handle, so two windows can both "succeed"
 *  at unlinking or renaming one file; only an exclusive create picks a single owner. The marker
 *  stays until the sender finishes, so a window that read the file late still loses. */
async function claim(file: string): Promise<boolean> {
  try { await fs.writeFile(`${file}.claim`, "", { flag: "wx", mode: 0o600 }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
  await unlink(file);
  return true;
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
        if (expires + OPEN_TIMEOUT_MS < Date.now()) { await unlink(file); await unlink(file + ".claim"); }
        continue;
      }
      if (await claim(file)) {
        return {
          handoff,
          async complete(result) {
            if (handoff.kind === "start" && Date.now() < expires) {
              await fs.writeFile(file + ".result", result, { flag: "wx", mode: 0o600 });
              if (Date.now() >= expires) await unlink(file + ".result");
            }
          },
        };
      }
    } catch (error) {
      if (!missing(error) && !(error instanceof SyntaxError)) throw error;
    }
  }
}
