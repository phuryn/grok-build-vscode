import { afterEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import {
  hasWorktreeWindowHandoff, publishWorktreeWindowHandoff, takeWorktreeWindowHandoff, type WorktreeWindowHandoff,
} from "../src/worktree-window-handoff";

const scratch: string[] = [];
afterEach(async () => {
  for (const dir of scratch.splice(0)) await fs.rm(dir, { recursive: true, force: true });
});

async function checkout() {
  const wrapper = await fs.mkdtemp(path.join(process.cwd(), ".window-handoff-test-"));
  scratch.push(wrapper);
  const cwd = path.join(wrapper, "project");
  await fs.mkdir(cwd);
  return cwd;
}

describe("worktree window handoff", () => {
  it("publishes before opening and admits one consumer, then acknowledges the first send", async () => {
    const cwd = await checkout();
    const otherCwd = await checkout();
    const handoff: WorktreeWindowHandoff = {
      kind: "start", project: otherCwd, provider: "deepseek", deepseekHarness: "minimal",
      modelId: "model", mode: "plan", text: "First prompt", chips: [],
    };
    const open = vi.fn(async () => {
      expect(await hasWorktreeWindowHandoff(cwd)).toBe(true);
      expect(await takeWorktreeWindowHandoff(otherCwd)).toBeUndefined();
      const results = await Promise.all([takeWorktreeWindowHandoff(cwd), takeWorktreeWindowHandoff(cwd)]);
      const accepted = results.filter(result => result !== undefined);
      expect(accepted).toHaveLength(1);
      expect(accepted[0]!.handoff).toEqual(handoff);
      await accepted[0]!.complete("started");
      expect(await takeWorktreeWindowHandoff(cwd)).toBeUndefined();
    });
    expect(await publishWorktreeWindowHandoff(cwd, handoff, open)).toBe("started");
    expect(open).toHaveBeenCalledOnce();
    expect(await fs.readdir(path.dirname(cwd))).toEqual(["project"]);
  });

  it("withholds a resume after the window failed to open", async () => {
    const cwd = await checkout();
    await expect(publishWorktreeWindowHandoff(cwd, { kind: "resume", id: "history-id" }, async () => {
      throw new Error("Open failed");
    })).rejects.toThrow("Open failed");
    expect(await takeWorktreeWindowHandoff(cwd)).toBeUndefined();
  });

  it("withdraws an unclaimed handoff after the destination times out", async () => {
    const cwd = await checkout();
    expect(await publishWorktreeWindowHandoff(cwd, { kind: "resume", id: "history-id" }, async () => {}, 10)).toBe("unclaimed");
    expect(await takeWorktreeWindowHandoff(cwd)).toBeUndefined();
  });

  it("distinguishes restoring a draft in the new window from starting the agent", async () => {
    const cwd = await checkout();
    const start: WorktreeWindowHandoff = { kind: "start", project: cwd, provider: "grok", text: "Try again", chips: [] };
    expect(await publishWorktreeWindowHandoff(cwd, start, async () => {
      await (await takeWorktreeWindowHandoff(cwd))?.complete("draft");
    })).toBe("draft");
  });
});
