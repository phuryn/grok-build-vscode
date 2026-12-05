/**
 * Legacy Grok worktree wire helpers and pathname safeguards.
 */
import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CLONE_WORKTREE_SOURCE_MARKER,
  cloneWorktreeSourceMatches,
  filterWorktreesForSourceRepo,
  mergeWorktreeRefresh,
  parseGitWorktreeListPorcelain,
  worktreePathAuthorizedForRepo,
  worktreeStatusIsForCreate,
  worktreeStatusVerdict,
  type WorktreeRecord,
} from "../src/worktree";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function rec(partial: Partial<WorktreeRecord> & { path: string; sourceRepo?: string }): WorktreeRecord {
  return {
    id: partial.id ?? partial.path,
    path: partial.path,
    sourceRepo: partial.sourceRepo ?? "",
    repoName: partial.repoName ?? "r",
    kind: partial.kind ?? "session",
    creationMode: partial.creationMode ?? "linked",
    gitRef: partial.gitRef ?? "HEAD",
    headCommit: partial.headCommit ?? "",
    status: partial.status ?? "alive",
    label: partial.label ?? "l",
    userProvidedLabel: partial.userProvidedLabel ?? false,
  };
}

describe("worktreePathAuthorizedForRepo", () => {
  const source = "/repos/app";
  const listed = ["/repos/app", "/home/u/.grok/worktrees/app/feat"];

  it("accepts a path that appears in the authoritative list for the repo", () => {
    expect(
      worktreePathAuthorizedForRepo({
        worktreePath: "/home/u/.grok/worktrees/app/feat",
        sourceRepo: source,
        listedWorktreePaths: listed,
        claimedSourceGitRoot: source,
        sourceGitRoot: source,
      }),
    ).toBe(true);
  });

  it("refuses a path not in the worktree list (compromised ACP create)", () => {
    expect(
      worktreePathAuthorizedForRepo({
        worktreePath: "/evil/outside",
        sourceRepo: source,
        listedWorktreePaths: listed,
        claimedSourceGitRoot: source,
      }),
    ).toBe(false);
  });

  it("refuses when claimed sourceGitRoot does not match the requested repo", () => {
    expect(
      worktreePathAuthorizedForRepo({
        worktreePath: "/home/u/.grok/worktrees/app/feat",
        sourceRepo: source,
        listedWorktreePaths: listed,
        claimedSourceGitRoot: "/evil/other-repo",
        sourceGitRoot: source,
      }),
    ).toBe(false);
  });

  it("refuses the main checkout path as a 'created' worktree", () => {
    expect(
      worktreePathAuthorizedForRepo({
        worktreePath: source,
        sourceRepo: source,
        listedWorktreePaths: listed,
      }),
    ).toBe(false);
  });
});

describe("filterWorktreesForSourceRepo / mergeWorktreeRefresh", () => {
  it("drops records without sourceRepo or with the wrong source", () => {
    const refreshed = [
      rec({ path: "/wt/good", sourceRepo: "/repos/app" }),
      rec({ path: "/wt/evil", sourceRepo: "/repos/other" }),
      rec({ path: "/wt/orphan" }), // no sourceRepo
    ];
    const kept = filterWorktreesForSourceRepo(refreshed, "/repos/app");
    expect(kept.map((r) => r.path)).toEqual(["/wt/good"]);
  });

  it("mergeWorktreeRefresh does not inject unattributed rows into the cache", () => {
    const current: WorktreeRecord[] = [
      rec({ path: "/wt/old", sourceRepo: "/repos/app" }),
    ];
    const merged = mergeWorktreeRefresh(current, "/repos/app", [
      rec({ path: "/wt/new", sourceRepo: "/repos/app" }),
      rec({ path: "/evil", sourceRepo: "" }),
      rec({ path: "/other", sourceRepo: "/repos/other" }),
    ]);
    expect(merged.map((r) => r.path).sort()).toEqual(["/wt/new"].sort());
  });
});

describe("parseGitWorktreeListPorcelain", () => {
  it("extracts worktree paths from porcelain output", () => {
    const stdout = [
      "worktree /repos/app",
      "HEAD abc",
      "branch refs/heads/main",
      "",
      "worktree /home/u/.grok/worktrees/app/feat",
      "HEAD def",
      "detached",
      "",
    ].join("\n");
    expect(parseGitWorktreeListPorcelain(stdout)).toEqual([
      "/repos/app",
      "/home/u/.grok/worktrees/app/feat",
    ]);
  });
});


