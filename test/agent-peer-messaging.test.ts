import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { AgentMessageInbox, agentMessagePrompt } from "../src/agent-message-inbox";
import { agentMessageNotPending } from "../src/agent-message-service";
import { AgentPeerMessaging } from "../src/agent-peer-messaging";
import { AgentSessionDirectory, type AgentSessionRow } from "../src/agent-session-directory";
import { WEBVIEW_MESSAGE_TYPES } from "../src/protocol";
import type { PeerHost } from "../src/remote-frames";
import { RemotePeerConnection } from "../src/remote-peer";
import { allowPeerRequest } from "../src/remote-policy";

type Session = { agentMessages: AgentMessageInbox };

function session(harness: string, title: string) {
  return {
    session: { agentMessages: new AgentMessageInbox() }, sessionId: randomUUID(), harness, title,
    projectCwd: "/private/path/Repo", projectLabel: "Repo", waiting: false, readOnly: false,
  };
}

function network() {
  const peers = new Map<string, { host: PeerHost; channel: RemotePeerConnection }>();
  const writes: Array<{ from: string; to: string; envelope: string }> = [];
  let blockedSource: string | undefined;
  const add = (deviceId: string, displayName: string, candidates: ReturnType<typeof session>[],
    directory = new AgentSessionDirectory<Session>()) => {
    const live = () => directory.list(candidates, "Local label");
    const changed = vi.fn();
    const messaging = new AgentPeerMessaging(live, () => channel, changed);
    let channel: RemotePeerConnection;
    const reconnect = () => {
      channel?.close();
      channel = new RemotePeerConnection(() => deviceId, ({ to, id, envelope }) => {
        writes.push({ from: deviceId, to, envelope });
        if (deviceId !== blockedSource) peers.get(to)?.channel.accept({ t: "peer-message", from: deviceId, id, envelope });
        return true;
      }, (from, id, request) => messaging.receive(from, id, request));
      const host = { deviceId, name: displayName, key: channel.publicKey };
      peers.set(deviceId, { host, channel });
      for (const [owner, { channel }] of peers) {
        channel.accept({
          t: "peer-roster",
          peers: [...peers.values()].map(({ host }) => host).filter(host => host.deviceId !== owner),
        });
      }
    };
    reconnect();
    return { messaging, get channel() { return channel; }, get host() { return peers.get(deviceId)!.host; },
      changed, live, reconnect, directory };
  };
  return { add, writes, block: (deviceId?: string) => { blockedSource = deviceId; } };
}

const receiptFrom = (text: string) => /^Receipt: (.+)$/m.exec(text)?.[1];
const rowsFrom = (text: string) => JSON.parse(text) as AgentSessionRow[];

it("reuses send, receipt and reply handles across a reconnect only for the original live conversation and device", async () => {
  const wire = network();
  const lead = session("Grok", "Lead");
  const chat = session("Claude", "Review");
  const leads = [lead];
  const remote = [chat];
  const desk = wire.add("desk", "Desk", leads);
  const cloud = wire.add("cloud", "Cloud", remote);
  const selected = rowsFrom((await desk.messaging.call(lead.session, "list_sessions", {})).text)
    .find(row => row.machine === "Cloud")!.handle;
  const send = () => desk.messaging.call(lead.session, "send_message", { handle: selected, text: "Review this" });
  const receipt = receiptFrom((await send()).text);
  expect(typeof receipt).toBe("string");
  cloud.reconnect();
  expect((await desk.messaging.call(lead.session, "send_message", { receipt })).text).toContain("queued");
  expect((await send()).text).toContain("queued");
  // The receiving host survives a desk reconnect and still holds its own opaque reply handle.
  const reply = chat.session.agentMessages.takeReady(false)!.senderHandle;
  desk.reconnect();
  expect((await cloud.messaging.call(chat.session, "send_message", { handle: reply, text: "Done" })).text).toContain("queued");
  remote.splice(0, 1, session("Claude", "Review"));
  cloud.reconnect();
  const other = wire.add("other", "Other", [chat], cloud.directory);
  expect((await send()).text).toContain("unavailable");
  expect(remote[0].session.agentMessages.snapshot()).toHaveLength(0);
  expect(other.changed).not.toHaveBeenCalled();
});

