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
      modelId: "model", mode: "plan", text: "Check @config.ts", promptText: "Check @app/config.ts", chips: [],
    };
    const open = vi.fn(async () => {
      expect(await hasWorktreeWindowHandoff(cwd)).toBe(true);
      expect(await takeWorktreeWindowHandoff(otherCwd)).toBeUndefined();
      const results = await Promise.all(Array.from({ length: 3 }, () => takeWorktreeWindowHandoff(cwd)));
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
    expect(await publishWorktreeWindowHandoff(cwd, { kind: "resume", id: "history-id" }, async () => {},
      { timeoutMs: 10 })).toBe("unclaimed");
    expect(await takeWorktreeWindowHandoff(cwd)).toBeUndefined();
  });

  it.each([
    [61_000, "started"],
    [5 * 60_000, "unclaimed"],
  ] as const)("applies the five-minute deadline when the window claims after %d ms", async (elapsed, expected) => {
    const cwd = await checkout();
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    let deadline: number | undefined;
    let claimed: boolean | undefined;
    try {
      const start: WorktreeWindowHandoff = { kind: "start", project: cwd, provider: "grok", text: "First prompt", chips: [] };
      const result = await publishWorktreeWindowHandoff(cwd, start, async () => {
        const wrapper = path.dirname(cwd);
        const file = (await fs.readdir(wrapper)).find(name => name.endsWith(".json"))!;
        deadline = JSON.parse(await fs.readFile(path.join(wrapper, file), "utf8")).expires;
        clock.mockReturnValue(now + elapsed);
        const request = await takeWorktreeWindowHandoff(cwd);
        claimed = !!request;
        await request?.complete("started");
      });
      expect(deadline).toBe(now + 5 * 60_000);
      expect(result).toBe(expected);
      expect(claimed).toBe(expected === "started");
      expect(await hasWorktreeWindowHandoff(cwd)).toBe(false);
    } finally {
      clock.mockRestore();
    }
  });

  it("distinguishes restoring a draft in the new window from starting the agent", async () => {
    const cwd = await checkout();
    const start: WorktreeWindowHandoff = { kind: "start", project: cwd, provider: "grok", text: "Try again", chips: [] };
    expect(await publishWorktreeWindowHandoff(cwd, start, async () => {
      await (await takeWorktreeWindowHandoff(cwd))?.complete("draft");
    })).toBe("draft");
  });

  it("withdraws immediately on Cancel, even while the open command is pending", async () => {
    const cwd = await checkout();
    const controller = new AbortController();
    let openStarted!: () => void;
    const opening = new Promise<void>(resolve => { openStarted = resolve; });
    const result = publishWorktreeWindowHandoff(cwd, { kind: "start", project: cwd, provider: "grok", text: "Draft", chips: [] },
      () => { openStarted(); return new Promise<void>(() => {}); }, { signal: controller.signal });
    await opening;
    controller.abort();
    expect(await result).toBe("cancelled");
    expect(await takeWorktreeWindowHandoff(cwd)).toBeUndefined();
    expect(await fs.readdir(path.dirname(cwd))).toEqual(["project"]);
  });

  it("leaves a claimed prompt in the destination and a late acknowledgement creates no file", async () => {
    const cwd = await checkout();
    const controller = new AbortController();
    const start: WorktreeWindowHandoff = { kind: "start", project: cwd, provider: "grok", text: "Send once", chips: [] };
    let request: Awaited<ReturnType<typeof takeWorktreeWindowHandoff>>;
    const result = await publishWorktreeWindowHandoff(cwd, start, async () => {
      request = await takeWorktreeWindowHandoff(cwd);
      controller.abort();
    }, { signal: controller.signal });
    expect(result).toBe("opening");
    expect(request!.handoff).toEqual(start);
    await request!.complete("started");
    expect(await takeWorktreeWindowHandoff(cwd)).toBeUndefined();
    expect(await fs.readdir(path.dirname(cwd))).toEqual(["project"]);
  });

  it("allows only one destination or the sender to win concurrent claims on Cancel", async () => {
    const cwd = await checkout();
    const start: WorktreeWindowHandoff = { kind: "start", project: cwd, provider: "grok", text: "Send once", chips: [] };
    for (let attempt = 0; attempt < 10; attempt++) {
      const controller = new AbortController();
      let receivers!: Promise<Awaited<ReturnType<typeof takeWorktreeWindowHandoff>>[]>;
      const result = await publishWorktreeWindowHandoff(cwd, start, async () => {
        receivers = Promise.all(Array.from({ length: 3 }, () => takeWorktreeWindowHandoff(cwd)));
        controller.abort();
        await receivers;
      }, { signal: controller.signal });
      const accepted = (await receivers).filter(Boolean);
      expect(["opening", "cancelled"]).toContain(result);
      expect(accepted).toHaveLength(result === "opening" ? 1 : 0);
      expect(await fs.readdir(path.dirname(cwd))).toEqual(["project"]);
    }
  });
});
