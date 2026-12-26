import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { githubPullRequestApi, readGithubAuthState, type GithubAuthIo } from "../src/github-auth";
import { ChangesPullRequests } from "../src/git-pull-request";
import { GitRunGate, readGitStatus } from "../src/git-run";
import type { PullRequestTarget } from "../src/git-status";
import { allowFromRemote, allowRemoteRepoTarget } from "../src/remote-policy";
import { parseRemoteWebviewMsg } from "../src/remote-frames";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";

type FakePull = { number: number; state: "open" | "closed"; draft: boolean; merged_at?: string; head: unknown };

describe("Changes pull requests with Git and gh 2.79", () => {
  const tmp = process.env.AFK_PR_TEST_TMP || tmpdir();
  let seed: string;
  let seedHead: string;
  let root: string;
  let baseSha: string;
  let target: PullRequestTarget;
  let gate: GitRunGate;
  let service: ChangesPullRequests;
  let calls: string[][];
  let posts: Record<string, unknown>[];
  let signedIn: boolean;
  let offline: boolean;
  let headSha: string;
  let headRepo: { full_name: string; default_branch: string; fork: boolean; parent?: { full_name: string; default_branch: string } };
  let pull: FakePull | undefined;
  let beforeCompare: (() => void) | undefined;
  let losePostReply: boolean;
  let refusePost: boolean;

  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", windowsHide: true }).trim();
  const view = (state: string, repo = "team/project") => ({
    ok: true, pullRequest: { kind: "view", state, url: `https://github.com/${repo}/pull/7` },
  });
  const destination = { headRepo: "team/project", headBranch: "main", baseRepo: "team/project", baseBranch: "trunk" };
  const setPull = (state: FakePull["state"], draft: boolean, merged_at?: string, sha = headSha) => {
    pull = { number: 7, state, draft, merged_at, head: { ref: "main", sha, repo: headRepo } };
  };

  beforeAll(() => {
    seed = root = mkdtempSync(join(tmp, "afk-pull-seed-"));
    git("init", "-b", "trunk");
    git("config", "user.name", "PR Fixture");
    git("config", "user.email", "pr@example.invalid");
    git("config", "commit.gpgsign", "false");
    git("commit", "--allow-empty", "-m", "Base");
    baseSha = git("rev-parse", "HEAD");
    git("checkout", "-b", "main");
    git("commit", "--allow-empty", "-m", "Document the new flow");
    git("commit", "--allow-empty", "-m", "Show the next action");
    seedHead = git("rev-parse", "HEAD");
    git("remote", "add", "origin", "https://github.com/team/project.git");
    git("update-ref", "refs/remotes/origin/trunk", baseSha);
    git("update-ref", "refs/remotes/origin/main", seedHead);
    git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk");
    git("branch", "--set-upstream-to=origin/main");
  });

  beforeEach(() => {
    root = mkdtempSync(join(tmp, "afk-pull-"));
    cpSync(seed, root, { recursive: true });
    headSha = seedHead;
    target = { expectedBranch: "main", expectedHead: headSha };
    vi.stubEnv("GH_REPO", "");
    calls = [];
    posts = [];
    gate = new GitRunGate();
    signedIn = true;
    offline = false;
    headRepo = { full_name: "team/project", default_branch: "trunk", fork: false };
    pull = undefined;
    beforeCompare = undefined;
    losePostReply = false;
    refusePost = false;
    const io = { execFile: (_cmd, args, _options, callback) => {
      calls.push(args);
      const stdin = new PassThrough();
      const succeed = (data: unknown) => callback(null, JSON.stringify(data), "");
      // Older gh fails with JSON-looking stdout, including for unavailable flags and HTTP failures.
      const fail = (message: string) => callback(Object.assign(new Error(message), { code: 1 }), JSON.stringify({ message }), "");
      if (args[0] === "auth") queueMicrotask(() => fail("unknown flag: --json"));
      else if (args[1] === "user") {
        queueMicrotask(() => signedIn ? callback(null, "fixture\n", "") : fail("Bad credentials"));
      } else {
        expect(args.slice(0, 3)).toEqual(["api", "--hostname", "github.com"]);
        const endpoint = args[3];
        if (args.includes("POST")) {
          let body = "";
          stdin.on("data", chunk => { body += chunk; });
          stdin.on("end", () => {
            posts.push(JSON.parse(body));
            if (refusePost) return fail("Forbidden");
            setPull("open", true);
            if (losePostReply) return fail("Network disconnected");
            succeed(pull);
          });
        } else queueMicrotask(() => {
          if (offline) return fail("Network disconnected");
          if (endpoint === `repos/${headRepo.full_name}`) return succeed(headRepo);
          if (endpoint.includes("/git/ref/heads/")) {
            return succeed({ ref: "refs/heads/" + endpoint.split("/git/ref/heads/")[1], sha: headSha });
          }
          if (endpoint.includes("/pulls?")) {
            return succeed(pull && endpoint.includes(`&state=${pull.state}`) ? [pull] : []);
          }
          if (endpoint.endsWith("/pulls/7")) return succeed({ merged_at: pull?.merged_at });
          if (endpoint.includes("/compare/")) {
            beforeCompare?.();
            return succeed({ base: baseSha });
          }
          fail("Unexpected endpoint");
        });
      }
      return { stdin };
    } } as GithubAuthIo;
    service = new ChangesPullRequests({
      api: (args, input) => githubPullRequestApi(args, input, io, {}),
      connected: async () => (await readGithubAuthState(io, {})).connected,
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  afterAll(() => rmSync(seed, { recursive: true, force: true }));

  it("uses remote HEAD instead of a branch name convention and caches the result", async () => {
    const snapshot = await readGitStatus(root);
    expect(snapshot.ok && snapshot.snapshot.head).toBe(target.expectedHead);
    expect(await service.read(root, target)).toEqual({ ok: true, pullRequest: { kind: "create", destination } });
    const count = calls.length;
    await service.read(root, target);
    expect(calls).toHaveLength(count);
    expect(calls.some(args => args[0] === "auth")).toBe(false);
    git("checkout", "trunk");
    git("branch", "--set-upstream-to=origin/trunk");
    const defaultTarget = { expectedBranch: "trunk", expectedHead: baseSha };
    expect(await service.read(root, defaultTarget)).toEqual({ ok: true, pullRequest: { kind: "none" } });
    expect(calls).toHaveLength(count);
  });

  it.each([
    ["open", true, undefined, "Draft"],
    ["open", false, undefined, "Open"],
    ["closed", false, "2026-01-01", "Merged"],
    ["closed", false, undefined, "Closed"],
  ] as const)("shows %s PR state %s for this branch and commit", async (state, draft, merged, label) => {
    setPull(state, draft, merged);
    expect(await service.read(root, target)).toEqual(view(label));
  });

  it("offers a new draft when the only closed PR was for another commit", async () => {
    setPull("closed", false, undefined, baseSha);
    expect(await service.read(root, target)).toEqual({ ok: true, pullRequest: { kind: "create", destination } });
  });

  it("finds a branch published without an upstream when Git knows a single matching remote ref", async () => {
    git("branch", "--unset-upstream");
    expect(await service.read(root, target)).toEqual({ ok: true, pullRequest: { kind: "create", destination } });
  });

  it.each(["no sign-in", "offline", "another host"])("offers a composer handoff for %s", async mode => {
    if (mode === "no sign-in") signedIn = false;
    if (mode === "offline") offline = true;
    if (mode === "another host") git("remote", "set-url", "origin", "https://git.example.invalid/team/project.git");
    expect(await service.read(root, target)).toMatchObject({ ok: true, pullRequest: { kind: "ask" } });
    expect(posts).toHaveLength(0);
  });

  it("uses the verified parent for a fork, with the branch qualified by its owner", async () => {
    headRepo = { full_name: "contributor/project", default_branch: "trunk", fork: true,
      parent: { full_name: "team/project", default_branch: "stable" } };
    git("remote", "set-url", "origin", "git@github.com:contributor/project.git");
    git("remote", "add", "upstream", "https://github.com/team/project.git");
    expect(await service.create(root, target, gate, () => true)).toEqual(view("Draft"));
    expect(posts).toEqual([{
      base: "stable", head: "contributor:main", head_repo: "project", draft: true,
      title: "Show the next action", body: "- Show the next action\n- Document the new flow",
    }]);
  });

  it("asks the agent when the fork's default target is ambiguous", async () => {
    headRepo = { ...headRepo, fork: true, parent: { full_name: "other/project", default_branch: "stable" } };
    expect(await service.create(root, target, gate, () => true)).toMatchObject({ ok: true, pullRequest: { kind: "ask" } });
    expect(posts).toHaveLength(0);
  });

  it("refuses a stale branch just before creation", async () => {
    beforeCompare = () => git("checkout", "trunk");
    expect(await service.create(root, target, gate, () => true)).toMatchObject({ ok: false, reason: expect.stringContaining("trunk") });
    expect(gate.isBusy(root)).toBe(false);
    expect(posts).toHaveLength(0);
  });

  it.each(["headRepo", "headBranch", "baseRepo", "baseBranch"] as const)("refuses a changed %s at the same local branch and SHA", async field => {
    if (field === "headRepo") {
      git("remote", "set-url", "origin", "https://github.com/mirror/project.git");
      headRepo = { ...headRepo, full_name: "mirror/project" };
    } else if (field === "headBranch") {
      git("update-ref", "refs/remotes/origin/other", seedHead);
      git("branch", "--set-upstream-to=origin/other");
    } else if (field === "baseRepo") {
      git("remote", "add", "upstream", "https://github.com/parent/project.git");
      headRepo = { ...headRepo, fork: true, parent: { full_name: "parent/project", default_branch: "trunk" } };
    } else {
      headRepo = { ...headRepo, default_branch: "stable" };
    }
    expect(await service.create(root, { ...target, expectedDestination: destination }, gate, () => true))
      .toEqual({ ok: false, reason: "Review Changes and try again because the pull request destination changed." });
    expect(posts).toHaveLength(0);
    expect(gate.isBusy(root)).toBe(false);
  });

  it("creates when the returned destination still matches", async () => {
    const offer = await service.read(root, target);
    if (!offer.ok || offer.pullRequest.kind !== "create") throw new Error("Missing Create offer");
    expect(await service.create(root, { ...target, expectedDestination: offer.pullRequest.destination }, gate, () => true))
      .toEqual(view("Draft"));
    expect(posts).toHaveLength(1);
  });

  it("refuses a new local commit, even if the branch name is still the same", async () => {
    git("commit", "--allow-empty", "-m", "New commit");
    expect(await service.create(root, target, gate, () => true)).toMatchObject({ ok: false, reason: expect.stringContaining("commit changed") });
    expect(posts).toHaveLength(0);
  });

  it("requires a clean, pushed branch and confirms the live remote ref", async () => {
    writeFileSync(join(root, "dirty.txt"), "A local edit");
    expect(await service.create(root, target, gate, () => true)).toMatchObject({ ok: false });
    rmSync(join(root, "dirty.txt"));
    headSha = baseSha;
    expect(await service.create(root, target, gate, () => true)).toMatchObject({ ok: false });
    expect(posts).toHaveLength(0);
  });

  it("reconciles an accepted POST with a lost reply across two presses and a reconnect", async () => {
    losePostReply = true;
    const desktop = service.create(root, target, gate, () => true);
    const phone = service.create(root, target, gate, () => true);
    expect(await Promise.all([desktop, phone])).toEqual([view("Draft"), view("Draft")]);
    expect(await service.read(root, target)).toEqual(view("Draft"));
    expect(await service.create(root, target, gate, () => true)).toEqual(view("Draft"));
    expect(posts).toHaveLength(1);
    expect(gate.isBusy(root)).toBe(false);
  });

  it("returns an actionable failure and releases the gate for a later explicit press", async () => {
    refusePost = true;
    expect(await service.create(root, target, gate, () => true)).toMatchObject({ ok: false, reason: expect.stringContaining("Try again") });
    expect(gate.isBusy(root)).toBe(false);
    refusePost = false;
    expect(await service.create(root, target, gate, () => true)).toEqual(view("Draft"));
    expect(posts).toHaveLength(2);
  });
});

it("validates the PR target at both entrances and gives writes the push tier", () => {
  const request = { type: "gitCreatePullRequest", requestId: "file-1", cwd: "/work/project",
    expectedBranch: "feature/one", expectedHead: "a".repeat(40) } as const;
  expect(parseRemoteWebviewMsg(request)).toEqual(request);
  expect(parseWebviewMsg(request)).toEqual(request);
  const bound = { ...request, expectedDestination: {
    headRepo: "fork/repo", headBranch: "feature/one", baseRepo: "owner/repo", baseBranch: "main",
  } };
  expect(parseRemoteWebviewMsg(bound)).toEqual(bound);
  expect(parseWebviewMsg(bound)).toEqual(bound);
  expect(parseWebviewMsg({ ...bound, expectedDestination: { ...bound.expectedDestination, baseBranch: "bad\n" } })).toBeNull();
  expect(parseRemoteWebviewMsg({ ...request, expectedBranch: "feature\n" })).toBeNull();
  expect(parseWebviewMsg({ ...request, expectedHead: "HEAD" })).toBeNull();
  expect(allowRemoteRepoTarget(request, () => false)).toBe(false);
  expect(allowFromRemote(request.type, "read-only")).toBe(false);
  expect(allowFromRemote(request.type, "propose")).toBe(false);
  expect(allowFromRemote(request.type, "full")).toBe(true);
  expect(allowFromRemote("gitPullRequestStatus", "read-only")).toBe(true);
});