it("admits exactly the three peer requests and blocks the complete browser vocabulary", () => {
  for (const type of ["list_sessions", "deliver", "receipt"]) expect(allowPeerRequest(type)).toBe(true);
  const live = vi.fn(() => []);
  const service = new AgentPeerMessaging(live, () => undefined, vi.fn());
  const peer = { deviceId: "dev", name: "Peer", key: "" };
  for (const type of [...WEBVIEW_MESSAGE_TYPES, "reply", "listSessions", "toString", "__proto__", null, 1]) {
    expect(allowPeerRequest(type)).toBe(false);
    expect(service.receive(peer, randomUUID(), { type })).toBeUndefined();
  }
  expect(live).not.toHaveBeenCalled();
});

it("lists peers in parallel, reads all bounded pages, hides local-only rows and omits a timed-out peer", async () => {
  vi.useFakeTimers();
  try {
    const wire = network();
    const sender = session("Claude Code", "Desk chat");
    const local = wire.add("desk-private-id", "Desk", [sender]);
    const remote = Array.from({ length: 65 }, (_, i) => session("Codex", `Cloud chat ${i}`));
    remote.push({ ...session("Codex", "Local only"), readOnly: true });
    const cloud = wire.add("cloud-private-id", "Cloud instance", remote);
    wire.add("slow", "Unresponsive", []);
    wire.block("slow");

    const list = local.messaging.call(sender.session, "list_sessions", {});
    expect(wire.writes.filter(({ from }) => from === "desk-private-id").map(({ to }) => to))
      .toEqual(["cloud-private-id", "slow"]);
    await vi.advanceTimersByTimeAsync(1_000);
    const result = await list;
    const rows = rowsFrom(result.text);
    expect(rows).toHaveLength(66);
    expect(rows[0]).toMatchObject({ title: "Desk chat", machine: "Local label" });
    expect(rows.filter(row => row.machine === "Cloud instance")).toHaveLength(65);
    expect(result.text).not.toMatch(/private-id|\/private\/path|Local only|Unresponsive/);
    for (const { row } of cloud.live()) expect(result.text).not.toContain(row.handle);
    expect(wire.writes.filter(({ from, to }) => from === "desk-private-id" && to === "cloud-private-id")).toHaveLength(2);
  } finally { vi.useRealTimers(); }
});

it("uses the recipient inbox for queued and held receipts and deduplicates a retransmission after it runs", async () => {
  const wire = network();
  const sender = session("Claude Code", "Desk chat");
  const stranger = session("Codex", "Another conversation");
  const recipient = session("Muse Code", "Cloud chat");
  const desk = wire.add("desk", "Desk", [sender, stranger]);
  const cloud = wire.add("cloud", "Cloud instance", [recipient]);
  const target = rowsFrom((await desk.messaging.call(sender.session, "list_sessions", {})).text).at(-1)!;
  const receipts: string[] = [];
  for (let i = 0; i < 4; i++) {
    const result = await desk.messaging.call(sender.session, "send_message", { handle: target.handle, text: `Message ${i}` });
    expect(result.text).toMatch(i < 3 ? /^queued:/ : /^waiting for approval:/);
    expect(result.text).toContain("To: Muse Code · Cloud chat · Repo · Cloud instance");
    receipts.push(receiptFrom(result.text)!);
  }
  const inbox = recipient.session.agentMessages;
  const from = desk.live()[0].row;
  const message = {
    type: "deliver", senderHandle: from.handle, handle: cloud.live()[0].row.handle,
    text: "Message 0", title: from.title, harness: from.harness,
  };
  expect(await desk.channel.request("cloud", message, 100, receipts[0]))
    .toMatchObject({ kind: "reply", value: { delivery: "queued" } });
  expect(cloud.changed).toHaveBeenCalledTimes(4);
  expect(await desk.messaging.call(stranger.session, "send_message", { receipt: receipts[0] })).toEqual(agentMessageNotPending(receipts[0]));
  const check = (receipt: string) => desk.messaging.call(sender.session, "send_message", { receipt });
  expect((await check(receipts[0])).text).toMatch(/^queued:/);
  expect((await check(receipts[3])).text).toMatch(/^waiting for approval:/);
  expect(inbox.takeReady(false)?.text).toBe("Message 0");
  expect(await desk.channel.request("cloud", message, 100, receipts[0]))
    .toEqual({ kind: "reply", value: { delivery: "unavailable" } });
  expect(cloud.changed).toHaveBeenCalledTimes(4);
  expect(await check(receipts[0])).toEqual(agentMessageNotPending(receipts[0]));
  expect(inbox.snapshot()).toEqual([expect.objectContaining({ text: "Message 3" })]);
  expect(inbox.dismiss(inbox.snapshot()[0].id)).toBe(true);
  expect(await check(receipts[3])).toEqual(agentMessageNotPending(receipts[3]));
  expect(inbox.takeReady(false)?.text).toBe("Message 1");
  expect(inbox.takeReady(false)?.text).toBe("Message 2");
  expect(inbox.takeReady(false)).toBeUndefined();
  expect(wire.writes.every(({ envelope }) => !envelope.includes("Message 0"))).toBe(true);
});

