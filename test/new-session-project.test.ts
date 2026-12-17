import { expect, it, vi } from "vitest";
import { GrokSidebar } from "../src/sidebar";
import { RemoteClientState } from "../src/remote-client-state";
import { Session } from "../src/session";

it("selects the requested project and starts New without opening its newest conversation", async () => {
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  sidebar.focused = new Session();
  sidebar.remoteClients = new RemoteClientState("/alpha");
  sidebar.remoteClients.ready("view");
  sidebar.remoteVoice = new Map();
  sidebar.localRepoCatalogEntries = () => [{ cwd: "/beta", available: true }];
  sidebar.parkRemoteSession = vi.fn();
  sidebar.sendRemoteRepoCatalog = vi.fn();
  sidebar.buildSessionsList = vi.fn(() => ({ type: "sessions", entries: [{ id: "newest", cwd: "/beta", updatedAt: 1 }] }));
  sidebar.pool = new Set();
  sidebar.continuationMeta = () => undefined;
  sidebar.openRemoteSession = vi.fn(async () => {});
  sidebar.newRemoteSession = vi.fn(async () => expect(sidebar.remoteClients.cwd("view")).toBe("/beta"));
  await sidebar.onMessage({ type: "selectRepo", cwd: "/beta", newSession: true, draftId: "draft" }, "remote", "view");
  expect(sidebar.newRemoteSession).toHaveBeenCalledOnce();
  expect(sidebar.openRemoteSession).not.toHaveBeenCalled();
  expect(sidebar.buildSessionsList).not.toHaveBeenCalled();
});

it("confirms a palette agent switch on the desk before switching", async () => {
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  const session = new Session();
  session.hasHistory = true;
  session.client = { availableModels: [{ modelId: "grok-build" }], currentModelId: "grok-build" } as any;
  sidebar.modelsForSession = () => [{ modelId: "opus", name: "Opus", provider: "claude" }];
  sidebar.switchModel = vi.fn(async () => {});
  sidebar.host = {
    showQuickPick: vi.fn(async items => items[0]),
    showWarningMessage: vi.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce("Continue"),
  };
  await sidebar.pickModel(session);
  expect(sidebar.host.showWarningMessage).toHaveBeenCalledWith(
    expect.stringMatching(/Continue with[\s\S]*read-only/), { modal: true }, "Continue");
  expect(sidebar.switchModel).not.toHaveBeenCalled();
  await sidebar.pickModel(session);
  expect(sidebar.switchModel).toHaveBeenCalledOnce();
  expect(sidebar.switchModel).toHaveBeenCalledWith("opus", session, undefined, "claude");
});