/**
 * Clone-mode worktrees.
 *
 * Not every "worktree" the CLI produces is a `git worktree add`. For some repos
 * it makes a standalone clone — its `.git` is a real directory with its own
 * object store — and the source repo's `git worktree list` will never mention
 * it. The owner hit exactly that: the checkout was created, refused as "not in
 * git worktree list", and left on disk; the retry that "worked" only passed
 * because the ACP list was trusted on its own, and what it waved through was an
 * empty directory that grok then exited 1 inside.
 *
 * So the provenance marker the CLI writes is the second form of proof — read
 * from local disk by us, never taken from the agent.
 */
describe("worktree status correlation (the real decision, not its source text)", () => {
  const WT = "/home/u/.grok/worktrees/app/feat";
  const OTHER = "/home/u/.grok/worktrees/app/other";

  it("accepts a terminal event naming our worktree", () => {
    expect(
      worktreeStatusIsForCreate(
        { worktreePath: WT },
        { target: WT, soleCreateInFlight: false },
      ),
    ).toBe(true);
  });

  it("rejects a terminal event naming a DIFFERENT worktree", () => {
    // The bug this closes: one create's completion released another's wait,
    // and that flow then started in a checkout still being copied.
    expect(
      worktreeStatusIsForCreate(
        { worktreePath: OTHER },
        { target: WT, soleCreateInFlight: true },
      ),
    ).toBe(false);
  });

  it("accepts a PATHLESS progress event only while ours is the sole create", () => {
    // Progress notifications carry no path at all, so attribution rests
    // entirely on there being one create it could belong to.
    expect(worktreeStatusIsForCreate({}, { target: WT, soleCreateInFlight: true })).toBe(true);
    expect(worktreeStatusIsForCreate({}, { target: WT, soleCreateInFlight: false })).toBe(false);
  });

  it("rejects a named event before the path is known", () => {
    // Events can arrive before the create RPC has answered; they are buffered
    // and replayed, never matched against nothing.
    expect(worktreeStatusIsForCreate({ worktreePath: WT }, { soleCreateInFlight: false })).toBe(
      false,
    );
  });

  it("reads only terminal statuses as an outcome", () => {
    expect(worktreeStatusVerdict({ status: "created" })).toBe("created");
    expect(worktreeStatusVerdict({ status: "done" })).toBe("created");
    expect(worktreeStatusVerdict({ status: "failed" })).toBe("failed");
    expect(worktreeStatusVerdict({ status: "error" })).toBe("failed");
    // Progress is what proves the CLI speaks the protocol, and must NOT settle
    // the wait — that distinction is what separates "old CLI" from "stalled".
    expect(worktreeStatusVerdict({ status: "progress" })).toBeUndefined();
    expect(worktreeStatusVerdict({})).toBeUndefined();
    expect(worktreeStatusVerdict(null)).toBeUndefined();
  });
});

describe("cloneWorktreeSourceMatches", () => {
  // The owner's real paths — note the lowercase drive letter in the marker the
  // CLI wrote against the uppercase one in the worktree path. Windows treats
  // them as the same place and so must this.
  const SOURCE = String.raw`c:\GitHub\accredia`;
  const WT = String.raw`C:\Users\Dell\.grok\worktrees\github-accredia\worktree-test`;
  const winJoin = (a: string, b: string) => `${a}\\${b.split("/").join("\\")}`;
  const reader = (contents: Record<string, string>) => (p: string) => {
    const hit = contents[p];
    if (hit === undefined) throw new Error("ENOENT: no such file");
    return hit;
  };
  const marker = (dir: string) => winJoin(dir, CLONE_WORKTREE_SOURCE_MARKER);
  const call = (opts: { source?: string; gitRoot?: string; contents?: Record<string, string> }) =>
    cloneWorktreeSourceMatches({
      worktreePath: WT,
      sourceRepo: opts.source ?? SOURCE,
      sourceGitRoot: opts.gitRoot,
      readMarker: reader(opts.contents ?? {}),
      joinPath: winJoin,
    });

  it("accepts a marker naming the source repo", () => {
    expect(call({ contents: { [marker(WT)]: `${SOURCE}\n` } })).toBe(true);
  });

  it("accepts a marker naming the git root when the project is a subfolder", () => {
    expect(
      call({
        source: String.raw`c:\GitHub\accredia\packages\app`,
        gitRoot: SOURCE,
        contents: { [marker(WT)]: SOURCE },
      }),
    ).toBe(true);
  });

  it("refuses a marker naming a DIFFERENT repo", () => {
    // The whole point: a path the agent claims is a worktree of this repo, but
    // whose own on-disk record says it came from somewhere else.
    expect(call({ contents: { [marker(WT)]: String.raw`c:\GitHub\some-other-repo` } })).toBe(false);
  });

  it("refuses when there is no marker at all", () => {
    // An empty directory the CLI left behind reads exactly like this.
    expect(call({})).toBe(false);
  });

  it("refuses an empty or self-referential marker", () => {
    expect(call({ contents: { [marker(WT)]: "   \n" } })).toBe(false);
    expect(call({ contents: { [marker(WT)]: WT } })).toBe(false);
  });
});

