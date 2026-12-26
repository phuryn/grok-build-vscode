import { githubPullRequestApi, readGithubAuthState } from "./github-auth";
import { GitRunGate, gitChangesRoot, runGit } from "./git-run";
import {
  GITHUB_REPO_NAME, GIT_STATUS_ARGS, isGitObjectId, parseGitStatusPorcelain2,
  type PullRequestDestination, type PullRequestTarget,
} from "./git-status";

export type PullRequestState =
  | { kind: "none" | "ask"; notice?: string }
  | { kind: "create"; destination?: PullRequestDestination }
  | { kind: "view"; state: "Draft" | "Open" | "Merged" | "Closed"; url: string };

export type PullRequestResult =
  | { ok: true; pullRequest: PullRequestState }
  | { ok: false; reason: string };

type Repo = { full_name: string; default_branch: string };
type HeadRepo = Repo & { fork: boolean; parent?: Repo };
type Destination = { base: Repo; head: Repo; branch: string };
type Pull = {
  number: number; state: "open" | "closed"; draft: boolean; merged_at?: string | null;
  head: { ref: string; sha: string; repo: { full_name: string } | null };
};
type Inspection = { result: PullRequestResult; destination?: Destination };

const NONE = { ok: true, pullRequest: { kind: "none" } } as const;
const DESTINATION_CHANGED = "Review Changes and try again because the pull request destination changed.";
const GITHUB_UNAVAILABLE = "Try again when GitHub is reachable.";
const PUSH_FIRST = "Update your branch and push it before opening a pull request.";
const READ_TTL = 60_000;
const CACHE_LIMIT = 128;

function ask(notice?: string): PullRequestResult {
  return { ok: true, pullRequest: { kind: "ask", notice } };
}

function refuse(reason: string): PullRequestResult {
  return { ok: false, reason };
}

function repoFromUrl(url: string): string | undefined {
  const match = /^(?:(?:https|ssh):\/\/(?:[^/@\s]+@)?github\.com\/|ssh:\/\/git@ssh\.github\.com:443\/|git@github\.com:)([^\s]+)$/i.exec(url);
  const repo = match?.[1].replace(/\/$/, "").replace(/\.git$/i, "");
  return repo && GITHUB_REPO_NAME.test(repo) ? repo : undefined;
}

function isRepo(repo: Repo | undefined): repo is Repo {
  return !!repo && typeof repo.full_name === "string" && GITHUB_REPO_NAME.test(repo.full_name)
    && typeof repo.default_branch === "string" && !!repo.default_branch;
}

