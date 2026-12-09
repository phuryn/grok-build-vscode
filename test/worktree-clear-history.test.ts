import { afterEach, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

// Records where each delete client starts and what it deletes.
const clients: { cwd: string; deleted: string[] }[] = [];
vi.mock("../src/acp", async (original) => ({
  ...(await original<typeof import("../src/acp")>()),
  AcpClient: class {
    record: { cwd: string; deleted: string[] };
    constructor(opts: { cwd: string }) { this.record = { cwd: opts.cwd, deleted: [] }; clients.push(this.record); }
    async start() {}
    async deleteSession(id: string) { this.record.deleted.push(id); }
    async dispose() {}
  },
}));

import { GrokSidebar } from "../src/sidebar";
import { projectProviderKey } from "../src/provider-ui";

afterEach(() => { vi.unstubAllEnvs(); clients.length = 0; });

// A managed worktree's conversation may be open in that worktree's own VS Code
// window, which the project window cannot see: Clear all leaves those rows.
it("clears only the project folder's own Codex conversations, never a worktree folder's", async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "wt-clear-"));
  try {
    vi.stubEnv("GROK_HOME", temp);
    const cwd = path.join(temp, "repo");
    const checkout = path.join(temp, "worktrees", "abc", "repo");
    const row = (id: string, at: string) => ({ id, provider: "codex", cwd: at, displayName: id, updatedAt: Date.now() });
    const host: any = Object.create(GrokSidebar.prototype);
    host.pool = new Set(); host.focused = undefined;
    host.state = { get: (_: string, fallback: unknown) => fallback, update: vi.fn(async () => {}) };
    host.host = { appendLine: vi.fn(), showErrorMessage: vi.fn() };
    host.localRepoCatalogEntries = () => [{ cwd }];
    host.sessionCwdsForRepo = () => [cwd, checkout];
    host.sessionHasLiveOwner = () => false; host.reservedSessionIds = () => [];
    host.connectedProviders = () => ["codex"]; host.hasProviderConsent = () => true;
    host.locateProvider = () => "codex"; host.createProviderBackend = () => ({});
    host.providerRunSignal = () => new AbortController().signal;
    host.codexSessionCache = new Map([
      [projectProviderKey(cwd), [row("in-project", cwd)]],
      [projectProviderKey(checkout), [row("in-worktree", checkout)]],
    ]);
    host.claudeSessionCache = new Map(); host.sessionCache = new Map();
    for (const method of ["reportRequester", "disposeSession", "refreshAdapterHistory", "postSessionsList", "sendLocalRepoSessionsPreview", "refreshRemoteRepoPreview", "removeUploadsForSessions", "removePlanReviews"]) {
      host[method] = vi.fn();
    }
    await host.clearAllSessions(cwd, "local");
    expect(clients).toEqual([{ cwd, deleted: ["in-project"] }]);
    expect(host.codexSessionCache.get(projectProviderKey(checkout))).toHaveLength(1);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
