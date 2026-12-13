import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";
import { CLOUD_ENVIRONMENT_ENV, parseRemoteWebviewMsg } from "../src/remote-frames";
import { RemoteClientState } from "../src/remote-client-state";
import { ProjectImportOffers } from "../src/project-import-offer";
import type { ProjectImportDecisions, ProjectImportProvider, ProjectImportScan } from "../src/project-import";
import type { HostMsg } from "../src/protocol";
import { allowFromRemote, INBOUND_DISPOSITION, OUTBOUND_DISPOSITION, transformHostMsgForRemote, type MediaInlineDeps } from "../src/remote-policy";
import { filterAuthorizedOutbound } from "../src/remote-uplink";
import { normalizeRepoPath } from "../src/sessions";
import { GrokSidebar } from "../src/sidebar";
import { pathsEqual } from "../src/worktree";

type Message = Extract<HostMsg, { type: "projectImportOffer" }>;
const NOW = new Date(2026, 5, 10, 12).getTime();
const alpha = path.resolve("fixture-projects", "alpha");
const beta = path.resolve("fixture-projects", "beta");
const gamma = path.resolve("fixture-projects", "gamma");
const unissuedId = "934508e5-a21a-4783-a5fa-256edb739614";
const activity = (project: string, last = NOW - 2_000, provider: ProjectImportProvider = "claude"): ProjectImportScan["activity"][number] =>
  ({ cwd: project, project, last, provider });

function harness(initialActivity = [activity(alpha), activity(beta)]) {
  const state = {
    result: { activity: initialActivity, excluded: {} },
    decisions: { firstRunDecided: false, decidedAt: {} } as ProjectImportDecisions,
    providers: ["grok", "claude"] as ProjectImportProvider[],
  };
  const open: string[] = [];
  const messages: Message[] = [];
  const scan = vi.fn(async () => state.result);
  const verifyRoot = vi.fn(async (_cwd: string) => true);
  const addFolder = vi.fn(async (cwd: string) => { open.push(cwd); });
  const controller = new ProjectImportOffers({
    now: Date.now, scan,
    openFolders: () => open,
    listableProviders: () => state.providers,
    readDecisions: () => state.decisions,
    writeDecisions: async (value) => { state.decisions = value; },
    post: (msg, local) => { if (local) messages.push(structuredClone(msg)); },
    verifyRoot, addFolder,
    reportError: vi.fn(),
  });
  return { controller, open, state, scan, verifyRoot, addFolder, messages, current: () => messages.at(-1)?.offer };
}

