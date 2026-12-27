import { describe, expect, it } from "vitest";
import { AgentMessageInbox } from "../src/agent-message-inbox";
import { callAgentMessagingTool } from "../src/agent-message-service";
import { AgentSessionDirectory } from "../src/agent-session-directory";
import { matchChatMentions, presentChatMentions } from "../src/chat-mentions";

describe("chat mentions", () => {
  it("selects between identical titles and never retargets a closed, replaced or restarted chat", () => {
    const directory = new AgentSessionDirectory<{ agentMessages: AgentMessageInbox }>();
    const lead = { agentMessages: new AgentMessageInbox() };
    const selected = { agentMessages: new AgentMessageInbox() };
    const other = { agentMessages: new AgentMessageInbox() };
    const candidate = (session: typeof lead, sessionId: string, lifetime = session) => ({
      session, sessionId, lifetime, title: "Checkout totals", harness: "Claude Code", projectCwd: "/code/store", waiting: false,
    });
    const sender = candidate(lead, "lead");
    const target = candidate(selected, "target");
    const duplicate = candidate(other, "duplicate");
    const live = directory.list([sender, target, duplicate], "This machine");
    const [mention, sibling] = matchChatMentions(live.slice(1).map(entry => entry.row), [], "check");
    expect(mention.title).toBe(sibling.title);
    expect(mention.handle).not.toBe(sibling.handle);
    const send = (rows: typeof live) => callAgentMessagingTool(rows, lead, "send_message",
      { handle: mention.handle, text: "The field is called promoCode." }, () => {});
    expect(send(live).text).toContain("queued");
    expect(selected.agentMessages.takeReady(false)?.text).toContain("promoCode");
    for (const rows of [
      directory.list([sender, duplicate], "This machine"),
      directory.list([sender, { ...target, lifetime: {} }, duplicate], "This machine"),
      new AgentSessionDirectory<typeof lead>().list([sender, target, duplicate], "This machine"),
    ]) {
      expect(send(rows)).toMatchObject({ text: "unavailable", isError: true });
      expect(other.agentMessages.hasApproved).toBe(false);
    }
  });

  it("keeps handles out of legacy queue text and split replay chunks", () => {
    const handle = "11111111-1111-4111-8111-111111111111";
    const wire = `Tell @Checkout totals<afk-chat-mention handle="${handle}" length="16"/> about promoCode.`;
    const text = "Tell @Checkout totals about promoCode.";
    expect(presentChatMentions({ type: "queuedSends", items: [wire], queued: [{ text: wire }] }))
      .toEqual({ type: "queuedSends", items: [text], queued: [{ text, chatMentionText: wire }] });
    const split = wire.indexOf(handle) + 10;
    expect(presentChatMentions({ type: "historyBatch", messages: [
      { type: "userMessageChunk", text: wire.slice(0, split) },
      { type: "userMessageChunk", text: wire.slice(split) },
    ] })).toEqual({ type: "historyBatch", messages: [{ type: "userMessageChunk", text, chatMentionText: wire }] });
  });
});
