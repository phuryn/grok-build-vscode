import * as fs from "node:fs";
import * as path from "node:path";
import { webcrypto } from "node:crypto";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HostMsg } from "../src/protocol";
import { pathsEqual } from "../src/worktree";
import { REMOTE_PROTO_VERSION, type E2eAccept, type SealedHostMsg } from "../src/remote-frames";
import { createKeyPair, open, seal } from "../src/remote-e2e";
import { AgentMessageInbox } from "../src/agent-message-inbox";
import { AgentPeerMessaging } from "../src/agent-peer-messaging";
import { AgentSessionDirectory } from "../src/agent-session-directory";
import vectors from "./fixtures/e2e-v1-vectors.json";

const wsMock = vi.hoisted(() => {
  const sockets: any[] = [];
  class FakeWebSocket {
    static OPEN = 1;
    readyState = FakeWebSocket.OPEN;
    sent: string[] = [];
    handlers = new Map<string, Array<(...args: any[]) => void>>();
    constructor(public readonly url: string) { sockets.push(this); }
    on(event: string, fn: (...args: any[]) => void) {
      const list = this.handlers.get(event) ?? [];
      list.push(fn);
      this.handlers.set(event, list);
    }
    emit(event: string, ...args: any[]) {
      for (const fn of this.handlers.get(event) ?? []) fn(...args);
    }
    send(raw: string, done?: (error?: Error) => void) { this.sent.push(raw); done?.(); }
    close() {}
    terminate = vi.fn(() => this.emit("close", 1006));
  }
  return { FakeWebSocket, sockets };
});

vi.mock("ws", () => ({ default: wsMock.FakeWebSocket }));

import {
  filterAuthorizedOutbound,
  filterRecipientsOwningScope,
  RemoteUplink,
  WORKING_HEARTBEAT_MS,
  type RemoteUplinkAuth,
} from "../src/remote-uplink";

function openAuth(open: string[] = ["/work/open"]): RemoteUplinkAuth {
  return {
    authorizedCwds: () => open,
    scopeCwdForClient: () => open[0],
    sameCwd: pathsEqual,
  };
}

function makeUplink(overrides: Partial<ConstructorParameters<typeof RemoteUplink>[0]> = {}) {
  return new RemoteUplink({
    relayUrl: "ws://relay",
    token: "token",
    snapshot: () => [],
    auth: openAuth(),
    onClientMessage: () => {},
    log: () => {},
    ...overrides,
  });
}

describe("uplink deadlines", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    wsMock.sockets.length = 0;
    return () => { vi.useRealTimers(); };
  });

  it.each(["opening", "admission"])("bounds %s even if the relay pings before self", phase => {
    const uplink = makeUplink();
    uplink.start();
    const [ws] = wsMock.sockets;
    vi.advanceTimersByTime(20_000);
    if (phase === "admission") {
      ws.emit("open");
      ws.emit("ping");
      ws.emit("message", '{"t":"clients","count":0}');
    }
    vi.advanceTimersByTime(11_000);
    expect(ws.terminate).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1_000);
    expect(wsMock.sockets).toHaveLength(2);
    uplink.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("waits for the first ping on each admission and drains queued traffic before timing out", () => {
    const uplink = makeUplink();
    uplink.start();
    const [ws] = wsMock.sockets;
    ws.emit("open");
    ws.emit("message", '{"t":"self","deviceId":"desk"}');
    vi.advanceTimersByTime(600_000);
    expect(ws.terminate).not.toHaveBeenCalled();
    ws.emit("ping");
    vi.advanceTimersByTime(89_000);
    ws.emit("ping");
    vi.advanceTimersByTime(90_000);
    ws.emit("message", '{"t":"unknown"}');
    vi.advanceTimersByTime(89_000);
    expect(ws.terminate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(3_000);
    expect(ws.terminate).toHaveBeenCalledOnce();
    const next = wsMock.sockets[1];
    next.emit("open");
    next.emit("message", '{"t":"self","deviceId":"desk"}');
    vi.advanceTimersByTime(600_000);
    expect(next.terminate).not.toHaveBeenCalled();
    uplink.dispose();
  });
});