describe("desktop project import offers", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it("defers the first scan, reuses the cache on view reload, and stops its timer on disposal", async () => {
    const h = harness();
    h.controller.viewReady(false);
    expect(h.scan).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(h.scan).toHaveBeenCalledTimes(1);
    expect(h.messages).toEqual([]);
    h.controller.viewReady(true);
    const first = h.current()!;
    expect(first).toMatchObject({ mode: "first", reviewing: false });
    h.controller.viewReady(true);
    expect(h.scan).toHaveBeenCalledTimes(1);
    expect(h.current()?.id).toBe(first.id);
    await h.controller.handle({ type: "openProjectImport", offerId: unissuedId });
    expect(h.current()?.reviewing).toBe(false);
    await h.controller.handle({ type: "openProjectImport", offerId: first.id });
    h.controller.viewReady(true);
    expect(h.current()).toMatchObject({ id: first.id, reviewing: true });
    await vi.advanceTimersByTimeAsync(180_000);
    expect(h.scan).toHaveBeenCalledTimes(2);
    h.controller.dispose();
    await vi.advanceTimersByTimeAsync(180_000);
    expect(h.scan).toHaveBeenCalledTimes(2);
  });

  it("requires a reviewed offer and uses its snapshot across a background refresh", async () => {
    const h = harness();
    h.controller.viewReady(true);
    await vi.advanceTimersByTimeAsync(1_000);
    const first = h.current()!;
    const checked = first.projects[0];
    const add = { type: "addImportedProjects", offerId: first.id, projectIds: [checked.id] } as const;
    await h.controller.handle({ ...add, projectIds: [...add.projectIds] });
    expect(h.addFolder).not.toHaveBeenCalled();
    await h.controller.handle({ type: "openProjectImport", offerId: first.id });
    expect(h.current()?.reviewing).toBe(true);
    await h.controller.handle({ ...add, projectIds: ["not-issued"] });
    expect(h.addFolder).not.toHaveBeenCalled();
    h.state.result = { activity: [...h.state.result.activity, activity(gamma)], excluded: {} };
    await vi.advanceTimersByTimeAsync(180_000);
    expect(h.current()?.id).toBe(first.id);
    await h.controller.handle({ ...add, projectIds: [checked.id, checked.id] });
    expect(h.verifyRoot).toHaveBeenCalledOnce();
    expect(h.addFolder).toHaveBeenCalledOnce();
    expect(h.addFolder).toHaveBeenCalledWith(checked.path, true);
    expect(h.state.decisions.firstRunDecided).toBe(true);
    expect(Object.keys(h.state.decisions.decidedAt).sort()).toEqual([alpha, beta].map((cwd) => normalizeRepoPath(cwd)).sort());
    expect(h.current()).toMatchObject({ mode: "later", projects: [expect.objectContaining({ path: gamma })] });
    await h.controller.handle({ ...add, projectIds: [checked.id] });
    expect(h.addFolder).toHaveBeenCalledTimes(1);
    h.controller.dispose();
  });

  it("makes remote decisions on an empty rail without starting a chat", async () => {
    const h = harness();
    h.controller.viewReady(true);
    await vi.advanceTimersByTimeAsync(1_000);
    const first = h.current()!;
    await h.controller.handle({ type: "openProjectImport", offerId: first.id }, "remote");
    expect(h.current()).toMatchObject({ id: first.id, reviewing: true });
    await h.controller.handle({ type: "cancelProjectImport", offerId: first.id }, "remote");
    expect(h.current()).toMatchObject({ id: first.id, reviewing: false });
    expect(h.state.decisions.decidedAt).toEqual({});

    await h.controller.handle({ type: "openProjectImport", offerId: first.id });
    const add = { type: "addImportedProjects", offerId: first.id, projectIds: [first.projects[0].id] } as const;
    await h.controller.handle({ ...add, projectIds: [...add.projectIds, unissuedId] }, "remote");
    expect(h.state.decisions.decidedAt).toEqual({});
    const chosen = { ...add, projectIds: [...add.projectIds] };
    await Promise.all([h.controller.handle(chosen, "remote"), h.controller.handle(chosen)]);
    expect(h.verifyRoot).toHaveBeenCalledOnce();
    expect(h.addFolder.mock.calls).toEqual([[first.projects[0].path, false]]);
    expect(h.current()).toBeNull();
    expect(h.scan).toHaveBeenCalledOnce();
    h.controller.dispose();
  });

  it("shares remote dismissal and later activity with the desktop view", async () => {
    const h = harness();
    h.controller.viewReady(true);
    await vi.advanceTimersByTimeAsync(1_000);
    const first = h.current()!;
    await h.controller.handle({ type: "openProjectImport", offerId: unissuedId }, "remote");
    expect(h.current()?.reviewing).toBe(false);
    await h.controller.handle({ type: "openProjectImport", offerId: first.id }, "remote");
    await h.controller.handle({ type: "dismissProjectImport", offerId: first.id }, "remote");
    expect(h.current()).toBeNull();
    expect(h.messages.at(-1)?.recent?.count).toBe(2);
    h.state.result.activity.push(activity(alpha, Date.now() + 1_000));
    await vi.advanceTimersByTimeAsync(180_000);
    expect(h.current()).toMatchObject({ mode: "later", projects: [expect.objectContaining({ path: alpha })] });
    h.controller.dispose();
  });

  it("records dismissals and removals and offers only activity after the decision", async () => {
    const h = harness();
    h.open.push(beta);
    h.controller.viewReady(true);
    await vi.advanceTimersByTimeAsync(1_000);
    const first = h.current()!;
    expect(first.projects.map(({ path }) => path)).toEqual([alpha]);
    await h.controller.handle({ type: "openProjectImport", offerId: first.id });
    await h.controller.handle({ type: "dismissProjectImport", offerId: first.id });
    expect(h.addFolder).not.toHaveBeenCalled();
    expect(h.current()).toBeNull();
    expect(h.messages.at(-1)).toMatchObject({ recent: { count: 1 } });
    h.open.pop();
    await h.controller.removed(beta);
    expect(h.current()).toBeNull();
    h.state.result.activity.push(activity(beta, NOW + 3_000), activity(alpha, NOW + 2_000));
    await vi.advanceTimersByTimeAsync(180_000);
    expect(h.current()).toMatchObject({ mode: "later", projects: [beta, alpha].map((path) =>
      expect.objectContaining({ chats: 1, path })) });
    h.controller.dispose();
  });

  it("releases the frozen offer on cancel and publishes later refreshes", async () => {
    const h = harness();
    h.state.decisions.firstRunDecided = true;
    h.controller.viewReady(true);
    await vi.advanceTimersByTimeAsync(1_000);
    const initial = h.current()!;
    await h.controller.handle({ type: "openProjectImport", offerId: initial.id });
    h.state.result.activity.push(activity(gamma));
    await vi.advanceTimersByTimeAsync(180_000);
    expect(h.current()).toMatchObject({ id: initial.id, reviewing: true, projects: initial.projects });

    await h.controller.handle({ type: "cancelProjectImport", offerId: initial.id });
    expect(h.current()).toMatchObject({ reviewing: false, projects: expect.arrayContaining([expect.objectContaining({ path: gamma })]) });
    expect(h.state.decisions.decidedAt).toEqual({});
    h.state.result.activity.pop();
    await vi.advanceTimersByTimeAsync(180_000);
    expect(h.current()?.projects.map(({ path }) => path)).toEqual([alpha, beta]);
    h.controller.dispose();
  });

  it("remembers a closed welcome card across reconnects without skipping its projects", async () => {
    const h = harness();
    h.controller.viewReady(true);
    await vi.advanceTimersByTimeAsync(1_000);
    const initial = h.current()!;
    await h.controller.handle({ type: "openProjectImport", offerId: initial.id });
    await h.controller.handle({ type: "cancelProjectImport", offerId: initial.id, firstRunCard: true });
    expect(h.state.decisions).toEqual({ firstRunDecided: false, firstRunCardClosed: true, decidedAt: {} });
    h.controller.viewReady(true);
    expect(h.current()).toMatchObject({ mode: "first", firstRunCardClosed: true, reviewing: false });
    expect(h.current()?.projects.map(({ path }) => path)).toEqual([alpha, beta]);
    h.controller.dispose();
  });

  it("uses the cached scan to review skipped projects and registers only the chosen root", async () => {
    const h = harness();
    h.state.decisions = {
      firstRunDecided: true, decidedAt: { [normalizeRepoPath(alpha)]: NOW, [normalizeRepoPath(beta)]: NOW },
    };
    h.controller.viewReady(true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(h.current()).toBeNull();
    const summary = h.messages.at(-1)?.recent;
    expect(summary).toEqual({ id: expect.any(String), count: 2 });
    await h.controller.handle({ type: "openProjectImport", offerId: summary!.id });
    const recent = h.messages.at(-1)?.recent;
    expect(recent?.projects?.map(({ path }) => path)).toEqual([alpha, beta]);
    const chosen = recent!.projects![1];
    await h.controller.handle({ type: "cancelProjectImport", offerId: recent!.id });
    expect(h.messages.at(-1)?.recent).toEqual(summary);
    await h.controller.handle({ type: "addImportedProjects", offerId: recent!.id, projectIds: [chosen.id] });
    expect(h.addFolder).not.toHaveBeenCalled();
    await h.controller.handle({ type: "openProjectImport", offerId: summary!.id });
    const reopened = h.messages.at(-1)?.recent;
    await h.controller.handle({ type: "addImportedProjects", offerId: reopened!.id, projectIds: [reopened!.projects![1].id] });
    expect(h.verifyRoot.mock.calls).toEqual([[beta]]);
    expect(h.addFolder.mock.calls).toEqual([[beta, true]]);
    expect(h.state.decisions.decidedAt[normalizeRepoPath(alpha)]).toBe(NOW);
    expect(h.messages.at(-1)?.recent).toMatchObject({ count: 1 });
    expect(h.scan).toHaveBeenCalledOnce();
    h.controller.dispose();
  });

  it("counts and ranks only listable providers, including in an open review", async () => {
    const grokLast = NOW - 86_400_000;
    const h = harness([activity(alpha, grokLast, "grok"), activity(alpha), activity(beta)]);
    h.state.providers = ["grok"];
    h.controller.viewReady(true);
    await vi.advanceTimersByTimeAsync(1_000);
    const first = h.current()!;
    expect(first.projects).toEqual([
      expect.objectContaining({ path: alpha, chats: 1, days: 1, last: grokLast, byProvider: { grok: 1 } }),
    ]);

    h.state.providers.push("claude");
    h.controller.providersChanged();
    const connected = h.current()!;
    expect(connected.projects).toEqual([
      expect.objectContaining({ path: alpha, chats: 2, days: 2, last: NOW - 2_000, byProvider: { grok: 1, claude: 1 } }),
      expect.objectContaining({ path: beta, chats: 1, byProvider: { claude: 1 } }),
    ]);

    await h.controller.handle({ type: "openProjectImport", offerId: connected.id });
    h.state.providers = ["grok"];
    h.controller.providersChanged();
    expect(h.current()).toMatchObject({ reviewing: false, projects: first.projects.map(({ id: _id, ...row }) =>
      expect.objectContaining(row)) });
    await h.controller.handle({ type: "addImportedProjects", offerId: connected.id,
      projectIds: [connected.projects[1].id] });
    expect(h.addFolder).not.toHaveBeenCalled();
    expect(h.state.decisions.firstRunDecided).toBe(false);
    expect(h.scan).toHaveBeenCalledOnce();
    h.controller.dispose();
  });

  it("offers a newly connected provider's cached work in later mode and retracts it on disconnect", async () => {
    const h = harness([activity(alpha, NOW - 2_000, "grok"), activity(beta)]);
    h.state.providers = ["grok"];
    h.controller.viewReady(true);
    await vi.advanceTimersByTimeAsync(1_000);
    const { id } = h.current()!;
    await h.controller.handle({ type: "openProjectImport", offerId: id });
    await h.controller.handle({ type: "dismissProjectImport", offerId: id });
    expect(h.current()).toBeNull();
    expect(Object.keys(h.state.decisions.decidedAt)).toEqual([normalizeRepoPath(alpha)]);

    h.state.providers.push("claude");
    h.controller.providersChanged();
    expect(h.current()).toMatchObject({ mode: "later", projects: [
      expect.objectContaining({ path: beta, chats: 1, byProvider: { claude: 1 } }),
    ] });
    h.state.providers = ["grok"];
    h.controller.providersChanged();
    expect(h.current()).toBeNull();
    expect(h.scan).toHaveBeenCalledOnce();
    h.controller.dispose();
  });

  it("skips a root that failed verification and a folder added while the card was open", async () => {
    const h = harness();
    h.controller.viewReady(true);
    await vi.advanceTimersByTimeAsync(1_000);
    const first = h.current()!;
    await h.controller.handle({ type: "openProjectImport", offerId: first.id });
    h.open.push(beta);
    h.verifyRoot.mockImplementation(async (cwd) => cwd !== alpha);
    await h.controller.handle({ type: "addImportedProjects", offerId: first.id,
      projectIds: first.projects.map(({ id }) => id) });
    expect(h.verifyRoot).toHaveBeenCalledWith(alpha);
    expect(h.addFolder).not.toHaveBeenCalled();
    expect(h.current()).toBeNull();
    h.controller.dispose();
  });
});

