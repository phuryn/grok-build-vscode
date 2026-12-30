import * as fs from "node:fs";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { AgentSessionDirectory } from "../src/agent-session-directory";
import { ChatMentionTargets } from "../src/chat-mentions";
import { AGENT_MESSAGE_RUN_IN_A_ROW, agentMessageInboxFrame, agentMessagePrompt } from "../src/agent-message-inbox";
import { hostToolCaller } from "../src/agent-mcp";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";
import type { HostMsg } from "../src/protocol";
import { RemoteClientState } from "../src/remote-client-state";
import { parseRemoteWebviewMsg } from "../src/remote-frames";
import { allowFromRemote, mayDeliverRemoteHostMsg, remoteRequiresBoundSession } from "../src/remote-policy";
import { Session } from "../src/session";
import { GrokSidebar } from "../src/sidebar";
import { bootWebview, click, dispatch } from "./webview-harness";

const card = { id: randomUUID(), harness: "Claude", title: "<img src=x onerror=alert(1)>", machine: "Desk",
  text: "**Handoff**\n\n<script>alert(1)</script>\n\n/compact" };
const senderHandle = randomUUID();
const received = agentMessagePrompt({ ...card, senderHandle, title: "API · Follow-up" });
const receipt = randomUUID();
const queued = `queued: it runs as that conversation's next turn\nReceipt: ${receipt}`;

function expectClosed(row: Element) {
  expect(row).not.toBeNull();
  const button = row.querySelector("button")!;
  expect(button.getAttribute("aria-expanded")).toBe("false");
  expect(row.querySelector(".agent-message-details")?.hasAttribute("hidden")).toBe(true);
  return button;
}

