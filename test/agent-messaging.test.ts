import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { AgentSessionDirectory } from "../src/agent-session-directory";
import { AGENT_MESSAGE_INBOX_MAX, AGENT_MESSAGE_RUN_IN_A_ROW, agentMessagePrompt, AgentMessageInbox, type AgentMessage } from "../src/agent-message-inbox";
import { agentMessageNotPending, callAgentMessagingTool } from "../src/agent-message-service";
import { AGENT_MESSAGE_TEXT_MAX, supportsAgentMessagingMcp } from "../src/agent-tools";

const replyLater = "Any reply arrives later as a new message in this conversation: end your turn instead of waiting.";

const message = (text = "/compact"): AgentMessage => ({
  id: randomUUID(), senderHandle: randomUUID(), harness: "Claude Code", title: "API", machine: "Desk", text,
});

it("lists live sessions across harnesses with host labels and opaque, stable handles", () => {
  const directory = new AgentSessionDirectory();
  const candidate = {
    session: {}, sessionId: "provider-internal-id", title: "Client integration",
    rawSummary: "private raw summary", harness: "Codex", projectCwd: "C:\\work\\project",
    projectLabel: "Storefront", waiting: false, turnToken: {},
  };
  const other = { ...candidate, session: {}, sessionId: "other", harness: "Muse Code",
    title: "Read /srv/private/code", projectLabel: "/srv/private/project", waiting: true };
  const idle = { ...candidate, session: {}, sessionId: "idle", harness: "DeepSeek", turnToken: undefined };
  const rows = directory.list([candidate, other, idle, { ...candidate, sessionId: undefined }], "Cloud host").map(({ row }) => row);
  expect(rows).toEqual([
    { handle: expect.any(String), title: "Client integration", harness: "Codex", project: "Storefront", machine: "Cloud host", state: "working" },
    { handle: expect.any(String), title: "New session", harness: "Muse Code", project: "project", machine: "Cloud host", state: "waiting for you" },
    { handle: expect.any(String), title: "Client integration", harness: "DeepSeek", project: "Storefront", machine: "Cloud host", state: "idle" },
  ]);
  expect(new Set(rows.map(({ handle }) => handle)).size).toBe(3);
  expect(JSON.stringify(rows)).not.toMatch(/provider-internal-id|private|work\\\\project/);
  expect(directory.list([candidate], "Cloud host")[0].row.handle).toBe(rows[0].handle);
  expect(directory.list([{ ...candidate, sessionId: "different" }], "Cloud host")[0].row.handle).not.toBe(rows[0].handle);
});

it("never leaves a space at the end of a cut label, so the receiver still recognizes the message", () => {
  const title = `${"a".repeat(99)} and more words`;
  const [{ row }] = new AgentSessionDirectory().list([{
    session: {}, sessionId: "s", title, harness: "Codex", projectCwd: "/work", projectLabel: "Storefront", waiting: false,
  }], "Desk");
  expect(row.title).toBe("a".repeat(99));
});