it("uses the adapter history roster and refreshes the cached offer when provider state changes", () => {
  const sidebar = Object.create(GrokSidebar.prototype);
  sidebar.host = { canSwitchWorkspaceFolder: true, getConfiguration: vi.fn() };
  sidebar.providerStateMessage = () => ({ type: "providerState" });
  sidebar.post = vi.fn();
  sidebar.postMuseVoiceAvailability = vi.fn();
  sidebar.connectedProviders = () => ["claude", "muse"];
  sidebar.hasProviderConsent = (provider: string) => provider === "agy";
  expect(sidebar.adapterHistoryProviders()).toEqual(expect.arrayContaining(["claude", "muse", "agy"]));
  const controller = sidebar.projectImportController();
  expect(controller.host.listableProviders()).toEqual(["grok", "claude", "agy"]);
  const refresh = vi.spyOn(controller, "providersChanged");
  sidebar.postProviderState();
  expect(refresh).toHaveBeenCalledOnce();
});

it("routes imported folder adds through the desktop catalog path without switching sessions", async () => {
  const sidebar = Object.create(GrokSidebar.prototype);
  sidebar.authEpoch = 0;
  sidebar.openWorkspaceFolders = () => [alpha];
  sidebar.host = {
    canSwitchWorkspaceFolder: true,
    addWorkspaceFolder: vi.fn(() => true),
    getConfiguration: vi.fn(),
  };
  sidebar.postRepoCatalog = vi.fn();
  sidebar.switchLocalWorkspaceFolder = vi.fn();
  sidebar.startSession = vi.fn();
  await sidebar.projectImportController().host.addFolder(beta, false);
  expect(sidebar.host.addWorkspaceFolder).toHaveBeenCalledWith(beta, false);
  expect(sidebar.authEpoch).toBe(1);
  expect(sidebar.postRepoCatalog).toHaveBeenCalledOnce();
  expect(sidebar.switchLocalWorkspaceFolder).not.toHaveBeenCalled();
  expect(sidebar.startSession).not.toHaveBeenCalled();
});