describe("RemoteUplink client identity and targeted sends", () => {
  beforeEach(() => { wsMock.sockets.length = 0; });

  it("advertises queue delivery only to an offering tab on the current uplink", async () => {
    vi.useFakeTimers();
    const initial = { type: "initialState", capabilities: { queueSendChips: true }, steerByDefault: true } as HostMsg;
    const uplink = makeUplink({ snapshot: () => [initial] });
    try {
      uplink.start();
      const ws = wsMock.sockets[0];
      ws.emit("open");
      for (const [clientId, queueSubmit] of [["fresh", true], ["stale", false]]) {
        ws.emit("message", JSON.stringify({ t: "client-ready", clientId, queueSubmit }));
      }
      const [fresh, stale] = ws.sent.slice(1).map((raw: string) => JSON.parse(raw));
      expect(fresh.msgs[0].capabilities.queueSubmit).toBe(true);
      expect(fresh.msgs[0].capabilities.remoteSteerByDefault).toBe(true);
      expect(stale.msgs[0].capabilities.queueSubmit).toBeUndefined();
      expect(stale.msgs[0].capabilities.remoteSteerByDefault).toBeUndefined();
      expect(stale.msgs[0].steerByDefault).toBe(false);
      uplink.broadcast({ type: "steerByDefault", value: true });
      const updates = ws.sent.slice(-2).map((raw: string) => JSON.parse(raw));
      expect(updates).toHaveLength(2);
      expect(updates).toEqual(expect.arrayContaining([
        { t: "host-to", clientIds: ["fresh"], msg: { type: "steerByDefault", value: true } },
        { t: "host-to", clientIds: ["stale"], msg: { type: "steerByDefault", value: false } },
      ]));
      expect(uplink.queueDeliveryAvailable).toBe(true);
      ws.emit("close", 1006);
      expect(uplink.queueDeliveryAvailable).toBe(false);
      expect(uplink.hasQueueSubmit("fresh")).toBe(false);
      await vi.advanceTimersByTimeAsync(10000);
      const rollback = wsMock.sockets[1];
      rollback.emit("open");
      rollback.emit("message", JSON.stringify({ t: "client-ready", clientId: "fresh" }));
      expect(JSON.parse(rollback.sent.at(-1)).msgs).toEqual([initial]);
      expect(uplink.queueDeliveryAvailable).toBe(false);
    } finally { uplink.dispose(); vi.useRealTimers(); }
  });

  it("catches up and updates only the unscoped import subscriber, even after it selects a project", () => {
    const notification: HostMsg = {
      type: "projectImportOffer",
      offer: null,
      recent: { id: "fixture-offer", count: 1 },
    };
    const uplink = makeUplink({ snapshot: () => [notification] });
    try {
      uplink.start();
      const ws = wsMock.sockets[0];
      ws.emit("open");
      for (const [clientId, projectImport] of [["linked", true], ["project-link", undefined], ["conversation-link", undefined]]) {
        ws.emit("message", JSON.stringify({ t: "client-ready", clientId, projectImport }));
      }
      const frames = () => ws.sent.slice(1).map((raw: string) => JSON.parse(raw));
      expect(frames()).toEqual([
        { t: "snapshot", clientId: "linked", msgs: [notification] },
        { t: "snapshot", clientId: "project-link", msgs: [] },
        { t: "snapshot", clientId: "conversation-link", msgs: [] },
      ]);
      const update: HostMsg = { type: "projectImportOffer", offer: null, recent: null };
      uplink.broadcast(update);
      uplink.broadcastTo(["linked"], update, "/work/open");
      expect(frames()).toHaveLength(3);
      uplink.broadcastTo(["linked", "project-link", "conversation-link"], update);
      expect(frames().slice(3)).toEqual([{ t: "host-to", clientIds: ["linked"], msg: update }]);
      ws.emit("message", JSON.stringify({ t: "client-left", clientId: "linked" }));
      uplink.broadcastTo(["linked"], update);
      expect(frames()).toHaveLength(4);
    } finally { uplink.dispose(); }
  });

  it("keeps agent tools local until this particular socket delivers a peer roster", async () => {
    vi.useFakeTimers();
    const sender = { agentMessages: new AgentMessageInbox() };
    const recipient = { agentMessages: new AgentMessageInbox() };
    const directory = new AgentSessionDirectory<typeof sender>();
    const live = () => directory.list([
      { session: sender, sessionId: "sender", harness: "Codex", projectCwd: "/work/app", waiting: false },
      { session: recipient, sessionId: "recipient", harness: "Claude Code", projectCwd: "/work/app", waiting: false },
    ], "Desk");
    const ingress = vi.fn();
    const onClientMessage = vi.fn();
    const uplink = makeUplink({ onPeerRequest: ingress, onClientMessage });
    const messaging = new AgentPeerMessaging(live, () => uplink.peerConnection, vi.fn());
    try {
      uplink.start();
      const ws = wsMock.sockets[0];
      ws.emit("open");
      ws.emit("message", JSON.stringify({ t: "self", deviceId: "desk" }));
      ws.emit("message", JSON.stringify({ t: "future-unknown" }));
      const hello = JSON.parse(ws.sent[0]);
      expect(hello).toMatchObject({ t: "hello", proto: REMOTE_PROTO_VERSION, peerKey: expect.stringMatching(/^[\w-]{87}$/) });
      expect(await uplink.peerConnection!.request("cloud", { type: "list_sessions" }, 100)).toEqual({ kind: "unavailable" });
      expect(JSON.parse((await messaging.call(sender, "list_sessions", {})).text)).toEqual(live().map(entry => entry.row));
      expect((await messaging.call(sender, "send_message", { handle: live()[1].row.handle, text: "Local message" })).text)
        .toMatch(/^queued:/);
      expect(recipient.agentMessages.takeReady(false)?.text).toBe("Local message");
      expect(ws.sent).toHaveLength(1);
      expect(ingress).not.toHaveBeenCalled();
      expect(onClientMessage).not.toHaveBeenCalled();

      const key = createKeyPair().getPublicKey("base64url", "uncompressed");
      ws.emit("message", JSON.stringify({ t: "peer-roster", peers: [{ deviceId: "cloud", name: "Cloud", key }] }));
      const routed = uplink.peerConnection!.request("cloud", { type: "list_sessions" }, 5_000);
      const frame = JSON.parse(ws.sent.at(-1));
      expect(frame).toMatchObject({ t: "peer-send", to: "cloud", id: expect.any(String), envelope: expect.any(String) });
      ws.emit("message", JSON.stringify({ t: "peer-unavailable", id: frame.id }));
      expect(await routed).toEqual({ kind: "unavailable" });

      ws.emit("close", 1006);
      await vi.advanceTimersByTimeAsync(1_000);
      const next = wsMock.sockets[1];
      next.emit("open");
      next.emit("message", JSON.stringify({ t: "self", deviceId: "desk" }));
      expect(JSON.parse(next.sent[0]).peerKey).not.toBe(hello.peerKey);
      expect(await uplink.peerConnection!.request("cloud", { type: "list_sessions" }, 100)).toEqual({ kind: "unavailable" });
      expect(next.sent).toHaveLength(1);
    } finally {
      uplink.dispose();
      vi.useRealTimers();
    }
  });

  it("keeps identity and viewer presence host-local while preserving reconnect rosters", () => {
    vi.useFakeTimers();
    try {
      const changed = vi.fn();
      const roster = vi.fn();
      const uplink = makeUplink({ onStatusChanged: changed, onClientRoster: roster });
      uplink.start();
      const ws = wsMock.sockets[0];
      ws.emit("open");
      // An old relay has no self frame: never derive its id from the token/hello.
      expect(uplink.deviceId).toBeUndefined();
      expect(uplink.viewerCount).toBe(0);
      ws.emit("message", JSON.stringify({ t: "self", deviceId: "desk-1" }));
      expect(uplink.deviceId).toBe("desk-1");
      ws.emit("message", JSON.stringify({ t: "clients", count: 2 }));
      expect(uplink.viewerCount).toBe(2);
      ws.emit("message", JSON.stringify({ t: "client-ready", clientId: "one" }));
      ws.emit("message", JSON.stringify({ t: "client-ready", clientId: "two" }));
      expect(roster).toHaveBeenCalledWith(["one", "two"]);
      ws.emit("message", JSON.stringify({ t: "clients", count: 1 }));
      expect(uplink.viewerCount).toBe(1);
      expect(changed).toHaveBeenCalledTimes(3);
      ws.emit("close", 1006);
      expect(uplink.viewerCount).toBe(0);
      expect(uplink.deviceId).toBeUndefined();
      expect(changed).toHaveBeenCalledTimes(4);
      uplink.dispose();
      ws.emit("message", JSON.stringify({ t: "self", deviceId: "stale" }));
      expect(uplink.deviceId).toBeUndefined();
    } finally { vi.useRealTimers(); }
  });

  it("writes the one-hour maintenance frame and waits for the socket callback", async () => {
    const uplink = makeUplink(); uplink.start();
    const ws = wsMock.sockets[0];
    let complete: (() => void) | undefined;
    ws.send = (raw: string, done: () => void) => { ws.sent.push(raw); complete = done; };
    let finished = false;
    const sent = uplink.maintenance().then(() => { finished = true; });
    await Promise.resolve(); expect(finished).toBe(false);
    expect(JSON.parse(ws.sent[0])).toEqual({ t: "maintenance", holdMs: 3_600_000 });
    complete!(); await sent; expect(finished).toBe(true);
    uplink.dispose();
  });

  it("propagates asynchronous socket write failure so the host will not exit", async () => {
    const uplink = makeUplink(); uplink.start();
    wsMock.sockets[0].send = (_raw: string, done: (error: Error) => void) => {
      queueMicrotask(() => done(new Error("write failed")));
    };
    await expect(uplink.maintenance()).rejects.toThrow("write failed");
    uplink.dispose();
    await expect(uplink.maintenance()).rejects.toThrow();
  });

  it("logs an outbound frame refused while the uplink is disconnected", () => {
    const logs: string[] = [];
    const uplink = makeUplink({ log: (line) => logs.push(line) });
    uplink.broadcastTo(["tab-a"], {
      type: "repoSessions", cwd: "/work/open", entries: [], dots: {}, total: 0,
    });
    expect(logs).toContain("[remote] could not send repoSessions (uplink is not connected)");
  });

  it("hello is legacy-shaped without client metadata and includes mapped client when supplied", () => {
    const uplink = makeUplink({ deviceName: "Dell (Windows 11)" });
    uplink.start();
    const socket = wsMock.sockets[0];
    socket.emit("open");
    expect(JSON.parse(socket.sent[0])).toEqual({
      t: "hello",
      proto: REMOTE_PROTO_VERSION,
      device: { name: "Dell (Windows 11)" },
    });
    uplink.dispose();

    const withClient = makeUplink({
      deviceName: "Dell (Windows 11)",
      client: {
        platform: "win32",
        release: "10.0.26200",
        appName: "Visual Studio Code",
        isDesktop: false,
      },
    });
    withClient.start();
    const socket2 = wsMock.sockets[1];
    socket2.emit("open");
    expect(JSON.parse(socket2.sent[0])).toEqual({
      t: "hello",
      proto: REMOTE_PROTO_VERSION,
      device: { name: "Dell (Windows 11)" },
      client: {
        clientLabel: "VS Code extension",
        platform: "win",
        osLabel: "Windows 11",
      },
    });
    withClient.dispose();
  });

  it("threads clientId inbound and emits host-to for a cwd group", () => {
    const received: unknown[] = [];
    const ready: Array<{ clientId: string; tabToken?: string }> = [];
    const left: string[] = [];
    const rosters: string[][] = [];
    const uplink = makeUplink({
      snapshot: (clientId) => [{ type: "error", text: `snapshot:${clientId}` }],
      onClientReady: (clientId, tabToken) => ready.push({ clientId, tabToken }),
      onClientLeft: (clientId) => left.push(clientId),
      onClientRoster: (clientIds) => rosters.push(clientIds),
      onClientMessage: (clientId, msg) => received.push({ clientId, msg }),
    });
    uplink.start();
    const socket = wsMock.sockets[0];
    socket.emit("open");

    uplink.broadcastTo(["tab-a", "tab-b"], { type: "error", text: "shared" });
    socket.emit("message", Buffer.from(JSON.stringify({
      t: "msg", clientId: "tab-b", msg: { type: "send", text: "hello" },
    })));
    socket.emit("message", Buffer.from(JSON.stringify({ t: "clients", count: 1 })));
    socket.emit("message", Buffer.from(JSON.stringify({
      t: "client-ready",
      clientId: "tab-a",
      tabToken: "0123456789abcdef01234567",
    })));
    socket.emit("message", Buffer.from(JSON.stringify({ t: "client-left", clientId: "tab-b" })));

    expect(socket.sent.map(JSON.parse)).toContainEqual({
      t: "host-to",
      clientIds: ["tab-a", "tab-b"],
      msg: { type: "error", text: "shared" },
    });
    expect(received).toEqual([{ clientId: "tab-b", msg: { type: "send", text: "hello" } }]);
    expect(ready).toEqual([{ clientId: "tab-a", tabToken: "0123456789abcdef01234567" }]);
    expect(left).toEqual(["tab-b"]);
    expect(rosters).toEqual([["tab-a"]]);
    expect(socket.sent.map(JSON.parse)).toContainEqual({
      t: "snapshot",
      clientId: "tab-a",
      msgs: [{ type: "error", text: "snapshot:tab-a" }],
    });
    uplink.dispose();
  });

  it("rebuilds an authoritative roster after reconnect so outage ghosts can be removed", async () => {
    vi.useFakeTimers();
    const rosters: string[][] = [];
    const uplink = makeUplink({
      onClientRoster: (clientIds) => rosters.push(clientIds),
    });
    uplink.start();
    const first = wsMock.sockets[0];
    first.emit("open");
    first.emit("message", Buffer.from(JSON.stringify({ t: "clients", count: 2 })));
    first.emit("message", Buffer.from(JSON.stringify({ t: "client-ready", clientId: "survivor" })));
    first.emit("message", Buffer.from(JSON.stringify({ t: "client-ready", clientId: "ghost" })));

    first.emit("close", 1006);
    await vi.advanceTimersByTimeAsync(1000);
    const second = wsMock.sockets[1];
    second.emit("open");
    second.emit("message", Buffer.from(JSON.stringify({ t: "clients", count: 1 })));
    second.emit("message", Buffer.from(JSON.stringify({ t: "client-ready", clientId: "survivor" })));

    expect(rosters).toEqual([["survivor", "ghost"], ["survivor"]]);
    uplink.dispose();
    vi.useRealTimers();
  });

  it("surfaces an authoritative 4001 revocation and does not retry it", async () => {
    vi.useFakeTimers();
    const revoked = vi.fn();
    const logs: string[] = [];
    const uplink = makeUplink({
      token: "revoked-token",
      onCredentialRevoked: revoked,
      log: (line) => logs.push(line),
    });
    uplink.start();

    wsMock.sockets[0].emit("close", 4001);
    expect(revoked).toHaveBeenCalledTimes(1);
    expect(logs.join("\n")).toContain("AFK Pilot: Link this device");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(wsMock.sockets).toHaveLength(1);

    uplink.dispose();
    vi.useRealTimers();
  });

  it("keeps retrying transient 1011 closes", async () => {
    vi.useFakeTimers();
    const revoked = vi.fn();
    const uplink = makeUplink({
      onCredentialRevoked: revoked,
    });
    uplink.start();

    wsMock.sockets[0].emit("close", 1011);
    expect(revoked).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(wsMock.sockets).toHaveLength(2);

    uplink.dispose();
    vi.useRealTimers();
  });

  // A 4002 says the relay is healthy and this device is momentarily held —
  // nearly always by this host's OWN socket, frozen at the relay because the
  // machine suspended without ever sending a FIN. The relay now challenges that
  // incumbent the instant we knock, so the obstacle clears in seconds; waiting
  // a thirty-second backoff for it is what made a returning laptop look dead
  // for a minute. See refusalRetryMs.
  it("waits out a 4002 in seconds rather than earning a thirty-second delay", async () => {
    vi.useFakeTimers();
    const logs: string[] = [];
    const uplink = makeUplink({ log: (line) => logs.push(line) });
    uplink.start();

    wsMock.sockets[0].emit("close", 4002);
    expect(logs.at(-1)).toContain("refused (device still held)");
    await vi.advanceTimersByTimeAsync(2000);
    expect(wsMock.sockets).toHaveLength(2);

    uplink.dispose();
    vi.useRealTimers();
  });

  it("hands a long run of refusals back to ordinary backoff, at the delay it already had", async () => {
    vi.useFakeTimers();
    const logs: string[] = [];
    const uplink = makeUplink({ log: (line) => logs.push(line) });
    uplink.start();

    // Refusals at t = 0, 2s, 4s, 6s, 8s are inside the 10s window; the one at
    // 10s is a rival rather than a corpse — two windows on one desk share an
    // installId, so one of them has to lose slowly.
    expect(uplink.refused).toBe(false);
    for (let i = 0; i < 6; i += 1) {
      // Inside the window this is most likely our own frozen socket, not a rival —
      // but it is not ours yet either, so the host draws no code (`refused`).
      expect(uplink.heldElsewhere).toBe(false);
      wsMock.sockets.at(-1)!.emit("close", 4002);
      expect(uplink.refused).toBe(true);
      await vi.advanceTimersByTimeAsync(2000);
    }

    expect(logs.filter((l) => l.includes("refused (device still held)"))).toHaveLength(5);
    expect(uplink.heldElsewhere).toBe(true);
    // Once the rival lets go and the relay names this connection, it is ours again.
    wsMock.sockets.at(-1)!.emit("message", Buffer.from(JSON.stringify({ t: "self", deviceId: "desk" })));
    expect(uplink.heldElsewhere).toBe(false);
    expect(uplink.refused).toBe(false);
    // The short retries must not have grown the backoff on the way past —
    // resetting or inflating it here is the flapping bug connectionWasHealthy
    // was written to prevent.
    expect(logs.at(-1)).toContain("uplink disconnected (code 4002); retrying in 1s");

    uplink.dispose();
    vi.useRealTimers();
  });

  it("starts a fresh window when an ordinary close breaks the run", async () => {
    vi.useFakeTimers();
    const logs: string[] = [];
    const uplink = makeUplink({ log: (line) => logs.push(line) });
    uplink.start();

    wsMock.sockets.at(-1)!.emit("close", 4002);
    await vi.advanceTimersByTimeAsync(2000);
    // Long enough that a window measured from the FIRST refusal would be spent.
    await vi.advanceTimersByTimeAsync(20_000);

    wsMock.sockets.at(-1)!.emit("close", 1011);
    await vi.advanceTimersByTimeAsync(1000);
    wsMock.sockets.at(-1)!.emit("close", 4002);

    expect(logs.filter((l) => l.includes("refused (device still held)"))).toHaveLength(2);

    uplink.dispose();
    vi.useRealTimers();
  });

  it("does not treat a dispose-driven 4001 close as revocation", () => {
    const revoked = vi.fn();
    const uplink = makeUplink({
      onCredentialRevoked: revoked,
    });
    uplink.start();
    const socket = wsMock.sockets[0];

    uplink.dispose();
    socket.emit("close", 4001);

    expect(revoked).not.toHaveBeenCalled();
  });

  it("finishes roster reconciliation when a client leaves during reconnect replay", () => {
    const rosters: string[][] = [];
    const uplink = makeUplink({
      onClientRoster: (clientIds) => rosters.push(clientIds),
    });
    uplink.start();
    const socket = wsMock.sockets[0];
    socket.emit("open");
    socket.emit("message", Buffer.from(JSON.stringify({ t: "clients", count: 2 })));
    socket.emit("message", Buffer.from(JSON.stringify({ t: "client-ready", clientId: "survivor" })));
    socket.emit("message", Buffer.from(JSON.stringify({ t: "client-left", clientId: "departed" })));
    socket.emit("message", Buffer.from(JSON.stringify({ t: "clients", count: 1 })));

    expect(rosters).toEqual([["survivor"]]);
    uplink.dispose();
  });

  it("contains a synchronous client callback failure inside the websocket listener", () => {
    const logs: string[] = [];
    const uplink = makeUplink({
      onClientMessage: () => { throw new Error("bad frame"); },
      log: (line) => logs.push(line),
    });
    uplink.start();
    const socket = wsMock.sockets[0];
    expect(() => socket.emit("message", Buffer.from(JSON.stringify({
      t: "msg", clientId: "tab", msg: { type: "send", text: "hello" },
    })))).not.toThrow();
    expect(logs).toContain("[remote] dropped malformed client message: bad frame");
    uplink.dispose();
  });
});