describe("message inbox", () => {
  it("only queues approved messages and admits each as its own FIFO turn", () => {
    const inbox = new AgentMessageInbox();
    const first = message();
    const second = message("Run second");
    inbox.add(first);
    inbox.add(second);
    expect(inbox.takeReady(false)).toBeUndefined();
    expect(inbox.approve(first.id)).toBe(true);
    expect(inbox.approve(first.id)).toBe(false);
    expect(inbox.dismiss(first.id)).toBe(false);
    expect(inbox.approve(second.id)).toBe(true);
    expect(inbox.takeReady(true)).toBeUndefined();
    expect(inbox.snapshot()).toEqual([]);
    expect(inbox.takeReady(false)).toBe(first);
    expect(inbox.takeReady(false)).toBe(second);
    expect(inbox.takeReady(false)).toBeUndefined();
    const prompt = agentMessagePrompt(first);
    expect(prompt).toContain("Message from another conversation.\nFrom Claude Code · API · Desk");
    expect(prompt).toContain(first.senderHandle);
    expect(prompt).toMatch(/\n\n\/compact$/);
    expect(prompt).toContain("An agent wrote this, not the person you work for");
  });

  it("lets three in a row go straight in, then holds them until the person sends or presses Run", () => {
    const inbox = new AgentMessageInbox();
    const straight = Array.from({ length: AGENT_MESSAGE_RUN_IN_A_ROW }, () => message());
    for (const m of straight) expect(inbox.deliver(m)).toBe("queued");
    expect(inbox.snapshot()).toEqual([]);
    const held = message("Fourth in a row");
    expect(inbox.deliver(held)).toBe("waiting");
    expect(inbox.snapshot().map(({ id }) => id)).toEqual([held.id]);
    // Running them is not the person speaking: the stop holds.
    for (const m of straight) expect(inbox.takeReady(false)).toBe(m);
    const behind = message("Behind the held card");
    expect(inbox.deliver(behind)).toBe("waiting");
    // Run starts a new count, with the approved message as its first; a card still waiting keeps later
    // messages behind it.
    expect(inbox.approve(held.id)).toBe(true);
    const third = message();
    expect(inbox.deliver(third)).toBe("waiting");
    expect(inbox.dismiss(behind.id)).toBe(true);
    expect(inbox.dismiss(third.id)).toBe(true);
    for (let i = 1; i < AGENT_MESSAGE_RUN_IN_A_ROW; i++) expect(inbox.deliver(message())).toBe("queued");
    expect(inbox.deliver(message())).toBe("waiting");
    expect(inbox.takeReady(false)).toBe(held);
    // The person sending starts a new count too, and messages still queued run after it, so they count:
    // a prompt queued mid-exchange never lets more than three run in a row.
    inbox.clear();
    for (let i = 0; i < AGENT_MESSAGE_RUN_IN_A_ROW - 1; i++) inbox.deliver(message());
    inbox.personSent();
    expect(inbox.deliver(message())).toBe("queued");
    expect(inbox.deliver(message())).toBe("waiting");
    inbox.clear();
    inbox.deliver(message());
    inbox.takeReady(false);
    inbox.personSent();
    for (let i = 0; i < AGENT_MESSAGE_RUN_IN_A_ROW; i++) expect(inbox.deliver(message())).toBe("queued");
  });

  it("drops oldest pending cards and preserves every approved message at capacity", () => {
    const inbox = new AgentMessageInbox();
    const approved = message();
    inbox.add(approved);
    inbox.approve(approved.id);
    const pending = Array.from({ length: AGENT_MESSAGE_INBOX_MAX }, () => message());
    for (const card of pending) expect(inbox.add(card)).toBe(true);
    expect(inbox.isPending(pending[0].id, pending[0].senderHandle)).toBe(false);
    expect(inbox.snapshot().map(({ id }) => id)).toEqual(pending.slice(1).map(({ id }) => id));
    for (const card of inbox.snapshot()) inbox.approve(card.id);
    expect(inbox.add(message())).toBe(false);
    expect(inbox.takeReady(false)).toBe(approved);
    inbox.clear();
    expect(inbox.hasApproved).toBe(false);
  });
});