it("admits only the main desktop and a current subscribed linked client", async () => {
  const sidebar = Object.create(GrokSidebar.prototype);
  sidebar.host = { canSwitchWorkspaceFolder: false, appendLine: vi.fn() };
  sidebar.remoteClients = new RemoteClientState(() => alpha);
  sidebar.remoteClients.ready("linked");
  sidebar.remoteClients.ready("project-link");
  sidebar.remoteClients.ready("conversation-link");
  sidebar.uplink = { hasProjectImport: (id: string) => id === "linked" };
  expect(sidebar.projectImportController()).toBeUndefined();
  sidebar.projectImport = { handle: vi.fn() };
  const request = { type: "dismissProjectImport", offerId: "f1b3daab-70d4-48b2-b935-6a1e2b00e2f1" };
  sidebar.handleRemoteMessage("linked", request);
  expect(sidebar.projectImport.handle).not.toHaveBeenCalled();
  sidebar.host.canSwitchWorkspaceFolder = true;
  vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "1");
  try {
    expect(sidebar.projectImportController()).toBeUndefined();
    sidebar.handleRemoteMessage("linked", request);
    expect(sidebar.projectImport.handle).not.toHaveBeenCalled();
  } finally { vi.unstubAllEnvs(); }
  sidebar.handleRemoteMessage("project-link", request);
  sidebar.handleRemoteMessage("conversation-link", request);
  await sidebar.onAdmittedMessage(request, "local", undefined, {});
  expect(sidebar.projectImport.handle).not.toHaveBeenCalled();
  sidebar.handleRemoteMessage("linked", request);
  expect(sidebar.projectImport.handle).toHaveBeenCalledWith(request, "remote");
  await sidebar.onAdmittedMessage(request, "local");
  expect(sidebar.projectImport.handle).toHaveBeenCalledWith(request);
});

