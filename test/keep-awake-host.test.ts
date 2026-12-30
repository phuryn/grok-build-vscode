import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_WORK_AWAKE_MS } from "../src/keep-awake";
import { Session } from "../src/session";
import { GrokSidebar } from "../src/sidebar";

function host() {
  const session = new Session();
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  let command = false;
  let reply = false;
  session.client = { hasRunningBackgroundCommand: () => command, hasPendingBackgroundReply: () => reply } as any;
  sidebar.pool = new Set([session]);
  sidebar.deviceLoginWork = new Set();
  sidebar.terminalManager = { anyRunning: () => false };
  sidebar.host = { getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }), appendLine: vi.fn() };
  sidebar.keepAwake = { start: vi.fn(), stop: vi.fn() };
  const awake = () => {
    sidebar.keepAwake.start.mockClear();
    sidebar.keepAwake.stop.mockClear();
    sidebar.refreshKeepAwake();
    expect(sidebar.host.appendLine).not.toHaveBeenCalled();
    return sidebar.keepAwake.start.mock.calls.length === 1 && !sidebar.keepAwake.stop.mock.calls.length;
  };
  return { session, sidebar, awake, runCommand: (on: boolean) => { command = on; }, oweReply: (on: boolean) => { reply = on; } };
}

describe("an unlinked computer whose turn has ended", () => {
  it("may sleep when nothing is left running", () => {
    expect(host().awake()).toBe(false);
  });

  it("stays awake while a workflow runs, and may sleep once it completes", () => {
    const { session, awake } = host();
    const frame = (done: boolean) => ({ type: "runProgress", update: { kind: "workflow", id: "w1", title: "Research", done } }) as any;
    session.buffer.push(frame(false));
    session.lastActiveAt = Date.now();
    expect(awake()).toBe(true);
    // Paused and never resumed.
    session.lastActiveAt = Date.now() - BACKGROUND_WORK_AWAKE_MS;
    expect(awake()).toBe(false);
    session.lastActiveAt = Date.now();
    session.buffer.push(frame(true));
    expect(awake()).toBe(false);
  });

  it("stays awake for a background command, but not for one forgotten for eight hours", () => {
    const { session, awake, runCommand } = host();
    runCommand(true);
    session.lastActiveAt = Date.now();
    expect(awake()).toBe(true);
    session.lastActiveAt = Date.now() - BACKGROUND_WORK_AWAKE_MS;
    expect(awake()).toBe(false);
  });

  it("stays awake until the reply a finished command starts has come", () => {
    const { session, awake, oweReply } = host();
    session.lastActiveAt = Date.now();
    oweReply(true);
    expect(awake()).toBe(true);
    oweReply(false);
    expect(awake()).toBe(false);
  });

  it("takes the lock when a workflow reports itself after the turn has ended", () => {
    const { session, sidebar } = host();
    session.lastActiveAt = Date.now();
    sidebar.remoteClients = { clientsForActiveValue: () => [] };
    sidebar.editorChats = new Map();
    sidebar.focused = undefined;
    try { sidebar.emit(session, { type: "runProgress", update: { kind: "workflow", id: "w1", title: "Research", done: false } }); }
    catch { /* the surfaces after the buffer are not under test */ }
    expect(sidebar.keepAwake.start).toHaveBeenCalled();
    // Finishing does not let go at once: the agent's final answer is still to come.
    try { sidebar.emit(session, { type: "runProgress", update: { kind: "workflow", id: "w1", title: "Research", done: true } }); }
    catch { /* as above */ }
    expect(sidebar.keepAwake.stop).not.toHaveBeenCalled();
  });

  it("does not hold a rented cloud machine for the same work", () => {
    const { session, sidebar, awake, runCommand } = host();
    runCommand(true);
    session.lastActiveAt = Date.now();
    sidebar.uplink = { setWorking: vi.fn() };
    awake();
    expect(sidebar.uplink.setWorking).toHaveBeenCalledWith(false);
  });
});
