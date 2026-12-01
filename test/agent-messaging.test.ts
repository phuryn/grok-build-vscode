import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { AgentSessionDirectory } from "../src/agent-session-directory";
import { AGENT_MESSAGE_INBOX_MAX, agentMessagePrompt, AgentMessageInbox, type AgentMessage } from "../src/agent-message-inbox";
import { callAgentMessagingTool } from "../src/agent-message-service";
import { AGENT_MESSAGE_TEXT_MAX, supportsAgentMessagingMcp } from "../src/agent-tools";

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
    expect(prompt).toContain("Message from another AFK Pilot conversation.\nFrom Claude Code · API · Desk");
    expect(prompt).toContain(first.senderHandle);
    expect(prompt).toMatch(/\n\n\/compact$/);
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

it("uses the bound sender, keeps receipts sender-scoped and reports removed cards unavailable", () => {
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
  }, inboxChanged, () => id)).toEqual({ text: `waiting for approval\nReceipt: ${id}` });
  expect(target.session.agentMessages.snapshot()).toEqual([{ id, text: "Handoff", title: "API", harness: "Claude Code", machine: "Desk" }]);
  expect(inboxChanged).toHaveBeenCalledOnce();
  expect(inboxChanged).toHaveBeenCalledWith(target.session);
  expect(send({ receipt: id }).text).toContain("waiting for approval");
  expect(callAgentMessagingTool(live, stranger.session, "send_message", { receipt: id }, inboxChanged).text).toBe("unavailable");
  expect(send({ handle: target.sessionId, text: "can't route by provider ID" }).text).toBe("unavailable");
  expect(send({ handle, text: "x".repeat(AGENT_MESSAGE_TEXT_MAX + 1) }).text).toBe("unavailable");
  expect(target.session.agentMessages.dismiss(id)).toBe(true);
  expect(send({ receipt: id }).text).toBe("unavailable");
  expect(target.session.agentMessages.takeReady(false)).toBeUndefined();
  const evicted = message();
  callAgentMessagingTool(live, sender.session, "send_message", { handle, text: "Evict me" }, inboxChanged, () => evicted.id);
  for (let i = 0; i < AGENT_MESSAGE_INBOX_MAX; i++) send({ handle, text: "Replacement" });
  expect(send({ receipt: evicted.id }).text).toBe("unavailable");
});

it("advertises the server on every harness except Muse, which cannot start it yet", () => {
  expect(["grok", "codex", "claude", "muse", "agy", "deepseek"].filter((p) =>
    supportsAgentMessagingMcp(p as Parameters<typeof supportsAgentMessagingMcp>[0]))).toEqual(["grok", "codex", "claude", "agy", "deepseek"]);
});