it("validates import actions and admits only the full desktop tier", () => {
  const offerId = "f1b3daab-70d4-48b2-b935-6a1e2b00e2f1";
  const projectIds = ["07202bb7-b42d-4ed8-b577-7a2c854df99d"];
  const messages = [
    { type: "openProjectImport", offerId },
    { type: "addImportedProjects", offerId, projectIds },
    { type: "dismissProjectImport", offerId },
    { type: "cancelProjectImport", offerId },
    { type: "cancelProjectImport", offerId, firstRunCard: true },
  ] as const;
  for (const msg of messages) {
    expect(parseWebviewMsg(msg)).toEqual(msg);
    expect(parseWebviewMsg({ ...msg, cwd: alpha })).toBeNull();
    expect(parseWebviewMsg({ ...msg, offerId: alpha })).toBeNull();
    if ("firstRunCard" in msg) {
      expect(parseRemoteWebviewMsg(msg)).toBeNull();
    } else {
      expect(parseRemoteWebviewMsg(msg)).toEqual(msg);
    }
    expect(parseRemoteWebviewMsg({ ...msg, cwd: alpha })).toBeNull();
    expect(parseRemoteWebviewMsg({ ...msg, offerId: alpha })).toBeNull();
    expect(INBOUND_DISPOSITION[msg.type]).toBe("full");
    for (const tier of ["read-only", "propose", "full"] as const) {
      expect(allowFromRemote(msg.type, tier)).toBe(tier === "full");
      expect(allowFromRemote(msg.type, tier, { isCloud: true })).toBe(false);
    }
  }
  expect(parseWebviewMsg({ type: "addImportedProjects", offerId, projectIds: [alpha] })).toBeNull();
  expect(parseRemoteWebviewMsg({ type: "addImportedProjects", offerId, projectIds: [alpha] })).toBeNull();
  expect(parseWebviewMsg({ type: "addImportedProjects", offerId, projectIds: [] })).toBeNull();
  expect(parseWebviewMsg({ type: "cancelProjectImport", offerId, firstRunCard: false })).toBeNull();
});

