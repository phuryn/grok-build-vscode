import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as os from "node:os";
import { afterEach, expect, it, vi } from "vitest";
import { readReviewPrompt, runCodexHelperReview } from "../src/codex-helper-review";

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map(folder => fs.rm(folder, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 })));
});

it.each([
  ["success", "finished"], ["old", "failed"], ["empty", "failed"], ["filter", "filtered"], ["usage", "out_of_usage"],
] as const)("returns authoritative review evidence for %s", async (scenario, outcome) => {
  const cwd = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "helper review test-"));
  folders.push(cwd);
  const windows = process.platform === "win32";
  const cli = path.join(cwd, windows ? "review.cmd" : "review");
  const fixture = path.join(__dirname, "fixtures/fake-codex-review.cjs");
  const quote = (str: string) => windows ? `"${str}"` : "'" + str.replaceAll("'", "'\\''") + "'";
  const launch = `${quote(process.execPath)} ${quote(fixture)} ${windows ? "%*" : '"$@"'}`;
  await fs.writeFile(cli, windows ? `@echo off\r\n${launch}\r\n` : `#!/bin/sh\nexec ${launch}\n`, { mode: 0o700 });
  await fs.mkdir(path.join(cwd, ".git"));
  const prompt = "  Read the file in .git.\r\n" + "Evidence instructions. ".repeat(600) + "  \n";
  await fs.writeFile(path.join(cwd, ".git/prompt.txt"), prompt);
  await fs.writeFile(path.join(cwd, ".git/subject.txt"), "Subject evidence\n");
  await fs.writeFile(path.join(cwd, "scenario.txt"), scenario);
  const started = vi.fn();
  const result = await runCodexHelperReview({ cli, cwd, prompt: await readReviewPrompt(cwd, ".git/prompt.txt"),
    model: "requested-model", effort: "high", signal: AbortSignal.timeout(25_000), started });
  expect(result.outcome).toBe(outcome);
  if (scenario === "success") {
    expect(started).toHaveBeenCalledWith("fresh-review");
    expect(result).toMatchObject({ answer: "Complete answer.\nFinding.", reads: 1, sessionId: "fresh-review",
      model: "actual-model", effort: "xhigh", refusals: [expect.stringContaining("run_command")], instructionsStillLoaded: [] });
  } else if (scenario === "old") {
    expect(started).not.toHaveBeenCalled();
    expect(result.reason).toMatch(/confirm.*isolation/);
  } else if (scenario === "empty") {
    expect(result.reason).toMatch(/did not read/);
  }
});
