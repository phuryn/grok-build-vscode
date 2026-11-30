// A send whose agent does not start hands its text back on every surface.
//
// The composer clears on Send. When the agent then fails to come up (a declined
// trust dialog, a missing CLI), the host used to hand the text back only to an
// editor tab or an Antigravity chat, so the sidebar's message was lost; with the
// sidebar now painting its send at once, it would also have stayed on screen as
// if sent. `onPreflightFailure` is the hand-back (`restoreComposer`).
import { describe, expect, it, vi } from "vitest";
import { GrokSidebar } from "../src/sidebar";
import { Session } from "../src/session";

function noClientSidebar(provider: "grok" | "claude" = "grok") {
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  const session = new Session();
  session.provider = provider;
  session.activeSessionId = "own-session";
  sidebar.focused = session;
  sidebar.host = { appendLine: vi.fn() };
  sidebar.emit = vi.fn();
  sidebar.withCloudHostWork = (work: () => Promise<void>) => work();
  sidebar.continuationMeta = () => undefined;
  sidebar.pickerFor = () => undefined;
  sidebar.waitForSessionStart = vi.fn();
  sidebar.ensureClient = vi.fn(async () => undefined);
  return { sidebar, session };
}

describe("a send whose agent does not start", () => {
  it.each(["grok", "claude"] as const)("hands the sidebar's %s text back to the composer", async (provider) => {
    const { sidebar, session } = noClientSidebar(provider);
    const handBack = vi.fn();
    await sidebar.handleSend("keep going", false, session, "local", undefined, undefined, undefined, undefined, handBack, false);
    expect(sidebar.ensureClient).toHaveBeenCalledTimes(1);
    expect(handBack).toHaveBeenCalledTimes(1);
    expect(sidebar.emit).not.toHaveBeenCalledWith(session, expect.objectContaining({ type: "userMessage" }));
  });
});
