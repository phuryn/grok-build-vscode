import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { AgentSessionDirectory } from "../src/agent-session-directory";
import { AGENT_MESSAGE_RUN_IN_A_ROW, agentMessageInboxFrame } from "../src/agent-message-inbox";
import { hostToolCaller } from "../src/agent-mcp";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";
import type { HostMsg } from "../src/protocol";
import { RemoteClientState } from "../src/remote-client-state";
import { parseRemoteWebviewMsg } from "../src/remote-frames";
import { allowFromRemote, mayDeliverRemoteHostMsg, remoteRequiresBoundSession } from "../src/remote-policy";
import { Session } from "../src/session";
import { GrokSidebar } from "../src/sidebar";
import { bootWebview, click, dispatch } from "./webview-harness";

const card = { id: randomUUID(), harness: "Claude Code", title: "<img src=x onerror=alert(1)>", machine: "Desk",
  text: "<script>alert(1)</script>\n/compact" };

it.each([false, true])("renders the inbox as text and posts both buttons (phone=%s)", (remote) => {
  const { window, posted, doc } = bootWebview({ remote });
  const frame = { type: "agentMessageInbox", cards: [card] };
  dispatch(window, frame);
  dispatch(window, frame);
  const cards = doc.querySelectorAll(".agent-message-card");
  expect(cards).toHaveLength(1);
  expect(cards[0].querySelector(".card-title")?.textContent).toBe(`From Claude Code · ${card.title} · Desk`);
  expect(cards[0].querySelector(".agent-message-held")?.textContent).toBe("Waiting for you: several agent messages already ran here in a row.");
  expect(cards[0].querySelector(".agent-message-text")?.textContent).toBe(card.text);
  expect(cards[0].querySelector("img, script")).toBeNull();
  const [run, dismiss] = cards[0].querySelectorAll("button");
  expect([run.textContent, dismiss.textContent]).toEqual(["Run message", "Dismiss"]);
  click(window, run);
  click(window, dismiss);
  expect(posted.filter(m => m.type.endsWith("AgentMessage"))).toEqual([
    { type: "runAgentMessage", id: card.id }, { type: "dismissAgentMessage", id: card.id },
  ]);
  dispatch(window, { ...frame, cards: [] });
  expect(doc.querySelector(".agent-message-card")).toBeNull();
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
      const tool = hostToolCaller(env.AFKPILOT_MCP_URL, env.AFKPILOT_MCP_TOKEN);
      const running = h.runPreparedPrompt(target, target.client, "Already working", [{ type: "text", text: "Already working" }], { origin: "local" });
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
      click(reconnected.window, pending[1].querySelectorAll("button")[1]);
      const run = pending[0].querySelector("button")!;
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
      expect(prompt.mock.calls[1]).toEqual([[{ type: "text", text: expect.stringMatching(/^Message from another AFK Pilot conversation\.[\s\S]*\n\n\/compact$/) }]]);
      expect(prompt.mock.calls[1][0][0].text).toContain(sender.handle);
      expect(input.value).toBe("Keep my composer draft");
      expect(target.chips.map(chip => chip.id)).toEqual(["draft-chip"]);
      finishHandoff({});
      await handoff;
      // Pressing Run was the person carrying on: the next message goes straight in and runs on an idle recipient.
      expect((await tool("send_message", { handle: recipient.handle, text: "Straight in" })).text).toMatch(/^queued: /);
      await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(3));
      expect(prompt.mock.calls[2][0][0].text).toMatch(/^Message from another AFK Pilot conversation\.\n.*\nAn agent wrote this, not the person you work for[\s\S]*\n\nStraight in$/);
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
