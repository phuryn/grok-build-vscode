import { describe, expect, it, vi } from "vitest";
import { GrokSidebar } from "../src/sidebar";
import { Session } from "../src/session";
import { parseRemoteWebviewMsg } from "../src/remote-frames";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";
import type { WebviewMsg } from "../src/protocol";

const pickerCommitId = "picker-commit-test-token";

describe("picker commit acknowledgment", () => {
  it.each([
    { type: "setModel", modelId: "new", provider: "codex", pickerCommitId },
    { type: "setEffort", level: "", pickerCommitId },
  ] satisfies WebviewMsg[])("preserves the token across both message validators ($type)", msg => {
    expect(parseRemoteWebviewMsg(msg)).toEqual(msg);
    expect(parseWebviewMsg(msg)).toEqual(msg);
  });

  it.each(["setModel", "setEffort"] as const)("replies only after %s has completed, with the resulting mode catalog", async type => {
    const host = Object.create(GrokSidebar.prototype) as any;
    const session = new Session();
    session.provider = "grok";
    session.client = { currentModelId: "old", sessionId: "old" } as any;
    host.focused = session;
    host.workspaceRoot = () => "/repo";
    host.postLocal = vi.fn();
    host.providerForRequestedModel = () => session.provider;
    let finish!: () => void;
    const changed = new Promise<void>(resolve => { finish = resolve; });
    const operation = vi.fn(async () => {
      await changed;
      if (type === "setModel") session.provider = "codex";
      session.client = { sessionId: "new", currentModelId: "new" } as any;
      session.autoApprove = true;
      session.planModeAvailable = true;
    });
    host.switchModel = operation;
    host.applyEffort = operation;
    const msg = type === "setModel" ? { type, modelId: "new", provider: "codex", pickerCommitId } : { type, level: "", pickerCommitId };
    const pending = host.onMessage(msg, "local");
    expect(operation).toHaveBeenCalledOnce();
    expect(host.postLocal).not.toHaveBeenCalled();
    finish();
    await pending;
    expect(host.postLocal).toHaveBeenCalledOnce();
    expect(host.postLocal).toHaveBeenCalledWith(expect.objectContaining({
      type: "modeChanged", pickerCommitId, provider: session.provider,
      modelId: "new", modeId: "yolo", modes: expect.arrayContaining(["plan"]),
    }));
  });

  it("acknowledges the linked requester's resulting session even when the session object changed", async () => {
    const host = Object.create(GrokSidebar.prototype) as any;
    const old = new Session();
    old.provider = "claude";
    old.client = { currentModelId: "old", sessionId: "old" } as any;
    const next = new Session();
    next.provider = "codex";
    next.client = { currentModelId: "new", sessionId: "new" } as any;
    next.planActive = true;
    host.focused = old;
    host.postLocal = vi.fn();
    host.sendRemoteClient = vi.fn();
    let active = old;
    host.remoteClients = {
      active: () => active, cwd: () => "/repo",
      tabToken: () => "tab-token", clientForTabToken: () => "reconnected-tab",
    };
    host.switchModel = vi.fn(async () => { active = next; });
    await host.onMessage({ type: "setModel", modelId: "new", provider: "codex", pickerCommitId }, "remote", "old-tab");
    expect(host.sendRemoteClient).toHaveBeenCalledOnce();
    expect(host.sendRemoteClient).toHaveBeenCalledWith("reconnected-tab", expect.objectContaining({
      type: "modeChanged", pickerCommitId, provider: "codex", modelId: "new", modeId: "plan",
    }));
    expect(host.postLocal).not.toHaveBeenCalled();
  });
});