describe("RemoteUplink E2E sessions", () => {
  beforeEach(() => { wsMock.sockets.length = 0; });

  const tab = "encrypted-tab";
  const submissionId = "01234567-89ab-cdef-0123-456789abcdef";
  const chunk = { type: "messageChunk", text: "private reply" } as const;
  const deviceMsg = { type: "clearMessages" } as const;
  const update = { type: "cloudHostUpdateState", state: "updating", installed: "0.1.0" } as const;

  function start(overrides?: Parameters<typeof makeUplink>[0]) {
    const uplink = makeUplink(overrides);
    uplink.start();
    return { uplink, ws: wsMock.sockets[0] as InstanceType<typeof wsMock.FakeWebSocket> };
  }

  function relay(ws: InstanceType<typeof wsMock.FakeWebSocket>, frame: object) {
    ws.emit("message", JSON.stringify(frame));
  }

  function ready(ws: InstanceType<typeof wsMock.FakeWebSocket>, clientId: string, key?: string) {
    relay(ws, { t: "client-ready", clientId, e2e: key === undefined ? undefined : { v: 1, key } });
    return JSON.parse(ws.sent.at(-1)!);
  }

  async function browserKeys(accept: E2eAccept, browser = vectors.client) {
    const { subtle } = webcrypto;
    expect(accept).toEqual({ type: "e2eAccept", v: 1, key: expect.stringMatching(/^[A-Za-z0-9_-]{87}$/),
      k: expect.stringMatching(/^[A-Za-z0-9_-]{16}$/) });
    const curve = { name: "ECDH", namedCurve: "P-256" };
    const own = await subtle.importKey("jwk", browser.privateJwk, curve, false, ["deriveBits"]);
    const peer = await subtle.importKey("raw", Buffer.from(accept.key, "base64url"), curve, false, []);
    const secret = await subtle.deriveBits({ name: "ECDH", public: peer }, own, 256);
    const ikm = await subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
    const info = Buffer.from(`afkpilot-e2e-v1|${browser.publicKey}|${accept.key}`);
    const hash = Buffer.from(await subtle.digest("SHA-256", info));
    expect(accept.k).toBe(hash.subarray(0, 12).toString("base64url"));
    const keys = Buffer.from(await subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: Buffer.alloc(0), info }, ikm, 512));
    return { c2h: keys.subarray(0, 32), h2c: keys.subarray(32), k: accept.k };
  }

  function expectSealed(msg: SealedHostMsg, keys: Awaited<ReturnType<typeof browserKeys>>, n: number, inner: HostMsg) {
    expect(msg).toEqual({ type: "sealed", k: keys.k, n, c: expect.any(String) });
    expect(JSON.parse(open(keys.h2c, n, msg.c))).toEqual(inner);
  }

  function envelope(keys: Awaited<ReturnType<typeof browserKeys>>, n: number, inner: { type: string; submissionId?: string }) {
    return { type: inner.type, submissionId: inner.submissionId, k: keys.k, n, sealed: seal(keys.c2h, n, inner) };
  }

  it("sends an alert only to a capable relay, and resolves a reference only through a sealed conversation", async () => {
    const onClientMessage = vi.fn();
    const { uplink, ws } = start({ onClientMessage });
    const ref = "a".repeat(32);
    const ask = { type: "resolveAlert", ref };
    const result = { type: "alertResolved", ref, sessionId: "private", cwd: "/work/open", repoCwd: "/work/open" } as const;
    const alert = { t: "alert", agent: "grok", kind: "finished", ref } as const;
    relay(ws, { t: "self", deviceId: "desk" });
    uplink.sendAlert(alert);
    expect(ws.sent).toHaveLength(0);
    relay(ws, { t: "self", deviceId: "desk", alerts: true });
    uplink.sendAlert(alert);
    expect(ws.sent.map(raw => JSON.parse(raw))).toEqual([alert]);
    ready(ws, "legacy");
    const keys = await browserKeys(ready(ws, tab, vectors.client.publicKey).msgs[0]);
    ws.sent.length = 0;
    relay(ws, { t: "msg", clientId: "legacy", msg: ask });
    relay(ws, { t: "msg", clientId: tab, msg: envelope(keys, 1, ask) });
    expect(onClientMessage.mock.calls).toEqual([[tab, ask]]);
    uplink.broadcastTo([tab, "legacy"], result);
    uplink.broadcastTo([tab], { ...result, repoCwd: "/closed" });
    expect(ws.sent).toHaveLength(1);
    expectSealed(JSON.parse(ws.sent[0]).msg, keys, 1, result);
    uplink.dispose();
  });

  it("sends e2eAccept first, seals only authorized snapshot content, then flushes ready-time deliveries", async () => {
    const { uplink, ws } = start({
      snapshot: () => [deviceMsg, { type: "sessionName", cwd: "/closed", name: "secret", sessionId: "id" }, chunk],
      onClientReady: (clientId) => uplink.broadcastTo([clientId], { type: "restoreComposer", text: "draft" }, "/work/open"),
    });
    relay(ws, { t: "client-ready", clientId: tab, e2e: { v: 1, key: vectors.client.publicKey } });
    expect(ws.sent).toHaveLength(2);
    const snapshot = JSON.parse(ws.sent[0]);
    expect(snapshot).toMatchObject({ t: "snapshot", clientId: tab });
    expect(snapshot.msgs).toHaveLength(3);
    const keys = await browserKeys(snapshot.msgs[0]);
    expectSealed(snapshot.msgs[1], keys, 1, deviceMsg);
    expectSealed(snapshot.msgs[2], keys, 2, chunk);
    const deferred = JSON.parse(ws.sent[1]);
    expect(deferred).toMatchObject({ t: "host-to", clientIds: [tab] });
    expectSealed(deferred.msg, keys, 3, { type: "restoreComposer", text: "draft" });
    uplink.dispose();
  });

  it("seals separately for each encrypted tab and groups legacy recipients after scope checks", async () => {
    const { uplink, ws } = start({ auth: {
      ...openAuth(), scopeCwdForClient: (id) => id === "other-project" ? "/elsewhere" : "/work/open",
    } });
    const first = ready(ws, tab, vectors.client.publicKey);
    const second = ready(ws, "second", vectors.host.publicKey);
    const keys = await browserKeys(first.msgs[0]);
    const otherKeys = await browserKeys(second.msgs[0], vectors.host);
    ready(ws, "old-a");
    ready(ws, "old-b");
    ready(ws, "other-project");
    ws.sent.length = 0;

    uplink.deliver({ clientIds: [tab, "second", "old-a", "old-b", "other-project", tab], scopeCwd: "/work/open" }, chunk);
    expect(ws.sent.map((raw) => JSON.parse(raw).clientIds)).toEqual([[tab], ["second"], ["old-a", "old-b"]]);
    expectSealed(JSON.parse(ws.sent[0]).msg, keys, 1, chunk);
    expectSealed(JSON.parse(ws.sent[1]).msg, otherKeys, 1, chunk);
    expect(JSON.parse(ws.sent[2]).msg).toEqual(chunk);

    ws.sent.length = 0;
    relay(ws, { t: "clients", count: 6 }); // One connected browser has yet to send client-ready.
    uplink.broadcast(deviceMsg, "/work/open");
    expect(ws.sent.map((raw) => JSON.parse(raw).clientIds)).toEqual([[tab], ["second"], ["old-a", "old-b", "other-project"]]);
    expectSealed(JSON.parse(ws.sent[0]).msg, keys, 2, deviceMsg);
    expectSealed(JSON.parse(ws.sent[1]).msg, otherKeys, 2, deviceMsg);
    expect(JSON.parse(ws.sent[2]).msg).toEqual(deviceMsg);
    uplink.dispose();
  });

  it("waits for every cloud update write in mixed mode and propagates a write error", async () => {
    const { uplink, ws } = start();
    const keys = await browserKeys(ready(ws, tab, vectors.client.publicKey).msgs[0]);
    ready(ws, "old");
    ws.sent.length = 0;
    const writes: Array<(error?: Error) => void> = [];
    ws.send = (raw, done) => { ws.sent.push(raw); writes.push(done!); };
    const done = vi.fn();
    const published = uplink.publishCloudUpdate(update).then(done);
    expect(ws.sent).toHaveLength(2);
    expect(JSON.parse(ws.sent[0]).clientIds).toEqual([tab]);
    expectSealed(JSON.parse(ws.sent[0]).msg, keys, 1, update);
    expect(JSON.parse(ws.sent[1])).toEqual({ t: "host-to", clientIds: ["old"], msg: update });
    writes[0]();
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    writes[1]();
    await published;
    expect(done).toHaveBeenCalledOnce();
    const failed = uplink.publishCloudUpdate(update);
    writes[2](new Error("write failed"));
    writes[3]();
    await expect(failed).rejects.toThrow("write failed");
    uplink.dispose();
  });

  it("keeps old relays' token, plaintext snapshot, targeted writes, and host fan-out", async () => {
    const onClientReady = vi.fn();
    const onClientMessage = vi.fn();
    const { uplink, ws } = start({ snapshot: () => [chunk], onClientReady, onClientMessage });
    relay(ws, { t: "client-ready", clientId: "old", tabToken: submissionId });
    relay(ws, { t: "msg", clientId: "old", msg: { type: "send", text: "legacy" } });
    uplink.broadcastTo(["old"], chunk);
    uplink.broadcast(chunk, "/work/open");
    await uplink.publishCloudUpdate(update);
    expect(onClientReady).toHaveBeenCalledWith("old", submissionId);
    expect(onClientMessage).toHaveBeenCalledWith("old", { type: "send", text: "legacy" });
    expect(ws.sent.map((raw) => JSON.parse(raw))).toEqual([
      { t: "snapshot", clientId: "old", msgs: [chunk] },
      { t: "host-to", clientIds: ["old"], msg: chunk },
      { t: "host", msg: chunk },
      { t: "host", msg: update },
    ]);
    uplink.dispose();
  });

  it("keeps both counters on a repeated key and resets them when the key changes", async () => {
    const onClientMessage = vi.fn();
    const { uplink, ws } = start({ snapshot: () => [chunk], onClientMessage });
    const first = ready(ws, tab, vectors.client.publicKey);
    const keys = await browserKeys(first.msgs[0]);
    const oldMsg = envelope(keys, 2, { type: "cancel" });
    relay(ws, { t: "msg", clientId: tab, msg: oldMsg });
    const repeat = ready(ws, tab, vectors.client.publicKey);
    expect(repeat.msgs[0]).toEqual(first.msgs[0]);
    expectSealed(repeat.msgs[1], keys, 2, chunk);
    relay(ws, { t: "msg", clientId: tab, msg: oldMsg });
    expect(onClientMessage).toHaveBeenCalledOnce();

    const replacement = ready(ws, tab, vectors.host.publicKey);
    const newKeys = await browserKeys(replacement.msgs[0], vectors.host);
    expect(replacement.msgs[0].key).not.toBe(first.msgs[0].key);
    expect(replacement.msgs[0].k).not.toBe(first.msgs[0].k);
    expectSealed(replacement.msgs[1], newKeys, 1, chunk);
    relay(ws, { t: "msg", clientId: tab, msg: envelope(newKeys, 1, { type: "cancel" }) });
    expect(onClientMessage).toHaveBeenCalledTimes(2);
    uplink.dispose();
  });

  it("uses the same validation and dispatch for decrypted and plaintext messages", async () => {
    const onClientMessage = vi.fn();
    const { uplink, ws } = start({ onClientMessage });
    const keys = await browserKeys(ready(ws, tab, vectors.client.publicKey).msgs[0]);
    const send = { type: "send", submissionId, text: "prompt", chips: [{ id: "file", path: "/private" }] };
    relay(ws, { t: "msg", clientId: tab, msg: envelope(keys, 1, send) });
    relay(ws, { t: "msg", clientId: tab, msg: send });
    const malformed = { ...send, text: 42 };
    relay(ws, { t: "msg", clientId: tab, msg: envelope(keys, 2, malformed) });
    relay(ws, { t: "msg", clientId: tab, msg: malformed });
    const validated = { ...send, chips: [{ id: "file", path: "", relPath: "", hidden: false }] };
    expect(onClientMessage.mock.calls).toEqual([[tab, validated], [tab, validated]]);
    uplink.dispose();
  });

  it("refuses an unsealed environment value even after the client negotiated encryption", async () => {
    const onClientMessage = vi.fn();
    const { uplink, ws } = start({ onClientMessage });
    try {
      const keys = await browserKeys(ready(ws, tab, vectors.client.publicKey).msgs[0]);
      ready(ws, "plain");
      const fields = { type: "changeEnvEntry", cwd: "/work/open", relPath: ".env.local", requestId: "fixture", revision: "a".repeat(64), id: 0 };
      const replace = { ...fields, action: "replace", value: "synthetic-env-value" };
      for (const clientId of ["plain", tab]) relay(ws, { t: "msg", clientId, msg: replace });
      expect(onClientMessage.mock.calls.length).toBe(0);
      relay(ws, { t: "msg", clientId: "plain", msg: { ...fields, action: "rename", name: "NEW_NAME" } });
      relay(ws, { t: "msg", clientId: tab, msg: envelope(keys, 1, replace) });
      expect(onClientMessage.mock.calls.map(([, msg]) => msg.action)).toEqual(["rename", "replace"]);
      expect(onClientMessage.mock.lastCall?.[1].value === replace.value).toBe(true);
    } finally { uplink.dispose(); }
  });

  it("only dispatches a chat secret value from a sealed request", async () => {
    const onClientMessage = vi.fn();
    const { uplink, ws } = start({ onClientMessage });
    try {
      const keys = await browserKeys(ready(ws, tab, vectors.client.publicKey).msgs[0]);
      const save = { type: "chatSecretAction", action: "save", requestId: "attempt", sessionId: "chat",
        file: ".env.local", name: "APP_TOKEN", value: ["synthetic", "private", "fixture"].join("-") };
      relay(ws, { t: "msg", clientId: tab, msg: save });
      expect(onClientMessage.mock.calls.length).toBe(0);
      relay(ws, { t: "msg", clientId: tab, msg: envelope(keys, 1, { ...save, file: "../.env" }) });
      expect(onClientMessage.mock.calls.length).toBe(0);
      relay(ws, { t: "msg", clientId: tab, msg: envelope(keys, 2, save) });
      expect(onClientMessage.mock.calls.length).toBe(1);
      expect(onClientMessage.mock.lastCall?.[1].value === save.value).toBe(true);
    } finally { uplink.dispose(); }
  });

  it("drops authenticated type, submissionId and authored-comment mismatches and records their counters", async () => {
    const log = vi.fn();
    const onClientMessage = vi.fn();
    const { uplink, ws } = start({ log, onClientMessage });
    const keys = await browserKeys(ready(ws, tab, vectors.client.publicKey).msgs[0]);
    const plan = { type: "exitPlanAnswer", requestId: 7, verdict: "approved", comment: " private comment " };
    const send = { type: "send", submissionId, text: "private prompt" };
    for (const msg of [
      { ...envelope(keys, 1, send), type: "exitPlanAnswer" },
      { ...envelope(keys, 2, send), submissionId: "different" },
      { ...envelope(keys, 3, send), submissionId: undefined },
      envelope(keys, 4, plan),
      { ...envelope(keys, 5, plan), authored: false },
    ]) relay(ws, { t: "msg", clientId: tab, msg });

    relay(ws, { t: "msg", clientId: tab, msg: { ...envelope(keys, 5, plan), authored: true } });
    expect(onClientMessage).not.toHaveBeenCalled();
    expect(ws.sent).toHaveLength(1);
    expect(log.mock.calls).toEqual(Array.from({ length: 5 }, () => ["[remote] dropped invalid encrypted client message"]));
    const blank = { ...plan, comment: " \n " };
    relay(ws, { t: "msg", clientId: tab, msg: envelope(keys, 7, blank) });
    relay(ws, { t: "msg", clientId: tab, msg: { ...envelope(keys, 8, plan), authored: true } });
    expect(onClientMessage.mock.calls).toEqual([[tab, blank], [tab, plan]]);
    uplink.dispose();
  });

  it("drops an encrypted first worktree prompt whose visible action does not say send", async () => {
    const log = vi.fn();
    const onClientMessage = vi.fn();
    const { uplink, ws } = start({ log, onClientMessage });
    const keys = await browserKeys(ready(ws, tab, vectors.client.publicKey).msgs[0]);
    const first = { type: "desktopWorktree", action: "send", sessionId: "s1", text: "private prompt", submissionId };
    relay(ws, { t: "msg", clientId: tab, msg: envelope(keys, 1, first) });
    relay(ws, { t: "msg", clientId: tab, msg: { ...envelope(keys, 2, first), action: "where" } });
    expect(onClientMessage).not.toHaveBeenCalled();
    expect(log.mock.calls).toEqual(Array.from({ length: 2 }, () => ["[remote] dropped invalid encrypted client message"]));
    relay(ws, { t: "msg", clientId: tab, msg: { ...envelope(keys, 3, first), action: "send" } });
    const where = { type: "desktopWorktree", action: "where", sessionId: "s1", where: "worktree" };
    relay(ws, { t: "msg", clientId: tab, msg: envelope(keys, 4, where) });
    expect(onClientMessage.mock.calls.map(([, msg]) => msg.action)).toEqual(["send", "where"]);
    uplink.dispose();
  });

  it("bounces unknown sessions and auth failures to the sender, then silently drops replay and reorder", async () => {
    const log = vi.fn();
    const onClientMessage = vi.fn();
    const { uplink, ws } = start({ log, onClientMessage });
    const keys = await browserKeys(ready(ws, tab, vectors.client.publicKey).msgs[0]);
    const send = { type: "send", submissionId, text: "prompt" };
    const valid = envelope(keys, 3, send);
    ws.sent.length = 0;
    relay(ws, { t: "msg", clientId: tab, msg: { ...valid, k: "unknown" } });
    const badTag = Buffer.from(valid.sealed, "base64");
    badTag[badTag.length - 1] ^= 1;
    relay(ws, { t: "msg", clientId: tab, msg: { ...valid, sealed: badTag.toString("base64") } });
    relay(ws, { t: "msg", clientId: tab, msg: valid });
    relay(ws, { t: "msg", clientId: tab, msg: { ...valid, sealed: "invalid" } });
    relay(ws, { t: "msg", clientId: tab, msg: envelope(keys, 2, send) });
    relay(ws, { t: "client-left", clientId: tab });
    relay(ws, { t: "msg", clientId: tab, msg: envelope(keys, 4, { type: "cancel" }) });
    const bounce = { t: "host-to", clientIds: [tab], msg: { type: "e2eStale", submissionId } };
    expect(ws.sent.map((raw) => JSON.parse(raw))).toEqual([
      bounce, bounce, { ...bounce, msg: { type: "e2eStale" } },
    ]);
    expect(onClientMessage.mock.calls).toEqual([[tab, send]]);
    expect(log).not.toHaveBeenCalled();
    uplink.dispose();
  });

  it("clears keys on uplink loss and keeps prior encrypted tabs out of plaintext writes until ready", async () => {
    vi.useFakeTimers();
    const { uplink, ws } = start({ snapshot: () => [chunk] });
    try {
      const first = ready(ws, tab, vectors.client.publicKey);
      ws.emit("close", 1006);
      await vi.advanceTimersByTimeAsync(2_000);
      const reconnected = wsMock.sockets[1];
      reconnected.emit("open");
      relay(reconnected, { t: "clients", count: 1 });
      uplink.broadcast(chunk, "/work/open");
      uplink.broadcastTo([tab], chunk);
      expect(reconnected.sent.map((raw: string) => JSON.parse(raw).t)).toEqual(["hello"]);

      const replacement = ready(reconnected, tab, vectors.client.publicKey);
      const keys = await browserKeys(replacement.msgs[0]);
      expect(replacement.msgs[0].k).not.toBe(first.msgs[0].k);
      expectSealed(replacement.msgs[1], keys, 1, chunk);
    } finally {
      uplink.dispose();
      vi.useRealTimers();
    }
  });

  it("withholds content for a syntactically valid key that is not a P-256 point", () => {
    const log = vi.fn();
    const { uplink, ws } = start({ snapshot: () => [chunk], log });
    const invalidPoint = Buffer.alloc(65);
    invalidPoint[0] = 4;
    relay(ws, { t: "client-ready", clientId: tab, e2e: { v: 1, key: invalidPoint.toString("base64url") } });
    uplink.broadcastTo([tab], chunk);
    uplink.broadcast(chunk, "/work/open");
    expect(ws.sent).toEqual([]);
    expect(log.mock.calls).toEqual([["[remote] could not send client snapshot"]]);
    uplink.dispose();
  });
});