it("round-trips an opaque reply handle without listing on the receiving host", async () => {
  const wire = network();
  const deskChat = session("Claude Code", "Desk chat");
  const cloudChat = session("Codex", "Cloud chat");
  const desk = wire.add("desk", "Desk machine", [deskChat]);
  const cloud = wire.add("cloud", "Cloud machine", [cloudChat]);
  const target = rowsFrom((await desk.messaging.call(deskChat.session, "list_sessions", {})).text).at(-1)!;
  expect((await desk.messaging.call(deskChat.session, "send_message", { handle: target.handle, text: "Please reply" })).text).toMatch(/^queued:/);
  const delivered = cloudChat.session.agentMessages.takeReady(false)!;
  expect(delivered.senderHandle).not.toBe(desk.live()[0].row.handle);
  expect(agentMessagePrompt(delivered)).toContain("From Claude Code · Desk chat · Desk machine");
  expect(agentMessagePrompt(delivered)).toContain(`sender's handle ${delivered.senderHandle}`);
  expect((await cloud.messaging.call(cloudChat.session, "send_message", { handle: delivered.senderHandle, text: "Here is the reply" })).text)
    .toContain("To: Claude Code · Desk chat · Repo · Desk machine");
  const reply = deskChat.session.agentMessages.takeReady(false)!;
  expect(reply.senderHandle).toBe(target.handle);
  expect(agentMessagePrompt(reply)).toContain("From Codex · Cloud chat · Cloud machine");
  expect(reply.text).toBe("Here is the reply");
});

it("returns a checkable receipt after a lost acknowledgment without retrying delivery", async () => {
  vi.useFakeTimers();
  try {
    const wire = network();
    const sender = session("Claude Code", "Desk chat");
    const recipient = session("Codex", "Cloud chat");
    const desk = wire.add("desk", "Desk", [sender]);
    const cloud = wire.add("cloud", "Cloud", [recipient]);
    const handle = rowsFrom((await desk.messaging.call(sender.session, "list_sessions", {})).text).at(-1)!.handle;
    wire.block("cloud");
    const call = desk.messaging.call(sender.session, "send_message", { handle, text: "One delivery" });
    await vi.advanceTimersByTimeAsync(3_000);
    const result = await call;
    expect(result.text).toMatch(/^delivery unknown: the other machine did not answer in time/);
    expect(result.text).toMatch(/no longer pending can mean it already ran, so do not send it again/);
    expect(result.isError).toBeFalsy();
    const receipt = receiptFrom(result.text);
    expect(receipt).toBeTruthy();
    expect(wire.writes.filter(({ from }) => from === "desk")).toHaveLength(2);
    expect(cloud.changed).toHaveBeenCalledTimes(1);
    wire.block();
    expect((await desk.messaging.call(sender.session, "send_message", { receipt })).text).toMatch(/^queued:/);
    expect(cloud.changed).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); }
});

it("refuses a peer message while this host is about to exit, so nothing is acknowledged and then lost", () => {
  const recipient = session("Codex", "Cloud chat");
  const directory = new AgentSessionDirectory<Session>();
  const live = () => directory.list([recipient], "Cloud");
  let accepting = false;
  const changed = vi.fn();
  const messaging = new AgentPeerMessaging(live, () => undefined, changed, () => accepting);
  const handle = live()[0].row.handle;
  const from = { deviceId: "desk", name: "Desk", key: "k" } as PeerHost;
  const deliver = () => messaging.receive(from, randomUUID(), {
    type: "deliver", handle, text: "Hello", senderHandle: randomUUID(), harness: "Claude Code", title: "Desk chat",
  });
  expect(deliver()).toEqual({ delivery: "unavailable" });
  expect(recipient.session.agentMessages.takeReady(false)).toBeUndefined();
  expect(changed).not.toHaveBeenCalled();
  accepting = true;
  expect(deliver()).toMatchObject({ delivery: "queued" });
  expect(changed).toHaveBeenCalledTimes(1);
});