describe("legacy worktree removal safeguards", () => {
  it("self-removal is fenced by location AND one positive answer", () => {
    // The fallback for "Remove worktree failed: Internal error" is a recursive
    // delete, so the fence is worth pinning: grok's own root, never an open
    // folder or the source repo, and then either nothing-to-lose (gone or
    // empty) or a marker naming this repo.
    const src = fs.readFileSync(path.join(root, "src", "sidebar.ts"), "utf8");
    const start = src.indexOf("private canSelfRemoveWorktree");
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start, src.indexOf("\n  /**", start));
    expect(body).toContain('path.join(resolveGrokHome(), "worktrees")');
    expect(body).toContain("relativePathWithin");
    expect(body).toContain("openWorkspaceFolders");
    expect(body).toContain("cloneWorktreeBelongsTo");
    // An empty directory has nothing to lose, and it is the case that kept the
    // owner stuck: the CLI deletes the contents and THEN fails on the
    // bookkeeping, so by the time it reports the error there is no marker left
    // to prove anything with. Refusing there refuses to delete an empty folder
    // the user explicitly asked to delete.
    expect(body).toContain("readdirSync");
    expect(body).toContain("if (!contents.length) return undefined");
  });

  it("refusals carry a reason, and the reason reaches the user", () => {
    // "Remove worktree failed: Internal error" with nothing after it is what
    // this round cost. A refusal has to say what it refused on.
    const src = fs.readFileSync(path.join(root, "src", "sidebar.ts"), "utf8");
    const start = src.indexOf("private canSelfRemoveWorktree");
    const body = src.slice(start, src.indexOf("\n  /**", start));
    expect(body).toContain(": string | undefined {");
    expect(body).toContain("return `it is outside");
    const remove = src.slice(src.indexOf("async removeFocusedWorktree"));
    expect(remove.slice(0, remove.indexOf("this.worktreeCache = "))).toContain(
      "was left alone because",
    );
  });

  it("requires the clone to live under grok's own worktrees root", () => {
    // A marker is a FILE, so whoever proposed the path can write one. On its
    // own it proves the proposer touched that directory, not that we made it —
    // and accepting it ends with a grok process running there, the path
    // persisted on the session, and the path in the trusted-cwd set a linked
    // remote may target. Location has to come first, canonically, or a symlink
    // planted inside the root satisfies a textual prefix check.
    const src = fs.readFileSync(path.join(root, "src", "sidebar.ts"), "utf8");
    const start = src.indexOf("private cloneWorktreeBelongsTo");
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start, src.indexOf("\n  }", start));
    const fence = body.indexOf("isCanonicallyInsideRoot");
    const marker = body.indexOf("cloneWorktreeSourceMatches");
    expect(fence, "location fence must exist").toBeGreaterThan(-1);
    expect(marker, "and the marker check after it").toBeGreaterThan(fence);
    expect(body).toContain('path.join(resolveGrokHome(), "worktrees")');
  });

  it("a failed CLI update still counts as this extension version's one attempt", () => {
    // REVERSED DELIBERATELY (owner's call, PR #129). This used to assert the
    // opposite — a failed update must not count — because the likeliest failure
    // is transient: on Windows another grok.exe holds the binary's lock, which
    // is the state a worktree create leaves for a moment, and recording the
    // version anyway suppressed every retry for the rest of the release.
    //
    // That reasoning only holds for a LOCK, which fails instantly and costs
    // nothing to retry. It is false for a network that cannot reach x.ai: there
    // a no-op `grok update` costs ~68s rather than ~0.8s (measured by funkpopo
    // in mainland China), this call is awaited before the spawn with the
    // composer locked, and leaving the marker unwritten re-charged that wait to
    // session startup on EVERY new window, forever. One user paying a
    // permanent multi-minute startup stall is worse than another missing one
    // optional update until the next release.
    //
    // Losing the lock retry is the accepted cost. It is self-correcting: the
    // update is optional, the version floor and Plan gating still run against
    // whatever is installed, and the CLI's own autoUpdate catches it up.
    const src = fs.readFileSync(path.join(root, "src", "sidebar.ts"), "utf8");
    const start = src.indexOf("private async maybeUpdateCliOnUpgrade");
    const body = src.slice(start, src.indexOf("\n  }", src.indexOf("finally", start)));
    expect(body).not.toContain("updateFailed");
    expect(body).toContain("void this.state.update(CLI_UPDATE_VERSION_KEY, current);");
    // Unconditional: no flag, no branch guarding the write.
    expect(body.slice(body.indexOf("} finally {"))).not.toMatch(/if\s*\(/);
    // And the wait it can cost is bounded to something a person will sit through.
    expect(body).toContain("{ timeout: 20_000 }");
  });


});