describe("RemoteUplink socket-level project authorization", () => {
  beforeEach(() => { wsMock.sockets.length = 0; });

  const caps = {
    uploadFile: true,
    remoteVoice: true,
    deleteActiveSession: true,
  };
  const closedChunk: HostMsg = { type: "messageChunk", text: "secret from closed" };
  const deviceOk: HostMsg = { type: "error", text: "ok" };
  const closedRepos: HostMsg = {
    type: "repos",
    entries: [{
      cwd: "/work/closed",
      label: "Closed",
      available: true,
      pinned: false,
      updatedAt: 1,
    }],
    selectedCwd: "/work/closed",
    activeCwd: "/work/closed",
  };
  const openRepos: HostMsg = {
    type: "repos",
    entries: [{
      cwd: "/work/open",
      label: "Open",
      available: true,
      pinned: false,
      updatedAt: 1,
    }],
    selectedCwd: "/work/open",
    activeCwd: "/work/open",
  };
  const closedInitial: HostMsg = {
    type: "initialState",
    effort: "",
    cwd: "/work/closed",
    useCtrlEnter: false,
    extVersion: "0",
    showThinking: false,
    expandCommandOutputs: false,
    steerByDefault: false,
    soundNotifications: false,
    processingSound: false,
    inputNeededSound: false,
    readRepliesAloud: false,
    capabilities: caps,
  };
  const unboundInitial: HostMsg = {
    type: "initialState",
    effort: "",
    cwd: "",
    useCtrlEnter: false,
    extVersion: "0",
    showThinking: false,
    expandCommandOutputs: false,
    steerByDefault: false,
    soundNotifications: false,
    processingSound: false,
    inputNeededSound: false,
    readRepliesAloud: false,
    capabilities: caps,
  };

  it("filterAuthorizedOutbound scrubs closed-project conversation and catalog frames", () => {
    const open = ["/work/open"];
    const voiceCfg: HostMsg = {
      type: "voiceConfigured",
      value: true,
      sendPhrase: "from-closed-project",
    };
    const kept = filterAuthorizedOutbound(
      [
        deviceOk,
        closedChunk,
        closedRepos,
        openRepos,
        closedInitial,
        voiceCfg,
        { type: "clearMessages" },
      ],
      open,
      "/work/closed", // stale session scope
      pathsEqual,
    );
    // voiceConfigured is project-scoped: closed scope must drop it too.
    expect(kept.map((m) => m.type)).toEqual(["error", "repos", "clearMessages"]);
    expect(kept.find((m) => m.type === "repos")).toEqual(openRepos);
    expect(kept.some((m) => m.type === "voiceConfigured")).toBe(false);
  });

  it("mutation: without the filter a closed-project snapshot would leave intact", () => {
    const leaky = [closedChunk, closedRepos, closedInitial];
    // Old path: snapshotFrame(clientId, rawMsgs) with no gate.
    expect(leaky).toHaveLength(3);
    const scrubbed = filterAuthorizedOutbound(leaky, ["/work/open"], "/work/closed", pathsEqual);
    expect(scrubbed).toEqual([]);
  });

  it("refuses broadcastTo of conversation payload under a closed scope", () => {
    const logs: string[] = [];
    const uplink = makeUplink({
      auth: openAuth(["/work/open"]),
      log: (l) => logs.push(l),
    });
    uplink.start();
    const socket = wsMock.sockets[0];
    socket.emit("open");

    uplink.broadcastTo(["tab"], closedChunk, "/work/closed");
    expect(socket.sent.map(JSON.parse).filter((f: { t: string }) => f.t === "host-to")).toEqual([]);
    expect(logs.some((l) => l.includes("dropped messageChunk"))).toBe(true);

    uplink.broadcastTo(["tab"], closedChunk, "/work/open");
    expect(socket.sent.map(JSON.parse)).toContainEqual({
      t: "host-to",
      clientIds: ["tab"],
      msg: closedChunk,
    });
    uplink.dispose();
  });

  it("refuses broadcastTo when a recipient does not own the scope", () => {
    const logs: string[] = [];
    const scopes: Record<string, string> = {
      "tab-a": "/work/a",
      "tab-b": "/work/b",
    };
    const uplink = makeUplink({
      auth: {
        authorizedCwds: () => ["/work/a", "/work/b"],
        scopeCwdForClient: (id) => scopes[id],
        sameCwd: pathsEqual,
      },
      log: (l) => logs.push(l),
    });
    uplink.start();
    const socket = wsMock.sockets[0];
    socket.emit("open");

    // Caller incorrectly includes tab-b under /work/a — ownership filter drops it.
    uplink.broadcastTo(["tab-a", "tab-b"], closedChunk, "/work/a");
    const hostTo = socket.sent.map(JSON.parse).filter((f: { t: string }) => f.t === "host-to");
    expect(hostTo).toEqual([
      {
        t: "host-to",
        clientIds: ["tab-a"],
        msg: closedChunk,
      },
    ]);
    expect(logs.some((l) => l.includes("does not own scope") && l.includes("tab-b"))).toBe(true);

    // No owners at all → no write.
    socket.sent.length = 0;
    uplink.broadcastTo(["tab-b"], closedChunk, "/work/a");
    expect(socket.sent.map(JSON.parse).filter((f: { t: string }) => f.t === "host-to")).toEqual([]);
    uplink.dispose();
  });

  it("delivers a sibling project's rail preview to a tab that does not own it", () => {
    // The regression that put "Update Grok Build to preview" on the phone
    // against a fully current desktop: the rail asks for a preview of a project
    // the tab is NOT working in, the host answered, and the ownership filter
    // ate every answer because the frame's own cwd was passed as the delivery
    // scope. Frames that carry their own cwd are ABOUT a project, not payload
    // FROM the recipient's conversation.
    const logs: string[] = [];
    const preview: HostMsg = {
      type: "repoSessions",
      cwd: "/work/sibling",
      entries: [{ id: "s1", title: "In the other project", cwd: "/work/sibling" } as any],
      dots: {},
      total: 1,
    };
    const uplink = makeUplink({
      auth: {
        // Both projects are open; the tab is working in /work/a.
        authorizedCwds: () => ["/work/a", "/work/sibling"],
        scopeCwdForClient: () => "/work/a",
        sameCwd: pathsEqual,
      },
      log: (l) => logs.push(l),
    });
    uplink.start();
    const socket = wsMock.sockets[0];
    socket.emit("open");

    uplink.broadcastTo(["tab-a"], preview, "/work/sibling");
    expect(socket.sent.map(JSON.parse).filter((f: { t: string }) => f.t === "host-to")).toEqual([
      { t: "host-to", clientIds: ["tab-a"], msg: preview },
    ]);
    expect(logs.some((l) => l.includes("does not own scope"))).toBe(false);

    // Authorization is untouched: a project that is not open is still refused,
    // and the frame's OWN cwd is what decides — not the scope argument.
    socket.sent.length = 0;
    const closedPreview = { ...preview, cwd: "/work/closed", entries: [] } as HostMsg;
    uplink.broadcastTo(["tab-a"], closedPreview, "/work/closed");
    expect(socket.sent.map(JSON.parse).filter((f: { t: string }) => f.t === "host-to")).toEqual([]);
    uplink.dispose();
  });

  it("writes the authorized rows from a mixed repoSessions frame", () => {
    const logs: string[] = [];
    const uplink = makeUplink({
      auth: {
        authorizedCwds: () => ["/work/project"],
        scopeCwdForClient: () => "/work/other",
        sameCwd: pathsEqual,
      },
      log: (line) => logs.push(line),
    });
    uplink.start();
    const socket = wsMock.sockets[0];
    socket.emit("open");

    uplink.broadcastTo(["tab-a"], {
      type: "repoSessions",
      cwd: "/work/project",
      entries: [
        { id: "kept", title: "Kept", cwd: "/work/project" } as any,
        { id: "worktree", title: "Worktree", cwd: "/tmp/worktree" } as any,
      ],
      dots: { kept: "working", worktree: "needs-you" },
      total: 2,
    }, "/work/project");

    const [frame] = socket.sent.map(JSON.parse).filter((item: { t: string }) => item.t === "host-to");
    expect(frame.msg.entries.map((entry: { id: string }) => entry.id)).toEqual(["kept"]);
    expect(frame.msg.dots).toEqual({ kept: "working" });
    expect(frame.msg.total).toBe(1);
    expect(logs.some((line) => line.includes("filtered 1 unauthorized repoSessions entry"))).toBe(true);
    uplink.dispose();
  });

  it("filterRecipientsOwningScope is pure and mutation-checked", () => {
    const auth: RemoteUplinkAuth = {
      authorizedCwds: () => ["/a", "/b"],
      scopeCwdForClient: (id) => (id === "x" ? "/a" : "/b"),
      sameCwd: pathsEqual,
    };
    expect(filterRecipientsOwningScope(["x", "y"], "/a", auth)).toEqual(["x"]);
    expect(filterRecipientsOwningScope(["y"], "/a", auth)).toEqual([]);
    // Richer ownership (repo select vs session cwd).
    const rich: RemoteUplinkAuth = {
      ...auth,
      clientOwnsScope: (id, scope) => id === "y" && scope === "/a",
    };
    expect(filterRecipientsOwningScope(["x", "y"], "/a", rich)).toEqual(["y"]);

    // Mutation: without the filter, both ids would ship under a forged multi-client list.
    const withoutFilter = ["x", "y"];
    expect(withoutFilter).toContain("y");
    expect(filterRecipientsOwningScope(withoutFilter, "/a", auth)).not.toContain("y");
  });

  it("source gate: deliver/broadcastTo ownership filter is on the write path", () => {
    const src = fs.readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "remote-uplink.ts"),
      "utf8",
    );
    expect(src).toContain("filterRecipientsOwningScope");
    expect(src).toMatch(/deliver\([\s\S]*filterRecipientsOwningScope/);
    expect(src).toContain("does not own scope");
    // Sidebar wires clientOwnsScope for repo + session ownership.
    const sidebar = fs.readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "sidebar.ts"),
      "utf8",
    );
    expect(sidebar).toContain("clientOwnsScope:");
  });

  it("scrubs closed-project data out of the catch-up snapshot frame", () => {
    const logs: string[] = [];
    const uplink = makeUplink({
      auth: {
        authorizedCwds: () => ["/work/open"],
        // Tab still bound to closed session cwd (revoke race / stale mapping).
        scopeCwdForClient: () => "/work/closed",
        sameCwd: pathsEqual,
      },
      snapshot: () => [
        deviceOk,
        closedChunk,
        closedRepos,
        openRepos,
        { type: "clearMessages" },
        unboundInitial,
      ],
      log: (l) => logs.push(l),
    });
    uplink.start();
    const socket = wsMock.sockets[0];
    socket.emit("open");
    socket.emit("message", Buffer.from(JSON.stringify({ t: "client-ready", clientId: "tab-a" })));

    const snap = socket.sent.map(JSON.parse).find((f: { t: string }) => f.t === "snapshot");
    expect(snap).toBeDefined();
    expect(snap.msgs.map((m: HostMsg) => m.type)).toEqual([
      "error",
      "repos",
      "clearMessages",
      "initialState",
    ]);
    expect(snap.msgs.find((m: HostMsg) => m.type === "repos")).toEqual(openRepos);
    expect(logs.some((l) => l.includes("scrubbed"))).toBe(true);
    uplink.dispose();
  });

  it("mutation: snapshot path without uplink gate would deliver closed transcript", () => {
    // Documents the hole deliverRemote never covered: client-ready → snapshotFrame
    // used opts.snapshot() bytes directly. With the gate, closed chunks are gone.
    const raw = [closedChunk, deviceOk];
    const scopeClosed = "/work/closed";
    const withoutGate = raw; // old
    expect(withoutGate.some((m) => m.type === "messageChunk")).toBe(true);
    const withGate = filterAuthorizedOutbound(raw, ["/work/open"], scopeClosed, pathsEqual);
    expect(withGate.some((m) => m.type === "messageChunk")).toBe(false);
    expect(withGate).toEqual([deviceOk]);
  });
});

