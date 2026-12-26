import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as os from "node:os";
import { afterEach, expect, it, vi } from "vitest";
import { readReviewPrompt, runCodexHelperReview } from "../src/codex-helper-review";
import { runGit } from "../src/git-run";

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
    expect(started).toHaveBeenCalledWith("fresh-review", expect.any(String), "xhigh");
    expect(result).toMatchObject({ answer: "Complete answer.\nFinding.", reads: 1, sessionId: "fresh-review",
      model: "actual-model", effort: "xhigh", refusals: [expect.stringContaining("run_command")], instructionsStillLoaded: [] });
  } else if (scenario === "old") {
    expect(started).not.toHaveBeenCalled();
    expect(result.reason).toMatch(/confirm.*isolation/);
  } else if (scenario === "empty") {
    expect(result.reason).toMatch(/did not read/);
  }
});

it("reads a linked worktree's prompt and subject from its own Git directory", async () => {
  const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "linked-review-"));
  folders.push(root);
  const main = path.join(root, "main");
  const cwd = path.join(root, "linked");
  await fs.mkdir(main);
  const git = async (dir: string, ...args: string[]) => {
    const result = await runGit(dir, args, { readOnly: false });
    expect(result.ok, result.stderr).toBe(true);
    return result.stdout.trim();
  };
  await git(main, "init");
  await git(main, "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "--allow-empty", "-m", "Base");
  await git(main, "worktree", "add", "-b", "review-test", cwd);
  const admin = path.resolve(await git(cwd, "rev-parse", "--absolute-git-dir"));
  const common = path.join(main, ".git");
  const prompt = "Read the worktree subject.\n";
  await fs.writeFile(path.join(admin, "prompt.txt"), prompt);
  await fs.writeFile(path.join(admin, "subject.txt"), "Subject evidence\n");
  await fs.writeFile(path.join(common, "outside.txt"), "Outside evidence\n");
  if (process.platform === "win32") await fs.symlink(common, path.join(admin, "escape"), "junction");
  else await fs.symlink(common, path.join(admin, "escape"), "dir");
  await fs.writeFile(path.join(cwd, "scenario.txt"), "linked");
  const windows = process.platform === "win32";
  const cli = path.join(cwd, windows ? "review.cmd" : "review");
  const fixture = path.join(__dirname, "fixtures/fake-codex-review.cjs");
  await fs.writeFile(cli, windows
    ? `@echo off\r\n"${process.execPath}" "${fixture}" %*\r\n`
    : `#!/bin/sh\nexec "${process.execPath}" "${fixture}" "$@"\n`, { mode: 0o700 });
  try {
    expect(await readReviewPrompt(cwd, path.join(admin, "prompt.txt"))).toBe(prompt);
    await expect(readReviewPrompt(cwd, path.join(common, "outside.txt"))).rejects.toThrow("outside the selected checkout");
    await expect(readReviewPrompt(cwd, path.join(admin, "escape", "outside.txt"))).rejects.toThrow("outside the selected checkout");
    const result = await runCodexHelperReview({ cli, cwd, prompt, signal: AbortSignal.timeout(25_000), started: vi.fn() });
    expect(result).toMatchObject({ answer: "Complete answer.\nFinding.", outcome: "finished", reads: 1,
      refusals: [expect.stringContaining("read_file"), expect.stringContaining("list_dir")] });
  } finally {
    await fs.unlink(path.join(admin, "escape"));
  }
}, 35_000);