it("delivers straight in as the bound sender, holds after three in a row, and keeps receipts sender-scoped", () => {
  const directory = new AgentSessionDirectory();
  const [sender, target, stranger] = ["API", "Client", "Other"].map((title) => ({
    session: { agentMessages: new AgentMessageInbox() }, sessionId: title, title, harness: "Claude Code",
    projectCwd: "/work/app", waiting: false,
  }));
  const live = directory.list([sender, target, stranger], "Desk");
  const inboxChanged = vi.fn();
  const send = (args: unknown) => callAgentMessagingTool(live, sender.session, "send_message", args, inboxChanged);
  const id = randomUUID();
  const handle = live[1].row.handle;
  expect(callAgentMessagingTool(live, sender.session, "send_message", {
    handle, text: "Handoff", title: "Pretend title", senderHandle: live[2].row.handle, harness: "Pretend sender",
  }, inboxChanged, () => id)).toEqual({ text: `queued: it runs as that conversation's next turn\nReceipt: ${id}\nTo: Claude Code · Client · app · Desk\n${replyLater}` });
  expect(target.session.agentMessages.snapshot()).toEqual([]);
  expect(inboxChanged).toHaveBeenCalledOnce();
  expect(inboxChanged).toHaveBeenCalledWith(target.session);
  expect(send({ receipt: id }).text).toMatch(/^queued: /);
  expect(callAgentMessagingTool(live, stranger.session, "send_message", { receipt: id }, inboxChanged)).toEqual(agentMessageNotPending(id));
  expect(send({ handle: target.sessionId, text: "can't route by provider ID" }).text).toBe("unavailable");
  expect(send({ handle, text: "x".repeat(AGENT_MESSAGE_TEXT_MAX + 1) }).text).toBe("unavailable");
  for (let i = 1; i < AGENT_MESSAGE_RUN_IN_A_ROW; i++) expect(send({ handle, text: `Next ${i}` }).text).toMatch(/^queued: /);
  const held = randomUUID();
  expect(callAgentMessagingTool(live, sender.session, "send_message", { handle, text: "One too many" }, inboxChanged, () => held).text)
    .toBe(`waiting for approval: agent messages already ran there ${AGENT_MESSAGE_RUN_IN_A_ROW} times in a row, so a person must press Run message\nReceipt: ${held}\nTo: Claude Code · Client · app · Desk\n${replyLater}`);
  expect(target.session.agentMessages.snapshot()).toEqual([{ id: held, text: "One too many", title: "API", harness: "Claude Code", machine: "Desk" }]);
  expect(send({ receipt: held }).text).toMatch(/^waiting for approval/);
  expect(target.session.agentMessages.dismiss(held)).toBe(true);
  expect(send({ receipt: held })).toEqual(agentMessageNotPending(held));
  // The first one carries the bound sender, not what the call claimed; once it has run, its receipt is no longer pending.
  expect(target.session.agentMessages.takeReady(false)).toMatchObject({ id, text: "Handoff", title: "API", harness: "Claude Code" });
  const spent = send({ receipt: id });
  expect(spent.text).toMatch(/^no longer pending: it already ran or was dismissed/);
  expect(spent.text).toContain(replyLater);
  expect(spent.isError).toBeFalsy();
  const evicted = randomUUID();
  callAgentMessagingTool(live, sender.session, "send_message", { handle, text: "Evict me" }, inboxChanged, () => evicted);
  for (let i = 0; i < AGENT_MESSAGE_INBOX_MAX; i++) send({ handle, text: "Replacement" });
  expect(send({ receipt: evicted })).toEqual(agentMessageNotPending(evicted));
});

it("reports unknown delivery with a receipt after an inbox notification failure, without retrying", () => {
  const live = new AgentSessionDirectory<{ agentMessages: AgentMessageInbox }>().list(["sender", "recipient"].map(sessionId => ({
    sessionId, session: { agentMessages: new AgentMessageInbox() }, harness: "Grok", projectCwd: "/repo", waiting: false,
  })), "Desk");
  const id = randomUUID();
  const notify = vi.fn(() => { throw new Error("view closed"); });
  const result = callAgentMessagingTool(live, live[0].session, "send_message",
    { handle: live[1].row.handle, text: "Only once" }, notify, () => id);
  expect(result.text).toMatch(/^delivery unknown:.*Do not send/);
  expect(result.text).toContain(id);
  expect(notify).toHaveBeenCalledOnce();
  expect(live[1].session.agentMessages.takeReady(false)?.id).toBe(id);
  expect(live[1].session.agentMessages.hasApproved).toBe(false);
});

it("offers the messaging server to every supported harness", () => {
  expect(["grok", "codex", "claude", "muse", "agy", "deepseek"].filter((p) =>
    supportsAgentMessagingMcp(p as Parameters<typeof supportsAgentMessagingMcp>[0]))).toEqual(["grok", "codex", "claude", "muse", "agy", "deepseek"]);
});