describe("saying \"still working\" while a turn is in flight", () => {
  // A cloud machine is suspended by its hypervisor about a minute after its
  // last interaction, and the hypervisor judges that from traffic, not from
  // what the machine thinks it is doing. A turn that spends four minutes
  // running a test suite sends nothing, so without this the machine freezes
  // mid-tool — the exact failure remote control exists to prevent.
  beforeEach(() => { wsMock.sockets.length = 0; });

  const openUplink = () => {
    const uplink = makeUplink();
    uplink.start();
    const ws = wsMock.sockets[wsMock.sockets.length - 1];
    ws.emit("open");
    ws.emit("message", '{"t":"self","deviceId":"desk"}');
    ws.sent.length = 0; // drop the hello
    return { uplink, ws };
  };

  it("beats immediately, then on the interval", () => {
    vi.useFakeTimers();
    try {
      const { uplink, ws } = openUplink();
      uplink.setWorking(true);
      // The first beat is not deferred: a turn can be over inside 30 seconds
      // and still have to survive its own tool call.
      expect(ws.sent.map((s: string) => JSON.parse(s).t)).toEqual(["working"]);
      vi.advanceTimersByTime(WORKING_HEARTBEAT_MS * 3);
      expect(ws.sent).toHaveLength(4);
      expect(ws.sent.every((s: string) => JSON.parse(s).t === "working")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops when the turn ends", () => {
    vi.useFakeTimers();
    try {
      const { uplink, ws } = openUplink();
      uplink.setWorking(true);
      uplink.setWorking(false);
      const after = ws.sent.length;
      vi.advanceTimersByTime(WORKING_HEARTBEAT_MS * 5);
      expect(ws.sent).toHaveLength(after);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not stack timers when re-asserted", () => {
    // Callers re-assert state rather than tracking transitions, so setWorking
    // runs on every session status change — a timer per call would be a beat
    // per status change forever.
    vi.useFakeTimers();
    try {
      const { uplink, ws } = openUplink();
      for (let i = 0; i < 10; i += 1) uplink.setWorking(true);
      expect(ws.sent).toHaveLength(1);
      vi.advanceTimersByTime(WORKING_HEARTBEAT_MS);
      expect(ws.sent).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("skips beats while the socket is down and resumes when it is back", () => {
    vi.useFakeTimers();
    try {
      const { uplink, ws } = openUplink();
      uplink.setWorking(true);
      ws.readyState = 3; // CLOSED
      vi.advanceTimersByTime(WORKING_HEARTBEAT_MS * 2);
      expect(ws.sent).toHaveLength(1);
      ws.readyState = 1;
      vi.advanceTimersByTime(WORKING_HEARTBEAT_MS);
      expect(ws.sent).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops beating when the uplink is disposed", () => {
    // Unlinking must not leave a timer writing to a dead socket for the rest of
    // the session.
    vi.useFakeTimers();
    try {
      const { uplink, ws } = openUplink();
      uplink.setWorking(true);
      uplink.dispose();
      const after = ws.sent.length;
      vi.advanceTimersByTime(WORKING_HEARTBEAT_MS * 5);
      expect(ws.sent).toHaveLength(after);
    } finally {
      vi.useRealTimers();
    }
  });

  it("survives a send that throws", () => {
    const { uplink, ws } = openUplink();
    ws.send = () => { throw new Error("socket gone"); };
    expect(() => uplink.setWorking(true)).not.toThrow();
  });
});