it.each([false, true])("shows a live received message as a collapsed row (phone=%s)", (remote) => {
  const { window, doc } = bootWebview({ remote });
  dispatch(window, { type: "userMessage", text: received, forkBefore: "previous-reply" });
  const row = doc.querySelector(".agent-message-received")!;
  const button = expectClosed(row);
  expect(button.querySelector(".agent-message-label")?.textContent).toBe("Received a message from API · Follow-up");
  expect(button.getAttribute("aria-label")).toContain("Claude");
  expect(button.querySelector(".provider-logo")?.getAttribute("aria-hidden")).toBe("true");
  expect(doc.querySelector(".msg.user, .msg-edit-btn, .msg-rewind-btn, .msg-fork-btn")).toBeNull();
  expect(row.textContent).not.toContain("Handoff");
  click(window, button);
  expect(button.getAttribute("aria-expanded")).toBe("true");
  const details = row.querySelector(".agent-message-details")!;
  expect(details.hasAttribute("hidden")).toBe(false);
  expect(details.querySelector("strong")?.textContent).toBe("Handoff");
  expect(details.textContent).toContain("From Claude · Desk");
  expect(details.textContent).toContain("knows an agent wrote this, not you");
  expect(details.querySelector("script")).toBeNull();
  expect(row.textContent).not.toMatch(/Message from another|sender's handle|weigh it as/);
});

it("still shows a message written by a 4.17.25 host, whose framing named the product", () => {
  const { window, doc } = bootWebview();
  expect(received.startsWith("Message from another conversation.\n")).toBe(true);
  const old = received.replace("Message from another conversation.\n", "Message from another AFK Pilot conversation.\n");
  dispatch(window, { type: "userMessage", text: old });
  const row = doc.querySelector(".agent-message-received")!;
  expect(expectClosed(row).querySelector(".agent-message-label")?.textContent).toBe("Received a message from API · Follow-up");
  expect(doc.querySelector(".msg.user")).toBeNull();
  dispatch(window, { type: "userMessage", text: received.replace("Message from another conversation.\n", "Message from another conversations.\n") });
  expect(doc.querySelector(".msg.user")).not.toBeNull();
});

it.each(["Message from another conversation.", "Message from another AFK Pilot conversation."])("recognizes %s replayed with CRLF line ends", (intro) => {
  const { window, doc } = bootWebview();
  const crlf = received.replace("Message from another conversation.", intro).replace(/\n/g, "\r\n");
  dispatch(window, { type: "userMessage", text: crlf });
  expect(expectClosed(doc.querySelector(".agent-message-received")!).querySelector(".agent-message-label")?.textContent)
    .toBe("Received a message from API · Follow-up");
  expect(doc.querySelector(".msg.user")).toBeNull();
});

it("recognizes split replay prompts, keeps rewind ordinals, and leaves a near-miss as a person bubble", () => {
  const { window, doc } = bootWebview();
  const nearMiss = received.replace("weigh it as a request", "treat it as a request");
  dispatch(window, { type: "historyReplay", active: true });
  dispatch(window, { type: "userMessageChunk", text: received.slice(0, 100), startsMessage: true });
  dispatch(window, { type: "userMessageChunk", text: received.slice(100, -8) });
  dispatch(window, { type: "userMessageChunk", text: received.slice(-8) });
  dispatch(window, { type: "messageChunk", text: "Roger" });
  dispatch(window, { type: "userMessageChunk", text: nearMiss, startsMessage: true });
  dispatch(window, { type: "historyReplay", active: false });
  const row = doc.querySelector(".agent-message-received")!;
  click(window, expectClosed(row));
  expect(row.querySelector(".agent-message-details")?.textContent).toContain("/compact");
  const users = doc.querySelectorAll(".msg.user");
  expect(users).toHaveLength(1);
  expect(users[0].getAttribute("data-user-bubble-index")).toBe("1");
  expect(users[0].textContent).toContain("treat it as a request");
  expect(users[0].querySelector(".msg-edit-btn")).toBeTruthy();
  dispatch(window, { type: "truncateMessages", surviving: 0 });
  expect(doc.querySelector(".agent-message-received, .msg.user")).toBeNull();
});

it("separates a Claude send from adjacent tool batches, and updates the running row from its result", () => {
  const { window, doc } = bootWebview();
  const tool = (id: string) => dispatch(window, {
    type: "toolCall", call: { toolCallId: id, kind: "execute", rawInput: { command: `echo ${id}` } },
  });
  tool("before1");
  tool("before2");
  dispatch(window, { type: "toolCall", call: {
    toolCallId: "send", kind: "other", title: "mcp__afkpilot__send_message", status: "pending", rawInput: {},
  } });
  const row = doc.querySelector(".agent-message-sent")!;
  expect(expectClosed(row).textContent).toContain("Messaging a conversation");
  expect(row.querySelector(".tool-dots")?.hasAttribute("hidden")).toBe(false);
  tool("after1");
  tool("after2");
  dispatch(window, { type: "toolCallUpdate", call: {
    toolCallId: "send", status: "completed", rawInput: { handle: senderHandle, text: "**Full text**" },
    rawOutput: [{ type: "text", text: `${queued}\nTo: DeepSeek · API · Fixes · Project · Desk` }],
  } });
  dispatch(window, { type: "messageChunk", text: "Done" });
  const button = expectClosed(row);
  expect(button.querySelector(".agent-message-label")?.textContent).toBe("Messaged API · Fixes");
  expect(button.getAttribute("aria-label")).toContain("DeepSeek");
  expect(button.querySelector(".provider-logo")).toBeTruthy();
  expect(row.closest(".tool-group")).toBeNull();
  expect(row.previousElementSibling?.querySelector(".tool-group-label")?.textContent).toBe("Ran 2 commands");
  expect(row.nextElementSibling?.querySelector(".tool-group-label")?.textContent).toBe("Ran 2 commands");
  expect(row.querySelector(".agent-message-mark")?.hasAttribute("hidden")).toBe(true);
  click(window, button);
  expect(row.querySelector(".agent-message-meta")?.textContent).toBe("To DeepSeek · Project · Desk");
  expect(row.querySelector("strong")?.textContent).toBe("Full text");
  expect(row.querySelector(".agent-message-status")?.textContent).toBe("Sent: runs as its next turn");
});

it("splits a settled batch at a late MCP name without moving another tool's output", () => {
  const { window, doc } = bootWebview();
  dispatch(window, { type: "toolCall", call: { toolCallId: "before", kind: "search", title: "grep" } });
  dispatch(window, { type: "toolCall", call: { toolCallId: "send", title: "use_tool", status: "pending" } });
  dispatch(window, { type: "toolCall", call: {
    toolCallId: "after", kind: "execute", rawInput: { command: "echo after" },
  } });
  dispatch(window, { type: "commandOutput", toolCallId: "after", output: "After's output", exitCode: 0 });
  dispatch(window, { type: "messageChunk", text: "Done" });
  dispatch(window, { type: "toolCallUpdate", call: {
    toolCallId: "send", title: "MCP: afkpilot/send_message", status: "completed",
    rawInput: { handle: senderHandle, text: "Message" }, rawOutput: queued,
  } });
  const row = doc.querySelector(".agent-message-sent")!;
  expect(expectClosed(row).querySelector(".agent-message-label")?.textContent).toBe("Messaged a conversation");
  expect(row.previousElementSibling?.querySelector(".cmd-out")).toBeNull();
  expect(row.nextElementSibling?.querySelector(".cmd-out pre")?.textContent).toBe("After's output");
  expect(row.querySelector(".provider-logo")).toBeNull();
});

it("finds a Codex send target on replay from an earlier list result and keeps receipt checks in groups", () => {
  const { window, doc } = bootWebview({ remote: true });
  const target = { handle: senderHandle, harness: "Muse Code", title: "Build log", project: "App", machine: "Desk" };
  dispatch(window, { type: "historyReplay", active: true });
  dispatch(window, { type: "toolCall", call: {
    toolCallId: "list", kind: "execute", title: "mcp.afkpilot.list_sessions",
    rawInput: { server: "afkpilot", tool: "list_sessions", arguments: {} }, detailInput: "{}",
  } });
  dispatch(window, { type: "commandOutput", toolCallId: "list", output: JSON.stringify([target]) });
  dispatch(window, { type: "toolCall", call: {
    toolCallId: "check", kind: "execute", title: "mcp.afkpilot.send_message", rawInput: { arguments: { receipt } },
  } });
  dispatch(window, { type: "toolCall", call: {
    toolCallId: "send", kind: "execute", title: "mcp.afkpilot.send_message", status: "completed",
    rawInput: { server: "afkpilot", tool: "send_message", arguments: { handle: senderHandle, text: "Old host" } },
    rawOutput: { result: { content: [{ type: "text", text: queued }] } }, detailInput: "{}",
  } });
  dispatch(window, { type: "historyReplay", active: false });
  const row = doc.querySelector(".agent-message-sent")!;
  expect(expectClosed(row).querySelector(".agent-message-label")?.textContent).toBe("Messaged Build log");
  expect(row.closest(".tool-group")).toBeNull();
  expect([...doc.querySelectorAll(".tool-item-label")].map(el => el.textContent))
    .toEqual(["List live conversations", "Check a sent message"]);
  expect(doc.querySelector(".tool-group-label")?.textContent).toBe("Tool calls");
  click(window, row.querySelector("button")!);
  expect(row.querySelector(".agent-message-meta")?.textContent).toBe("To Muse Code · App · Desk");
});

it("finds earlier targets beyond the rendered history window and resets them on clear", () => {
  const { window, doc } = bootWebview();
  Object.assign(window, { __grokHistoryWindow: 1 });
  const send = (id: string) => dispatch(window, { type: "toolCall", call: {
    toolCallId: id, title: "mcp.afkpilot.send_message", status: "completed",
    rawInput: { arguments: { handle: senderHandle, text: "Reply" } }, rawOutput: queued,
  } });
  dispatch(window, { type: "historyReplay", active: true });
  dispatch(window, { type: "userMessageChunk", text: received.slice(0, 100), startsMessage: true });
  dispatch(window, { type: "userMessageChunk", text: received.slice(100) });
  dispatch(window, { type: "messageChunk", text: "First answer" });
  dispatch(window, { type: "userMessage", text: "Second turn" });
  send("replayed-send");
  dispatch(window, { type: "historyReplay", active: false });
  expect(doc.querySelector(".agent-message-received")).toBeNull();
  expect(doc.querySelector(".agent-message-sent .agent-message-title")?.textContent).toBe("API · Follow-up");
  dispatch(window, { type: "clearMessages" });
  send("new-session-send");
  expect(doc.querySelector(".agent-message-sent .agent-message-label")?.textContent).toBe("Messaged a conversation");
});

it("uses the existing flat tool details when Claude reveals receipt-only args after the initial call", () => {
  const { window, doc } = bootWebview();
  const toolCallId = "check";
  dispatch(window, { type: "toolCall", call: { toolCallId, title: "mcp__afkpilot__send_message", status: "pending" } });
  dispatch(window, { type: "toolCallUpdate", call: { toolCallId, rawInput: { receipt }, detailInput: JSON.stringify({ receipt }) } });
  dispatch(window, { type: "commandOutput", toolCallId, output: queued });
  expect(doc.querySelector(".agent-message-sent")).toBeNull();
  expect(doc.querySelector(".tool-flat .tool-label")?.textContent).toBe("Check a sent message");
  expect(doc.querySelector(".tool-flat .cmd-out pre")?.textContent).toBe(queued);
});

it.each([
  ["waiting for approval: please run it", "Waiting for a person in that conversation", "held"],
  ["unavailable", "Not delivered", "failed"],
])("shows the %s status on a closed send row, even with Expand tool details enabled", (output, status, mark) => {
  const { window, doc } = bootWebview();
  dispatch(window, { type: "initialState", appPurpose: "coding", expandCommandOutputs: true });
  dispatch(window, { type: "setAllToolDetails", open: true });
  dispatch(window, { type: "userMessage", text: received });
  dispatch(window, { type: "toolCall", call: {
    toolCallId: "send", kind: "other", title: "use_tool", status: "in_progress",
    rawInput: { tool_name: "afkpilot__send_message", tool_input: { handle: senderHandle, text: "Reply" } },
  } });
  dispatch(window, { type: "commandOutput", toolCallId: "send", output });
  dispatch(window, { type: "toolCallUpdate", call: { toolCallId: "send", status: "completed" } });
  expectClosed(doc.querySelector(".agent-message-received")!);
  const row = doc.querySelector(".agent-message-sent")!;
  const button = expectClosed(row);
  expect(button.querySelector(".agent-message-label")?.textContent).toBe("Messaged API · Follow-up");
  expect(button.getAttribute("aria-label")).toContain(status);
  expect(button.querySelector(`.agent-message-mark.${mark}`)?.hasAttribute("hidden")).toBe(false);
  click(window, button);
  const statusLine = row.querySelector(".agent-message-status")!;
  expect(statusLine.textContent).toContain(status);
  if (mark === "held") expect(statusLine.textContent).toContain("It had three agent messages in a row.");
  dispatch(window, { type: "setAllToolDetails", open: false });
  expectClosed(row);
  dispatch(window, { type: "setAllToolDetails", open: true });
  expect(button.getAttribute("aria-expanded")).toBe("true");
});

it.each([false, true])("keeps held messages collapsed and posts both actions (phone=%s)", (remote) => {
  const { window, posted, doc } = bootWebview({ remote });
  const frame = { type: "agentMessageInbox", cards: [card] };
  dispatch(window, frame);
  dispatch(window, frame);
  const cards = doc.querySelectorAll(".agent-message-card");
  expect(cards).toHaveLength(1);
  const row = cards[0].querySelector(".agent-message-received")!;
  dispatch(window, { type: "setAllToolDetails", open: true });
  const toggle = expectClosed(row);
  expect(toggle.querySelector(".agent-message-label")?.textContent).toBe(`Received a message from ${card.title}`);
  expect(cards[0].querySelector(".agent-message-held")?.textContent).toBe("Waiting for youAgent messages already ran here three times in a row.");
  expect(cards[0].textContent).not.toContain("Handoff");
  click(window, toggle);
  expect(row.querySelector("strong")?.textContent).toBe("Handoff");
  expect(cards[0].querySelector("img, script")).toBeNull();
  const [run, dismiss] = cards[0].querySelectorAll(".card-actions button");
  expect([run.textContent, dismiss.textContent]).toEqual(["Run message", "Dismiss"]);
  click(window, run);
  click(window, dismiss);
  expect(posted.filter(m => m.type.endsWith("AgentMessage"))).toEqual([
    { type: "runAgentMessage", id: card.id }, { type: "dismissAgentMessage", id: card.id },
  ]);
  dispatch(window, { ...frame, cards: [] });
  expect(doc.querySelector(".agent-message-card")).toBeNull();
});

it("keeps a person's working indicator while an unrelated agent message waits", () => {
  const { window, doc } = bootWebview({ remote: true });
  dispatch(window, { type: "agentMessageInbox", cards: [card] });
  dispatch(window, { type: "userMessage", text: "My new prompt" });
  dispatch(window, { type: "agentStart" });
  dispatch(window, { type: "thoughtChunk", text: "Quiet reasoning" });
  expect(doc.querySelectorAll(".grokking, .turn-working, .thinking-indicator")).toHaveLength(1);
  expect(doc.querySelector(".agent-message-card")).not.toBeNull();
});

it("keeps phone actions session-bound and at the permission-answer tier", () => {
  for (const type of ["runAgentMessage", "dismissAgentMessage"] as const) {
    const msg = { type, id: card.id };
    expect(parseRemoteWebviewMsg(msg)).toEqual(msg);
    expect(parseRemoteWebviewMsg({ type, id: "invalid" })).toBeNull();
    expect(parseWebviewMsg(msg)).toEqual(msg);
    expect(parseWebviewMsg({ type, id: "invalid" })).toBeNull();
    for (const isCloud of [false, true]) {
      expect(allowFromRemote(type, "full", { isCloud })).toBe(true);
      expect(allowFromRemote(type, "propose", { isCloud })).toBe(false);
    }
    expect(remoteRequiresBoundSession(type)).toBe(true);
  }
  const frame: HostMsg = { type: "agentMessageInbox", cards: [card] };
  const same = (a: string, b: string) => a === b;
  expect(mayDeliverRemoteHostMsg(frame, ["/workspace"], "/workspace", same)).toBe(true);
  expect(mayDeliverRemoteHostMsg(frame, ["/workspace"], "/other", same)).toBe(false);
  expect(mayDeliverRemoteHostMsg(frame, ["/workspace"], undefined, same)).toBe(false);
});

describe("phone handoff through the host", () => {
  it("omits the built-in server when its loopback port cannot open", async () => {
    const h = Object.create(GrokSidebar.prototype);
    h.host = { appendLine: vi.fn() };
    h.agentBridge = { url: vi.fn().mockRejectedValue(new Error("listen EACCES")) };
    const session = new Session();
    const onDispose = vi.fn();
    expect(await h.agentMcpServerFor(session, session.client, session.gen, onDispose)).toBeUndefined();
    expect(onDispose).not.toHaveBeenCalled();
  });

  it("restores pending cards on reconnect and runs exactly one separate prompt after the active turn", async () => {
    const root = "/workspace";
    const target = new Session();
    target.activeSessionId = "client";
    target.provider = "codex";
    target.hasHistory = true;
    target.chips = [{ id: "draft-chip", path: "/workspace/scratch.txt", relPath: "scratch.txt", hidden: false }];
    const source = new Session();
    source.activeSessionId = "sender";
    source.provider = "claude";
    source.agentTitle = card.title;
    source.client = { sessionId: "sender" } as Session["client"];
    let finish!: (value: object) => void;
    let finishHandoff!: (value: object) => void;
    const prompt = vi.fn()
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockImplementationOnce(() => new Promise(resolve => { finishHandoff = resolve; }))
      .mockImplementationOnce(() => Promise.resolve({}));
    target.client = { sessionId: "client", prompt } as unknown as Session["client"];
    const h = Object.create(GrokSidebar.prototype);
    Object.assign(h, {
      defaultModeCohort: "new",
      focused: source, pool: new Set([source, target]), agentSessionDirectory: new AgentSessionDirectory<Session>(),
      host: { appendLine: vi.fn() }, state: { get: (_key: string, fallback: unknown) => fallback },
      sessionCwd: () => root, workspaceRoot: () => root, authorizedSessionCwds: () => [root],
      resolveLocalRepoTarget: () => ({ cwd: root, label: "App" }),
      remoteClients: new RemoteClientState<Session>(root),
      emitEditorSession: vi.fn(), mirrorToProjectsRail: vi.fn(), localizeHistoryMessage: (msg: HostMsg) => msg,
      setStatus: (session: Session, status: Session["status"]) => { session.status = status; },
      cancelPendingStarPrompt: vi.fn(), startTurnDiffBaseline: vi.fn(), noteSessionActivity: vi.fn(),
      maybeAskToAddProject: vi.fn(), scheduleStarPrompt: vi.fn(), emitForkableTurnEnd: vi.fn(),
      noteLiveTurnEnded: vi.fn(), setProviderNeedsLogin: vi.fn(), maybeGenerateTitle: vi.fn(),
      postSessionName: vi.fn(), reportRemoteMessage: vi.fn(), settleUnavailablePlanTurn: vi.fn(),
      pendingTurnDiffCaptures: new WeakSet(),
      remoteSessionFor: (id: string) => h.remoteClients.active(id), remoteVoice: new Map(),
      localRepoCatalogEntries: () => [], buildInitialStateMsg: () => ({ type: "initialState", capabilities: {} }),
      providerStateMessage: () => ({ type: "providerState" }), githubStateMessage: () => ({ type: "githubState" }),
      mcpConnectorsMessage: () => ({ type: "mcpConnectors", connectors: [] }), mcpConnectorAuthorizationMessage: () => undefined,
      mcpServersMessage: () => ({ type: "mcpServers", servers: [] }), welcomeTipsMessage: () => ({ type: "welcomeTips" }),
      modelPinsMessage: () => ({ type: "modelPins" }), projectSetupMessage: () => ({ type: "projectSetup" }),
      githubProjectSetupExtra: () => ({}), refreshWorkflowCompletions: vi.fn(), displayMode: () => "agent",
      voiceBackendState: () => ({}), rememberVoiceConfigured: vi.fn(), seedPostedVoiceConfigured: vi.fn(),
      voiceConfiguredMsg: () => ({ type: "voiceConfigured", configured: false }),
      buildRemoteReposMsg: () => ({ type: "repos", entries: [] }), remoteActiveSessionId: () => "client",
      buildSessionsList: () => ({ type: "sessions", entries: [] }), buildPinnedSessions: () => ({}), buildRecentSessions: () => ({}),
      remoteMediaDeps: { readFile: () => null, mtimeMs: () => undefined },
    });
    h.remoteClients.ready("phone");
    h.remoteClients.setActive("phone", target);
    h.remoteClients.ready("other");
    h.remoteClients.setActive("other", source);
    const frames = vi.fn();
    h.uplink = { broadcastTo: frames };
    const approveOnPhone = (msg: unknown) => {
      const parsed = parseRemoteWebviewMsg(msg);
      if (parsed?.type === "runAgentMessage" || parsed?.type === "dismissAgentMessage") h.handleRemoteMessage("phone", parsed);
    };
    const dispose = vi.fn();
    const entry = await h.agentMcpServerFor(source, source.client, source.gen, dispose);
    try {
      const env = Object.fromEntries(entry.env.map(({ name, value }: { name: string; value: string }) => [name, value]));
      const tool = hostToolCaller(env.AFKPILOT_MCP_URL, fs.readFileSync(env.AFKPILOT_MCP_TOKEN_FILE, "utf8"));
      h.chatTargets = new ChatMentionTargets();
      const pick = h.chatTargets.suggest({ id: "history", cwd: root, provider: "grok" });
      const text = `Ask @Review<afk-chat-mention handle="${pick}" length="7"/>`;
      const running = h.runPreparedPrompt(target, target.client, text, [{ type: "text", text }], { origin: "local" });
      expect(h.chatTargets.resolve("client", pick)?.id).toBe("history");
      expect((await tool("send_message", { handle: pick, text: "From another sender" })).isError).toBe(true);
      // Three agent messages already went straight in here, so the next ones are held as cards.
      (target.agentMessages as unknown as { sincePerson: number }).sincePerson = AGENT_MESSAGE_RUN_IN_A_ROW;
      const live = JSON.parse((await tool("list_sessions", {})).text);
      const recipient = live.find(({ harness }: { harness: string }) => harness === "Codex");
      expect(recipient.state).toBe("working");
      const options = { handle: recipient.handle, text: "/compact" };
      expect((await tool("send_message", options)).text).toMatch(/^waiting for approval/);
      expect((await tool("send_message", { ...options, text: "Dismiss this" })).text).toMatch(/^waiting for approval/);
      expect(prompt).toHaveBeenCalledTimes(1);
      const inbox = agentMessageInboxFrame(target);
      expect(frames).toHaveBeenCalledWith(["phone"], inbox, root);
      expect(frames).not.toHaveBeenCalledWith(["other"], expect.objectContaining({ type: "agentMessageInbox" }), root);
      expect(h.buildRemoteSnapshot("phone")).toContainEqual(inbox);
      expect(h.buildRemoteSnapshot("other")).not.toContainEqual(inbox);
      const reconnected = bootWebview({ remote: true, postMessage: approveOnPhone });
      dispatch(reconnected.window, inbox);
      const input = reconnected.doc.querySelector<HTMLTextAreaElement>("#input")!;
      input.value = "Keep my composer draft";
      target.queuedSends = [{ text: "Queued composer prompt", chips: [] }];
      target.queuedSendRequiresRelay = true;
      const pending = reconnected.doc.querySelectorAll(".agent-message-card");
      click(reconnected.window, pending[1].querySelectorAll(".card-actions button")[1]);
      const run = pending[0].querySelector(".card-actions .primary")!;
      click(reconnected.window, run);
      click(reconnected.window, run);
      expect(target.agentMessages.snapshot()).toEqual([]);
      expect(prompt).toHaveBeenCalledTimes(1);
      finish({});
      await running;
      // The person's queued prompt goes first: it is handed to the phone, and the message waits behind it.
      const composerDispatch = expect.objectContaining({ type: "submitQueuedSend", text: "Queued composer prompt" });
      await vi.waitFor(() => expect(frames).toHaveBeenCalledWith(["phone"], composerDispatch, root));
      expect(prompt).toHaveBeenCalledTimes(1);
      // The phone has submitted it through its own send; with the queue empty, the message runs next.
      target.queuedSends = [];
      target.queuedSendDispatch = undefined;
      target.queuedSendRequiresRelay = false;
      const handoff = h.maybeFlushQueuedSends(target);
      await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(2));
      const sender = live.find(({ harness }: { harness: string }) => harness === "Claude");
      expect(prompt.mock.calls[1]).toEqual([[{ type: "text", text: expect.stringMatching(/^Message from another conversation\.[\s\S]*\n\n\/compact$/) }]]);
      expect(prompt.mock.calls[1][0][0].text).toContain(sender.handle);
      expect(input.value).toBe("Keep my composer draft");
      expect(target.chips.map(chip => chip.id)).toEqual(["draft-chip"]);
      finishHandoff({});
      await handoff;
      // Pressing Run was the person carrying on: the next message goes straight in and runs on an idle recipient.
      expect((await tool("send_message", { handle: recipient.handle, text: "Straight in" })).text).toMatch(/^queued: /);
      await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(3));
      expect(prompt.mock.calls[2][0][0].text).toMatch(/^Message from another conversation\.\n.*\nAn agent wrote this, not the person you work for[\s\S]*\n\nStraight in$/);
      expect(target.agentMessages.snapshot()).toEqual([]);
      source.gen++;
      expect(await tool("list_sessions", {})).toEqual({ text: "unavailable", isError: true });
      dispose.mock.calls[0][0]();
      await expect(tool("list_sessions", {})).rejects.toThrow("401");
    } finally {
      h.agentBridge?.dispose();
    }
  });
});