function sameRepo(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function offeredDestination({ base, head, branch }: Destination): PullRequestDestination {
  return { headRepo: head.full_name, headBranch: branch, baseRepo: base.full_name, baseBranch: base.default_branch };
}

function destinationMatches(expected: PullRequestDestination, actual: Destination): boolean {
  return sameRepo(expected.headRepo, actual.head.full_name) && expected.headBranch === actual.branch
    && sameRepo(expected.baseRepo, actual.base.full_name) && expected.baseBranch === actual.base.default_branch;
}

function pathRef(ref: string): string {
  return ref.split("/").map(encodeURIComponent).join("/");
}

function toView(pull: Pull, base: Repo): PullRequestResult {
  return {
    ok: true,
    pullRequest: {
      kind: "view",
      state: pull.state === "open" ? (pull.draft ? "Draft" : "Open") : (pull.merged_at ? "Merged" : "Closed"),
      url: `https://github.com/${base.full_name}/pull/${pull.number}`,
    },
  };
}

async function checkoutRef(root: string, target: PullRequestTarget): Promise<ReturnType<typeof parseGitStatusPorcelain2> | string> {
  const status = await runGit(root, GIT_STATUS_ARGS);
  if (!status.ok) return "Refresh Changes to check the current branch and try again.";
  const parsed = parseGitStatusPorcelain2(status.stdout);
  if (parsed.headers.branch !== target.expectedBranch) {
    return parsed.headers.branch
      ? `The checked-out branch is now ${parsed.headers.branch}, so review Changes and try again.`
      : "Check out a branch before opening a pull request.";
  }
  if (parsed.headers.head !== target.expectedHead) return "Review Changes and try again because the current commit changed.";
  return parsed;
}

async function publishedBranch(root: string, target: PullRequestTarget, upstream: string | null) {
  if (upstream) {
    const ref = `refs/heads/${target.expectedBranch}`;
    const tracking = await runGit(root, [
      "for-each-ref", "--format=%(refname)%00%(upstream:remotename)%00%(upstream:remoteref)", "--", ref,
    ]);
    const [, remote, remoteRef] = tracking.stdout.split(/\r?\n/).map(line => line.split("\0"))
      .find(fields => fields[0] === ref) ?? [];
    if (tracking.ok && remote && remote !== "." && remoteRef?.startsWith("refs/heads/")) {
      return { remote, branch: remoteRef.slice("refs/heads/".length) };
    }
    return;
  }
  // A push without -u can still be reflected in exactly one remote-tracking ref.
  const suffix = `/${target.expectedBranch}`;
  const prefix = "refs/remotes/";
  const listed = await runGit(root, [
    "for-each-ref", "--format=%(refname)%00%(objectname)%00%(symref)", "--", `${prefix}*${suffix}`,
  ]);
  if (!listed.ok) return;
  const candidates = listed.stdout.split(/\r?\n/).map(line => line.split("\0"))
    .filter(([ref, sha, symbolic]) => !symbolic && sha === target.expectedHead
      && ref.startsWith(prefix) && ref.endsWith(suffix));
  if (candidates.length === 1) {
    const remote = candidates[0][0].slice(prefix.length, -suffix.length);
    if (remote) return { remote, branch: target.expectedBranch };
  }
}

interface PullRequestIo {
  api: typeof githubPullRequestApi;
  connected: () => Promise<boolean>;
}

export class ChangesPullRequests {
  private readonly cache = new Map<string, { expires: number; result: Promise<PullRequestResult> }>();
  private readonly creating = new Map<string, { expectation?: string; result: Promise<PullRequestResult> }>();

  constructor(private readonly io: PullRequestIo = {
    api: githubPullRequestApi,
    connected: async () => (await readGithubAuthState(undefined, { ...process.env, GH_HOST: "github.com" })).connected,
  }) {}

  private remember(key: string, result: Promise<PullRequestResult>): Promise<PullRequestResult> {
    this.cache.delete(key);
    this.cache.set(key, { expires: Date.now() + READ_TTL, result });
    if (this.cache.size > CACHE_LIMIT) this.cache.delete(this.cache.keys().next().value!);
    return result;
  }

  read(project: string, target: PullRequestTarget): Promise<PullRequestResult> {
    const root = gitChangesRoot(project);
    const key = JSON.stringify([root, target.expectedBranch, target.expectedHead]);
    const pending = this.creating.get(key)?.result;
    if (pending) return pending;
    const cached = this.cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.result;
    const { expectedBranch, expectedHead } = target;
    return this.remember(key, this.inspect(root, { expectedBranch, expectedHead }).then(found => found.result));
  }

  create(
    project: string, target: PullRequestTarget, gate: GitRunGate, stillCurrent: () => boolean,
  ): Promise<PullRequestResult> {
    const root = gitChangesRoot(project);
    const key = JSON.stringify([root, target.expectedBranch, target.expectedHead]);
    const pending = this.creating.get(key);
    const expectation = JSON.stringify(target.expectedDestination && [
      target.expectedDestination.headRepo.toLowerCase(), target.expectedDestination.headBranch,
      target.expectedDestination.baseRepo.toLowerCase(), target.expectedDestination.baseBranch,
    ]);
    if (pending && pending.expectation === expectation) return pending.result;
    if (!gate.tryAcquire(root)) return Promise.resolve(refuse("Wait for the current Git action to finish and try again."));
    const result = this.createDraft(root, target, stillCurrent).then(answer => {
      if (answer.ok) this.remember(key, Promise.resolve(answer));
      else this.cache.delete(key);
      return answer;
    }).finally(() => {
      this.creating.delete(key);
      gate.release(root);
    });
    this.creating.set(key, { expectation, result });
    return result;
  }

  private async inspect(root: string, target: PullRequestTarget): Promise<Inspection> {
    const checked = await checkoutRef(root, target);
    if (typeof checked === "string") return { result: refuse(checked) };
    if (checked.files.length || checked.headers.ahead !== 0) return { result: NONE };
    const published = await publishedBranch(root, target, checked.headers.upstream);
    if (!published) return { result: NONE };
    const { remote, branch } = published;
    const [remoteUrl, symbolicHead] = await Promise.all([
      runGit(root, ["remote", "get-url", "--", remote]),
      runGit(root, ["symbolic-ref", "--quiet", `refs/remotes/${remote}/HEAD`]),
    ]);
    if (!remoteUrl.ok) return { result: NONE };
    const remotePrefix = `refs/remotes/${remote}/`;
    const knownDefault = symbolicHead.ok && symbolicHead.stdout.trim().startsWith(remotePrefix)
      ? symbolicHead.stdout.trim().slice(remotePrefix.length) : "";
    if (knownDefault && (knownDefault === target.expectedBranch || knownDefault === branch)) return { result: NONE };
    const headName = repoFromUrl(remoteUrl.stdout.trim());
    // For another host or a failed sign-in, a locally advertised remote HEAD
    // is sufficient to offer the composer handoff.
    let defaultBranch = knownDefault;
    const fallback = async (notice?: string) => {
      if (!defaultBranch && /^(?:https?:\/\/|ssh:\/\/|git@)/i.test(remoteUrl.stdout.trim())) {
        const advertised = await runGit(root, ["ls-remote", "--symref", "--", remote, "HEAD"], {
          timeoutMs: 6_000, env: { ...process.env, GIT_ALLOW_PROTOCOL: "http:https:ssh" },
        });
        if (advertised.ok) defaultBranch = /^ref: refs\/heads\/(.+)\tHEAD\r?$/m.exec(advertised.stdout)?.[1] ?? "";
      }
      return defaultBranch && defaultBranch !== branch && defaultBranch !== target.expectedBranch ? ask(notice) : NONE;
    };
    if (!headName) return { result: await fallback() };
    try {
      if (!await this.io.connected()) return { result: await fallback("Connect GitHub in Settings to create pull requests here.") };
      const head = await this.io.api([`repos/${headName}`]) as HeadRepo;
      if (!isRepo(head) || typeof head.fork !== "boolean") return { result: await fallback(GITHUB_UNAVAILABLE) };
      if (head.default_branch === target.expectedBranch || head.default_branch === branch) return { result: NONE };
      defaultBranch = head.default_branch;
      const base = await this.baseRepo(root, head, target.expectedBranch);
      if (!base) return { result: ask("Ask the agent to check which upstream repository should receive the pull request.") };
      const destination = { base, head, branch };
      if (target.expectedDestination && !destinationMatches(target.expectedDestination, destination)) {
        return { result: refuse(DESTINATION_CHANGED) };
      }
      const existing = await this.findPull(destination, target.expectedHead);
      if (existing) return { result: existing };
      if (await this.remoteHead(destination) !== target.expectedHead) {
        return { result: { ok: true, pullRequest: { kind: "none", notice: PUSH_FIRST } } };
      }
      return { result: { ok: true, pullRequest: { kind: "create", destination: offeredDestination(destination) } }, destination };
    } catch {
      return { result: await fallback(GITHUB_UNAVAILABLE) };
    }
  }

  private async baseRepo(root: string, head: HeadRepo, branch: string): Promise<Repo | undefined> {
    const [defaults, mergeBase] = await Promise.all([
      runGit(root, ["config", "--get-regexp", "^remote\\..*\\.gh-resolved$"]),
      runGit(root, ["config", "--get", `branch.${branch}.gh-merge-base`]),
    ]);
    const base = head.fork ? head.parent : head;
    if (!isRepo(base) || (mergeBase.ok && mergeBase.stdout.trim() !== base.default_branch) || process.env.GH_REPO) return;
    const configured = defaults.stdout.trim().split(/\r?\n/).filter(Boolean);
    if (configured.length > 1) return;
    if (configured.length) {
      const match = /^remote\.(.+)\.gh-resolved\s+(\S+)$/.exec(configured[0]);
      if (!match) return;
      if (match[2] !== "base") return sameRepo(match[2], base.full_name) ? base : undefined;
      const url = await runGit(root, ["remote", "get-url", "--", match[1]]);
      return sameRepo(repoFromUrl(url.stdout.trim()) || "", base.full_name) ? base : undefined;
    }
    if (!head.fork) return base;
    const upstream = await runGit(root, ["remote", "get-url", "--", "upstream"]);
    return upstream.ok && sameRepo(repoFromUrl(upstream.stdout.trim()) || "", base.full_name) ? base : undefined;
  }

  private async findPull({ base, head, branch }: Destination, sha: string): Promise<PullRequestResult | undefined> {
    const query = `repos/${base.full_name}/pulls?per_page=100&head=${encodeURIComponent(head.full_name.split("/")[0] + ":" + branch)}`;
    const fields = "map({number,state,draft,head:{ref:.head.ref,sha:.head.sha,repo:{full_name:.head.repo.full_name}}})";
    const matches = (pull: Pull) => Number.isSafeInteger(pull?.number) && pull.number > 0
      && pull.head?.ref === branch && sameRepo(pull.head.repo?.full_name || "", head.full_name);
    const [open, closed] = await Promise.all([
      this.io.api([query + "&state=open", "--jq", fields]),
      this.io.api([query + "&state=closed", "--jq", fields]),
    ]);
    if (!Array.isArray(open) || !Array.isArray(closed)) throw new Error("Invalid pull request list.");
    const active = (open as Pull[]).find(pull => pull.state === "open" && matches(pull));
    if (active) return toView(active, base);
    const previous = (closed as Pull[]).find(pull => pull.state === "closed" && matches(pull) && pull.head.sha === sha);
    if (!previous) return;
    const detail = await this.io.api([`repos/${base.full_name}/pulls/${previous.number}`, "--jq", "{merged_at}"]) as Pick<Pull, "merged_at">;
    return toView({ ...previous, merged_at: detail.merged_at }, base);
  }

  private async remoteHead({ head, branch }: Destination): Promise<string | undefined> {
    const data = await this.io.api([`repos/${head.full_name}/git/ref/heads/${pathRef(branch)}`, "--jq", "{ref,sha:.object.sha}"]) as { ref: string; sha: string };
    return data.ref === `refs/heads/${branch}` && isGitObjectId(data.sha) ? data.sha : undefined;
  }

  private async createDraft(root: string, target: PullRequestTarget, stillCurrent: () => boolean): Promise<PullRequestResult> {
    try {
      const { result, destination } = await this.inspect(root, target);
      if (!destination) {
        if (target.expectedDestination && result.ok && result.pullRequest.kind !== "view"
          && (result.pullRequest.kind !== "none" || !result.pullRequest.notice)) return refuse(DESTINATION_CHANGED);
        if (!result.ok || result.pullRequest.kind === "view" || result.pullRequest.kind === "ask") return result;
        return refuse("Review the current branch in Changes before opening a pull request.");
      }
      const { base, head, branch } = destination;
      const crossRepo = !sameRepo(base.full_name, head.full_name);
      const owner = head.full_name.split("/")[0];
      const compareHead = crossRepo ? `${owner}:${target.expectedHead}` : target.expectedHead;
      const comparison = await this.io.api([
        `repos/${base.full_name}/compare/${encodeURIComponent(base.default_branch)}...${encodeURIComponent(compareHead)}?per_page=1`,
        "--jq", "{base:.merge_base_commit.sha}",
      ]) as { base: string };
      if (!isGitObjectId(comparison.base)) return refuse("Check the branch history and try opening the pull request again.");
      const log = await runGit(root, ["log", "--format=%s", "--max-count=25", `${comparison.base}..${target.expectedHead}`, "--"]);
      const subjects = log.stdout.trim().split(/\r?\n/).filter(Boolean);
      if (!log.ok || !subjects.length) return refuse("Check the branch history for commits to include in the pull request.");
      if (await this.remoteHead(destination) !== target.expectedHead) return refuse(PUSH_FIRST);
      // Check after all network reads, immediately before the single POST.
      const checked = await checkoutRef(root, target);
      if (typeof checked === "string") return refuse(checked);
      if (!stillCurrent() || checked.files.length || checked.headers.ahead !== 0) {
        return refuse("Review the current branch in Changes before opening a pull request.");
      }
      const payload = {
        base: base.default_branch,
        head: crossRepo ? `${owner}:${branch}` : branch,
        ...(crossRepo ? { head_repo: head.full_name.split("/")[1] } : {}),
        draft: true,
        title: Array.from(subjects[0]).slice(0, 256).join(""),
        body: subjects.map(subject => "- " + subject.slice(0, 500)).join("\n"),
      };
      try {
        const pull = await this.io.api([`repos/${base.full_name}/pulls`, "--jq", "{number,state,draft}"], payload) as Pull;
        if (Number.isSafeInteger(pull.number) && pull.number > 0 && pull.state === "open") return toView(pull, base);
      } catch {
        // A failed response may follow a successful POST. Only reconcile by
        // reading, and let GitHub enforce one open PR per head/base pair.
      }
      return await this.findPull(destination, target.expectedHead)
        ?? refuse("Try again to check whether GitHub opened the pull request.");
    } catch {
      return refuse("Check your GitHub connection and try opening the pull request again.");
    }
  }
}

export const changesPullRequests = new ChangesPullRequests();