it("sends the recent list and count only to a subscribed unscoped link when the rail offer is empty", () => {
  const frame: Message = { type: "projectImportOffer", offer: null, recent: {
    id: "recent", count: 1, projects: [
      { id: "choice", path: alpha, name: "Alpha", chats: 2, days: 1, last: NOW, byProvider: { claude: 2 } },
    ],
  } };
  expect(OUTBOUND_DISPOSITION[frame.type]).toBe("mirror");
  expect(transformHostMsgForRemote(frame, {} as MediaInlineDeps)).toEqual(frame);
  expect(filterAuthorizedOutbound([frame], [], beta, pathsEqual)).toEqual([]);
  expect(filterAuthorizedOutbound([frame], [], undefined, pathsEqual)).toEqual([]);
  expect(filterAuthorizedOutbound([frame], [], undefined, pathsEqual, true)).toEqual([frame]);
});

it("keeps the offer off live relay and reconnect delivery even if the folder is authorized", () => {
  const frame: Message = { type: "projectImportOffer", offer: {
    id: "offer", mode: "first", reviewing: false, projects: [
      { id: "choice", path: alpha, name: "Alpha", chats: 2, days: 1, last: NOW, byProvider: { claude: 2 } },
    ],
  } };
  expect(filterAuthorizedOutbound([frame], [alpha], alpha, pathsEqual, true)).toEqual([]);
  expect(filterAuthorizedOutbound([{ type: "historyBatch", messages: [frame] }], [alpha], alpha, pathsEqual, true)).toEqual([]);
});
