import { beforeEach, describe, expect, it, vi } from "vitest";
import { GrokSidebar } from "../src/sidebar";

const gh = vi.hoisted(() => ({ read: vi.fn(), list: vi.fn() }));
vi.mock("../src/github-auth", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/github-auth")>();
  return { ...real, readGithubAuthState: gh.read, listGithubRepositories: gh.list };
});

const CONNECTED = { connected: true, login: "phuryn", envTokenInForce: false, error: false, cliPresent: true };
const BROKEN = { connected: false, login: "", envTokenInForce: false, error: true, cliPresent: true };

function host(cached: unknown) {
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  sidebar.githubConnection = cached;
  sidebar.post = vi.fn();
  sidebar.postGithubState = vi.fn();
  return sidebar;
}
const repoFrames = (h: any) => h.post.mock.calls.map((c: any[]) => c[0]).filter((m: any) => m.type === "githubRepos");

beforeEach(() => { gh.read.mockReset(); gh.list.mockReset(); });

describe("listing GitHub repositories for the clone form", () => {
  it("re-reads GitHub and says it needs reconnecting when a saved sign-in stopped working", async () => {
    // The state read earlier still said connected; the listing failed, and the
    // form showed an empty list with no reason (owner, 2026-12-06).
    const h = host(CONNECTED);
    gh.list.mockResolvedValue({ repos: [], truncated: false, error: "HTTP 401: Bad credentials" });
    gh.read.mockResolvedValue(BROKEN);
    await h.listGithubRepos();
    expect(gh.read).toHaveBeenCalledOnce();
    expect(h.postGithubState).toHaveBeenCalled();
    expect(repoFrames(h)).toEqual([{ type: "githubRepos", repos: [], error: expect.stringContaining("GitHub needs reconnecting") }]);
  });

  it("passes a listing error through when GitHub itself is still connected", async () => {
    const h = host(CONNECTED);
    gh.list.mockResolvedValue({ repos: [], truncated: false, error: "error connecting to api.github.com" });
    gh.read.mockResolvedValue(CONNECTED);
    await h.listGithubRepos();
    expect(repoFrames(h)).toEqual([{ type: "githubRepos", repos: [], error: "error connecting to api.github.com" }]);
  });

  it("lists without an extra GitHub check when the listing works", async () => {
    const h = host(CONNECTED);
    gh.list.mockResolvedValue({ repos: [{ nameWithOwner: "phuryn/x" }], truncated: false });
    await h.listGithubRepos();
    expect(gh.read).not.toHaveBeenCalled();
    expect(repoFrames(h)).toEqual([{ type: "githubRepos", repos: [{ nameWithOwner: "phuryn/x" }] }]);
  });

  it("re-checks a cached disconnected state before answering with an empty list", async () => {
    const h = host(BROKEN);
    gh.read.mockResolvedValue(CONNECTED);
    gh.list.mockResolvedValue({ repos: [{ nameWithOwner: "phuryn/x" }], truncated: false });
    await h.listGithubRepos();
    expect(repoFrames(h)).toEqual([{ type: "githubRepos", repos: [{ nameWithOwner: "phuryn/x" }] }]);
  });
});
