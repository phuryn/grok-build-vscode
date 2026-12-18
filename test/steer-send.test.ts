/**
 * Host-side Steer (#52): attachments ride `_x.ai/interject` `content` built
 * by `buildPromptWithImages`. A CLI that would ignore `content` queues the
 * whole item instead of dropping the pixels.
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeExplicitChip, makeImageChip, makeImplicitChip } from "../src/chips";
import type { HostMsg } from "../src/protocol";
import { enqueueQueuedSend } from "../src/queued-send";
import { beginTurn, endTurn, finishQueuedSendCommit, Session, sessionUiSnapshot } from "../src/session";
import { GrokSidebar } from "../src/sidebar";
import { AcpClient } from "../src/acp";
import type { AcpBackend } from "../src/acp-backend";
import { grokBackend } from "../src/grok-backend";
import { CodexBackend } from "../src/codex-backend";
import { ClaudeBackend } from "../src/claude-backend";
import { MuseBackend } from "../src/muse-backend";
import { AgyBackend } from "../src/agy-backend";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function makeSidebar(): any {
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  sidebar.focused = new Session();
  sidebar.focused.provider = "grok";
  sidebar.pool = new Set([sidebar.focused]);
  sidebar.pendingAttach = new Set();
  sidebar.posted = [] as HostMsg[];
  sidebar.postLocal = (msg: HostMsg) => sidebar.posted.push(msg);
  sidebar.resolveRemoteRequester = (r: any) => r.clientId;
  sidebar.remoteClients = { active: () => sidebar.focused };
  sidebar.sendRemoteClient = (_id: string, msg: HostMsg) => sidebar.posted.push(msg);
  sidebar.emit = (_session: Session, message: HostMsg) => {
    sidebar.posted.push(message);
  };
  sidebar.host = {
    appendLine: vi.fn(),
    showWarningMessage: vi.fn(async () => undefined),
    showErrorMessage: vi.fn(async () => undefined),
  };
  sidebar.refreshImplicitChip = vi.fn();
  sidebar.postChips = vi.fn();
  sidebar.retainUploadedFilesForSession = vi.fn(async () => {});
  sidebar.reportRequester = vi.fn();
  return sidebar;
}

function attachClient(sidebar: any, opts?: { honorContent?: boolean; result?: "ok" | "unsupported" }) {
  const calls: Array<{ text: string; content?: unknown }> = [];
  const session: Session = sidebar.focused;
  session.activeSessionId = "s1";
  // Steer only exists mid-turn, and the host reads that off the token.
  beginTurn(session);
  let supported = true;
  session.client = Object.assign(new AcpClient({ cliPath: "unused", cwd: "/", log: vi.fn() }), {
    sessionId: "s1",
    availableCommands: [],
    supportsInterject: () => supported,
    honorsInterjectContent: () => opts?.honorContent !== false,
    async interject(text: string, onQueued?: () => void, content?: unknown) {
      if (opts?.result === "unsupported") supported = false;
      else onQueued?.();
      calls.push({ text, content });
      return opts?.result ?? "ok";
    },
  });
  return { session, calls };
}

describe("steerSend carries attachments", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs) {
      try { require("node:fs").rmSync(dir, { recursive: true, force: true }); } catch { /* */ }
    }
    dirs.length = 0;
  });

  function stagingPng(): string {
    const dir = mkdtempSync(path.join(tmpdir(), "steer-img-"));
    dirs.push(dir);
    const file = path.join(dir, "shot.png");
    writeFileSync(file, PNG);
    return file;
  }

  function attachBackend(sidebar: any, backend: AcpBackend, supported = true, verified = true, answer: any = {}) {
    const options = { grokVersion: "1.0.5", grokVersionVerified: verified };
    const client = new AcpClient({ cliPath: "x", cwd: "/", log: () => {}, backend, ...options });
    client.sessionId = "s1";
    (client as any).steering = backend.steeringCapabilities({ _meta: { steering: { supported } } }, options);
    const request = vi.fn(async (_method: string, _params: any, onResolve?: (value: any) => void,
      _timeout?: number, onDispatched?: () => void) => {
      onDispatched?.();
      onResolve?.(answer);
      return answer;
    });
    (client as any).request = request;
    const session: Session = sidebar.focused;
    session.client = client;
    session.provider = backend.provider;
    session.activeSessionId = "s1";
    beginTurn(session);
    return { session, request, client };
  }

  it.each([grokBackend, new CodexBackend(), new ClaudeBackend(), new MuseBackend()])("carries actual backend image support through the host (%s)", async (backend) => {
    const sidebar = makeSidebar();
    const { session, request } = attachBackend(sidebar, backend, true, true, { outcome: "injected" });
    const chip = makeImageChip(stagingPng(), 1, "image/png");
    session.chips = [chip];
    await sidebar.steerSend("look at this", session, undefined, [chip]);
    expect(request).toHaveBeenCalledTimes(1);
    const [method, params] = request.mock.calls[0];
    expect(method).toBe(backend.provider === "grok" ? "_x.ai/interject" : "_session/steering");
    const blocks = backend.provider === "grok" ? params.content : params.prompt;
    expect(blocks).toEqual([
      expect.objectContaining({ type: "text", text: expect.stringContaining("[Image #1]") }),
      { type: "image", mimeType: "image/png", data: PNG.toString("base64") },
    ]);
    expect(session.queuedSends).toEqual([]);
    expect(session.interjectionCount).toBe(1);
    expect(sidebar.posted.filter((m: HostMsg) => m.type === "userMessage")).toEqual([
      expect.objectContaining({ text: "look at this", steer: true }),
    ]);
    expect(sidebar.posted.some((m: HostMsg) => m.type === "agentStart")).toBe(false);
  });

  it.each([new MuseBackend(), new CodexBackend(), new ClaudeBackend()])("flushes a refused steer once even if the previous turn finished before its answer (%s)", async backend => {
    const sidebar = makeSidebar();
    const { session, request } = attachBackend(sidebar, backend);
    session.status = "working";
    session.queuedSends = enqueueQueuedSend([], "send this once", []);
    session.queuedSendRequiresRelay = true;
    sidebar.handleSend = vi.fn(async (_text, _bare, s, _origin, claim) => {
      expect(finishQueuedSendCommit(s, claim, true)).toBe(true);
    });
    request.mockImplementationOnce(async () => {
      session.status = "done";
      session.turnToken = undefined;
      await sidebar.maybeFlushQueuedSends(session); // The ordinary end-of-turn flush wins the race.
      return { outcome: backend.provider === "muse" ? "refused" : "failed" };
    });
    await sidebar.steerSend("send this once", session, { clientId: "phone" }, undefined, true);
    expect(sidebar.handleSend).toHaveBeenCalledOnce();
    await sidebar.maybeFlushQueuedSends(session);
    expect(request).toHaveBeenCalledOnce();
    expect(sidebar.handleSend).toHaveBeenCalledOnce();
    expect(sidebar.handleSend).toHaveBeenCalledWith(
      "send this once", false, session, "local", expect.objectContaining({ items: [{ text: "send this once", chips: [] }] }),
    );
    expect(session.queuedSends).toEqual([]);
    expect(session.interjectionCount).toBe(0);
    expect(sidebar.posted.some((m: HostMsg) => m.type === "agentReset")).toBe(false);
  });

  it.each([new MuseBackend(), new CodexBackend(), new AgyBackend()])("never resends a correction after an unconfirmed acknowledgement (%s)", async backend => {
    const sidebar = makeSidebar();
    const { session, request, client } = attachBackend(sidebar, backend);
    if (client.ownsSteeringQueue) {
      Object.assign(client, {
        steering: { supported: true, acceptsContent: false },
        replaceablePrompt: { latest: Promise.resolve({ stopReason: "end_turn" }) },
      });
    }
    request.mockImplementationOnce(async (_method, _params, _onResolve, _timeout, onDispatched) => {
      onDispatched!();
      throw new Error("transport closed");
    });
    const queued = backend.provider === "codex";
    if (queued) session.queuedSends = enqueueQueuedSend([], "still visible", []);
    await sidebar.steerSend("still visible", session, undefined, undefined, queued);
    expect(request).toHaveBeenCalledOnce();
    expect(session.interjectionCount).toBe(0);
    expect(session.queuedSends).toEqual([]);
    expect(sidebar.posted).not.toContainEqual(expect.objectContaining({ type: "userMessage" }));
    expect(sidebar.posted).toContainEqual(expect.objectContaining({ type: "restoreComposer", text: "still visible" }));
    expect(sidebar.reportRequester).toHaveBeenCalledWith(undefined, "warning", expect.stringContaining("could not confirm delivery"));
  });

  it.each([grokBackend, new CodexBackend(), new ClaudeBackend(), new MuseBackend(), new AgyBackend({ profile: "cli" })])(
    "does not dispatch a queued steer after that text has already flushed (%s)", async (backend) => {
      const sidebar = makeSidebar();
      const { session, request } = attachBackend(sidebar, backend);
      session.queuedSends = enqueueQueuedSend([], "newly queued text", []);
      await sidebar.steerSend("already sent text", session, undefined, undefined, true);
      expect(request).not.toHaveBeenCalled();
      expect(session.queuedSends).toEqual([{ text: "newly queued text", chips: [] }]);
      // The queue drained before the tap arrived: the text already went, so nothing goes again.
      session.queuedSends = [];
      await sidebar.steerSend("already sent text", session, undefined, undefined, true);
      expect(request).not.toHaveBeenCalled();
      expect(session.queuedSends).toEqual([]);
      expect(sidebar.posted).toEqual([]);
      expect(sidebar.reportRequester).toHaveBeenCalledTimes(2);
      expect(sidebar.reportRequester).toHaveBeenCalledWith(undefined, "warning", expect.stringContaining("changed. Check them before trying again."));
    },
  );

  it.each([new MuseBackend(), new CodexBackend()])("holds a correction when its starting turn is replaced during preparation (%s)", async backend => {
    const sidebar = makeSidebar();
    const { session, request } = attachBackend(sidebar, backend);
    session.status = "working";
    sidebar.retainUploadedFilesForSession.mockImplementationOnce(async () => { beginTurn(session); });
    await sidebar.steerSend("keep this for later", session);
    expect(request).not.toHaveBeenCalled();
    expect(session.queuedSends).toEqual([{ text: "keep this for later", chips: [] }]);
  });

  it.each([grokBackend, new CodexBackend(), new ClaudeBackend(), new MuseBackend(), new AgyBackend({ profile: "cli" })])(
    "rejects changed chip identities even with matching joined text (%s)", async backend => {
      const sidebar = makeSidebar();
      const { session, client } = attachBackend(sidebar, backend);
      const interject = vi.spyOn(client, "interject");
      const a = makeExplicitChip("/a", "a");
      const b = makeExplicitChip("/b", "b");
      const c = makeExplicitChip("/c", "c");
      const queue = [{ text: "same", chips: [a] }, { text: "", chips: [b] }];
      session.queuedSends = queue;
      for (const chips of [undefined, [], [a], [b, a], [a, a], [a, c], [a, b, c]]) {
        await sidebar.steerSend("same\n\n", session, undefined, chips, true);
        expect(session.queuedSends).toBe(queue);
        expect(interject).not.toHaveBeenCalled();
        expect(sidebar.posted).toEqual([]);
      }
      expect(sidebar.reportRequester).toHaveBeenCalledTimes(7);
    },
  );

  it("never claims a live queue by chip overlap from the direct composer", async () => {
    const sidebar = makeSidebar();
    const { session, calls } = attachClient(sidebar);
    const chip = makeExplicitChip("/notes", "notes");
    session.queuedSends = enqueueQueuedSend([], "other work", [chip]);
    session.chips = [chip];
    await sidebar.steerSend("direct", session, undefined, [chip]);
    expect(calls).toHaveLength(1);
    expect(calls[0].text).toContain("direct");
    expect(calls[0].text).not.toContain("other work");
    expect(session.queuedSends).toEqual([{ text: "other work", chips: [chip] }]);
    expect(session.chips).toEqual([]);
  });

  it("leaves a matching queue alone once the ordinary flush has claimed it", async () => {
    const sidebar = makeSidebar();
    const { session, calls } = attachClient(sidebar);
    session.queuedSends = enqueueQueuedSend([], "first", []);
    const claim = { text: "first", items: session.queuedSends };
    session.queuedSendCommit = claim;
    await sidebar.steerSend("first", session, undefined, undefined, true);
    expect(calls).toEqual([]);
    expect(finishQueuedSendCommit(session, claim, true)).toBe(true);
  });

  it("restores text and chips when upload retention fails before dispatch", async () => {
    const sidebar = makeSidebar();
    const { session, request } = attachBackend(sidebar, new CodexBackend());
    const chip = makeImageChip(stagingPng(), 1, "image/png");
    session.queuedSends = enqueueQueuedSend([], "keep this", [chip]);
    sidebar.retainUploadedFilesForSession.mockRejectedValueOnce(new Error("storage unavailable"));
    await sidebar.steerSend("keep this", session, undefined, [chip], true);
    expect(request).not.toHaveBeenCalled();
    expect(session.queuedSends).toEqual([{ text: "keep this", chips: [chip] }]);
    expect(sidebar.posted.some((m: HostMsg) => m.type === "userMessage")).toBe(false);
    expect(sidebar.reportRequester).toHaveBeenCalledOnce();
  });

  it.each([new CodexBackend(), new MuseBackend()])("requeues a rejected write before dispatch (%s)", async backend => {
    const sidebar = makeSidebar();
    const { session, request } = attachBackend(sidebar, backend);
    request.mockRejectedValueOnce(new Error("process not running"));
    session.queuedSends = enqueueQueuedSend([], "correction", []);
    await sidebar.steerSend("correction", session, undefined, undefined, true);
    expect(request).toHaveBeenCalledOnce();
    expect(session.queuedSends).toEqual([{ text: "correction", chips: [] }]);
    expect(session.interjectionCount).toBe(0);
    expect(sidebar.posted.map((m: HostMsg) => m.type)).not.toContain("agentReset");
    expect(sidebar.posted.map((m: HostMsg) => m.type)).not.toContain("userMessage");
  });

  it("ignores replacement echoes and shows the correction once on a successful reply", async () => {
    const sidebar = makeSidebar();
    const { session, client, request } = attachBackend(sidebar, new AgyBackend());
    const acp = client as any;
    acp.steering = { supported: true, acceptsContent: false };
    acp.replaceablePrompt = { latest: Promise.resolve({ stopReason: "end_turn" }) };
    let finish!: () => void;
    request.mockImplementationOnce((_method, _params, _onResolve, _timeout, onDispatched) => {
      onDispatched!();
      return new Promise(resolve => { finish = () => resolve({ stopReason: "end_turn" }); });
    });
    session.queuedSends = enqueueQueuedSend([], "keep this visible", []);
    const pending = sidebar.steerSend("keep this visible", session, undefined, undefined, true);
    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
    const echoes = () => sidebar.posted.filter((m: HostMsg) => m.type === "userMessage");
    const chunk = (id: string, text: string) => acp.handleSessionUpdate({
      sessionUpdate: "user_message_chunk", content: { type: "text", text },
    }, undefined, id);
    chunk("other", "keep this visible");
    chunk("s1", "another prompt");
    expect(echoes()).toEqual([]);
    chunk("s1", "keep this visible");
    chunk("s1", "keep this visible");
    expect(echoes()).toEqual([]);
    expect(session.interjectionCount).toBe(0);
    finish();
    await pending;
    expect(echoes()).toEqual([{ type: "userMessage", text: "keep this visible", chips: [], steer: true }]);
    expect(session.interjectionCount).toBe(1);
  });

  // Keep the prompt lifecycle, error handling and finally flush real.
  function runTurn(sidebar: any, session: Session, client: AcpClient) {
    session.hasHistory = true;
    for (const method of ["reportActivation", "reportRemoteMessage", "cancelPendingStarPrompt", "startTurnDiffBaseline",
      "noteSessionActivity", "maybeAskToAddProject", "scheduleStarPrompt", "noteLiveTurnEnded", "setProviderNeedsLogin",
      "maybeGenerateTitle", "postSessionName", "settleUnavailablePlanTurn", "recoverAuthAndResend"]) sidebar[method] = vi.fn();
    sidebar.setStatus = (s: Session, status: Session["status"]) => { s.status = status; };
    sidebar.handleSend = vi.fn(async (_text, _bare, s, _origin, claim) => finishQueuedSendCommit(s, claim, true));
    sidebar.postLocal = (msg: HostMsg) => sidebar.posted.push(msg);
    return sidebar.runPreparedPrompt(session, client, "first", [{ type: "text", text: "first" }], { origin: "local" });
  }

  function startAgyTurn() {
    const sidebar = makeSidebar();
    const { session, client } = attachBackend(sidebar, new AgyBackend());
    sidebar.sendRemoteSession = vi.fn();
    sidebar.emitEditorSession = vi.fn();
    sidebar.mirrorToProjectsRail = vi.fn();
    sidebar.rememberQueuedDraft = vi.fn(async () => {});
    sidebar.emit = (s: Session, frame: HostMsg) => {
      sidebar.posted.push(frame);
      (GrokSidebar.prototype as any).emit.call(sidebar, s, frame);
    };
    const acp = client as any;
    acp.steering = { supported: true, acceptsContent: true };
    acp.request = (AcpClient.prototype as any).request;
    const writes: any[] = [];
    acp.writeLine = (frame: any) => { writes.push(frame); return true; };
    client.on("messageChunk", (text: string) => sidebar.emit(session, { type: "messageChunk", text }));
    const receive = (wire: object) => acp.onLine(JSON.stringify({ jsonrpc: "2.0", ...wire }));
    const reply = (index: number, stopReason: string) => receive({ id: writes[index].id, result: { stopReason } });
    const refuse = (index: number) => receive({ id: writes[index].id, error: { code: -32602, message: "invalid input" } });
    const frames = (type: string) => sidebar.posted.filter((m: any) => m.type === type);
    const main = runTurn(sidebar, session, client);
    return { sidebar, session, main, writes, frames, receive, reply, refuse };
  }

  it("names the admitted submissions on the pinned correction and returns them on refusal", async () => {
    const { sidebar, session, main, writes, frames, reply, refuse } = startAgyTurn();
    const entry = { text: "Keep it short", chips: [], submissionId: "phone-1" };
    session.queuedSends = [entry];
    sidebar.queueDestination = vi.fn();
    const correction = sidebar.steerSend(entry.text, session, undefined, undefined, true, undefined, [entry]);
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    reply(0, "end_turn");
    expect.soft(frames("steerPreview")).toEqual([expect.objectContaining({ contributionIds: ["phone-1"] })]);
    refuse(1);
    await Promise.all([main, correction]);
    expect(session.queuedSends).toEqual([entry]);
    expect(session.queuedSendPaused).toBe(true);
    expect(frames("steerPreview").at(-1)).toMatchObject({ remove: true });
  });

  it.each(["handed off", "handed off later", "cleared"])("settles a refused second correction when the first is %s", async first => {
    const { sidebar, session, main, writes, frames, reply, refuse } = startAgyTurn();
    const corrections = [sidebar.steerSend("first correction", session), sidebar.steerSend("second correction", session)];
    await vi.waitFor(() => expect(writes).toHaveLength(3));
    if (first === "handed off") reply(0, "end_turn");
    refuse(2);
    await corrections[1];
    const restored = () => frames("restoreComposer").map((frame: any) => frame.text);
    if (first === "cleared") {
      expect(restored()).toEqual([]);
      session.gen += 1;
      session.buffer = [];
      endTurn(session, session.turnToken!);
      expect.soft(restored()).toEqual([]);
      expect(sidebar.rememberQueuedDraft.mock.calls).toEqual([["s1", "second correction", [], true]]);
      reply(0, "end_turn");
    } else {
      if (first === "handed off later") {
        expect(restored()).toEqual([]);
        reply(0, "end_turn");
      }
      expect.soft(restored()).toEqual(["second correction"]);
    }
    reply(1, "end_turn");
    await Promise.all([main, ...corrections]);
    expect(restored()).toEqual(first === "cleared" ? [] : ["second correction"]);
  });

  it.each(["normal", "refused", "early stop", "late stop", "two corrections", "refused first", "two refusals"])(
    "settles Antigravity correction handoffs (%s)", async scenario => {
      const { sidebar, session, main, writes, frames, receive, reply, refuse } = startAgyTurn();
      const corrections = [sidebar.steerSend("first correction", session)];
      const two = scenario === "two corrections" || scenario === "refused first" || scenario === "two refusals";
      if (scenario === "two corrections") corrections.push(sidebar.steerSend("first correction", session));
      if (scenario === "refused first" || scenario === "two refusals") corrections.push(sidebar.steerSend("second correction", session));
      await vi.waitFor(() => expect(writes).toHaveLength(two ? 3 : 2));
      if (scenario === "refused first") {
        refuse(1);
        await corrections[0];
      }
      if (scenario === "two refusals") {
        refuse(2);
        await corrections[1];
        expect(frames("restoreComposer")).toEqual([]);
        refuse(1);
        reply(0, "end_turn");
      } else if (scenario === "early stop") {
        session.turnToken!.stopRequested = true;
        reply(0, "cancelled");
        reply(1, "cancelled");
      } else {
        reply(0, "end_turn");
        receive({ method: "session/update", params: { sessionId: "s1", update: {
          sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Another chunk" },
        } } });
        if (scenario === "two corrections") reply(1, "end_turn");
        if (scenario === "late stop" || two) session.turnToken!.stopRequested = true;
        const latest = two ? 2 : 1;
        if (scenario === "refused") refuse(latest);
        else reply(latest, scenario === "normal" ? "end_turn" : "cancelled");
      }
      await Promise.all([main, ...corrections]);

      const previews = frames("steerPreview").filter((m: any) => !m.remove);
      if (scenario === "early stop" || scenario === "two refusals") expect(previews).toEqual([]);
      else {
        expect(previews.map((m: any) => m.text)).toEqual(scenario === "refused first" ? ["second correction"]
          : scenario === "two corrections" ? ["first correction", "first correction"] : ["first correction"]);
        expect(sidebar.posted.indexOf(previews[0])).toBeLessThan(sidebar.posted.indexOf(frames("messageChunk")[0]));
        expect(new Set(previews.map((m: any) => m.correctionId)).size).toBe(previews.length);
        expect(sidebar.posted.slice(sidebar.posted.indexOf(previews.at(-1)) + 1)
          .find((m: any) => m.type === "queuedSends")?.pendingCorrections).toBeUndefined();
      }
      const restored = scenario === "early stop" || scenario === "refused" || scenario === "refused first" || scenario === "two refusals";
      expect(frames("restoreComposer").map((m: any) => m.text)).toEqual(scenario === "two refusals" ? ["first correction", "second correction"]
        : restored ? ["first correction"] : []);
      const final = frames("userMessage").filter((m: any) => m.steer);
      if (scenario === "early stop" || scenario === "refused" || scenario === "two refusals") expect(final).toEqual([]);
      else {
        expect(final.map((m: any) => !!m.steerUncertain)).toEqual(scenario === "normal" ? [false]
          : scenario === "two corrections" ? [false, true] : [true]);
        expect(final.map((m: any) => m.correctionId)).toEqual(previews.map((m: any) => m.correctionId));
      }
      if (scenario === "refused") expect(frames("steerPreview").at(-1)).toMatchObject({ remove: true });
      expect(session.buffer.some(frame => frame.type === "steerPreview" || frame.type === "restoreComposer")).toBe(false);
      if (final.length) expect(session.buffer.indexOf(final[0])).toBeLessThan(session.buffer.indexOf(frames("messageChunk")[0]));
      if (!restored) expect(sidebar.reportRequester).not.toHaveBeenCalled();
      expect(sidebar.handleSend).not.toHaveBeenCalled();
    },
  );

  it.each(["preparation", "retention", "before flush", "after flush", "unsupported", "accepted", "uncertain"])(
    "honors Stop while a steer is pending (%s)", async point => {
      const sidebar = makeSidebar();
      const { session, request, client } = attachBackend(sidebar, new CodexBackend());
      let finish!: () => void;
      request.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ stopReason: "cancelled" }); }));
      const main = runTurn(sidebar, session, client);
      const token = session.turnToken!;
      const chip = makeImageChip(stagingPng(), 1, "image/png");
      session.queuedSends = enqueueQueuedSend([], "correction", [chip]);
      if (point === "preparation" || point === "retention") {
        sidebar.retainUploadedFilesForSession.mockImplementationOnce(async () => {
          token.stopRequested = true;
          finish();
          await main;
          if (point === "retention") throw new Error("storage unavailable");
        });
      }
      request.mockImplementationOnce(async (_method, _params, onResolve, _timeout, dispatched) => {
        dispatched!();
        token.stopRequested = true;
        if (point === "after flush") { finish(); await main; }
        if (point === "unsupported") throw { code: -32601 };
        if (point === "uncertain") throw new Error("transport closed");
        const answer = { outcome: point === "accepted" ? "injected" : "failed" };
        onResolve!(answer);
        return answer;
      });
      await sidebar.steerSend("correction", session, undefined, [chip], true);
      finish();
      await main;
      await sidebar.maybeFlushQueuedSends(session);
      expect(sidebar.handleSend).not.toHaveBeenCalled();
      expect(request).toHaveBeenCalledTimes(["preparation", "retention"].includes(point) ? 1 : 2);
      expect(session.queuedSends).toEqual([]);
      const delivered = point === "accepted";
      expect(sidebar.posted.filter((m: HostMsg) => m.type === "restoreComposer")).toEqual(delivered ? [] : [
        { type: "restoreComposer", sessionId: "s1", text: "correction", chips: [chip] },
      ]);
      expect(sidebar.posted.filter((m: HostMsg) => m.type === "userMessage" && m.steer)).toHaveLength(delivered ? 1 : 0);
    },
  );

  it.each(["refused", "refused after echo", "cancelled"])("settles an Antigravity replacement once (%s)", async outcome => {
    const sidebar = makeSidebar();
    const { session, request, client } = attachBackend(sidebar, new AgyBackend());
    const complete = vi.fn();
    client.on("promptComplete", complete);
    Object.assign(client, { steering: { supported: true, acceptsContent: false } });
    let finish!: () => void;
    let settle!: () => void;
    request.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ stopReason: "end_turn" }); }));
    request.mockImplementationOnce((_method, _params, _onResolve, _timeout, dispatched) => {
      dispatched!();
      return new Promise((resolve, reject) => {
        settle = () => outcome === "cancelled" ? resolve({ stopReason: "cancelled" })
          : reject({ code: -32603, message: "replacement failed" });
      });
    });
    const main = runTurn(sidebar, session, client);
    const steer = sidebar.steerSend("switch", session);
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    finish();
    if (outcome !== "refused") (client as any).handleSessionUpdate({
      sessionUpdate: "user_message_chunk", content: { type: "text", text: "switch" },
    }, undefined, "s1");
    const frames = (type: HostMsg["type"]) => sidebar.posted.filter((m: HostMsg) => m.type === type);
    expect(frames("userMessage").map((m: any) => m.text)).toEqual(["first"]);
    settle();
    await Promise.all([steer, main]);
    expect(complete).toHaveBeenCalledOnce();
    expect(frames("agentError")).toHaveLength(0);
    expect(frames("agentEnd")).toHaveLength(1);
    if (outcome === "cancelled") expect(frames("agentEnd")[0].stopped).toBe(true);
    expect(frames("userMessage")).toHaveLength(1);
    expect(sidebar.reportRequester).toHaveBeenCalledTimes(outcome === "cancelled" ? 1 : 0);
    expect(frames("restoreComposer").map((m: any) => m.text)).toEqual(["switch"]);
    expect(sidebar.handleSend).not.toHaveBeenCalled();
    expect(sidebar.recoverAuthAndResend).not.toHaveBeenCalled();
    expect(session.queuedSends).toEqual([]);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it.each(["older rejects", "latest first", "latest refused"])("finishes only the surviving replacement (%s)", async order => {
    const sidebar = makeSidebar();
    const { session, request, client } = attachBackend(sidebar, new AgyBackend());
    Object.assign(client, { steering: { supported: true, acceptsContent: false } });
    const replies: any[] = [];
    request.mockImplementation((_m, _p, _r, _t, dispatch) => new Promise((resolve, reject) => {
      dispatch?.();
      replies.push({ resolve, reject });
    }));
    const done = { stopReason: "end_turn" };
    const main = runTurn(sidebar, session, client);
    const a = sidebar.steerSend("one", session);
    const b = sidebar.steerSend("two", session);
    const c = sidebar.steerSend("two", session);
    await vi.waitFor(() => expect(replies).toHaveLength(4));
    if (order === "older rejects") {
      replies[0].reject(new Error("timeout"));
      replies[1].reject(new Error("obsolete"));
      await a;
      expect(session.turnToken).toBeDefined();
    }
    if (order === "latest refused") {
      replies[3].reject({ code: -32603 });
      await c;
      expect(session.turnToken).toBeDefined();
      replies[2].resolve(done);
    } else replies[3].resolve(done);
    await vi.waitFor(() => expect(session.turnToken).toBeUndefined());
    replies.forEach(r => r.resolve(done));
    await Promise.all([main, a, b, c]);
    expect(sidebar.posted.filter((m: any) => m.type === "agentEnd")).toHaveLength(1);
    expect(sidebar.posted.filter((m: any) => m.type === "agentError")).toHaveLength(0);
    expect(client.listenerCount("exit")).toBe(0);
  });

  it.each([grokBackend, new ClaudeBackend(), new CodexBackend(), new MuseBackend()])(
    "publishes the measured steering receipt while an earlier RPC is still pending (%s)", async backend => {
      const sidebar = makeSidebar();
      const { session, request } = attachBackend(sidebar, backend);
      const receipts: ((result: any) => void)[] = [];
      request.mockImplementation((_method, _params, onResolve, _timeout, dispatched) => new Promise(resolve => {
        dispatched?.();
        receipts.push(result => { onResolve?.(result); resolve(result); });
      }));
      const first = sidebar.steerSend("earlier", session);
      const second = sidebar.steerSend("taken", session);
      await vi.waitFor(() => expect(receipts).toHaveLength(2));
      receipts[1](backend.provider === "grok" ? { result: true } : { outcome: "injected" });
      expect(sidebar.posted.filter((m: HostMsg) => m.type === "userMessage")).toEqual([
        { type: "userMessage", text: "taken", chips: [], steer: true },
      ]);
      session.turnToken!.stopRequested = true;
      for (const op of session.turnToken!.corrections ?? []) op.close();
      receipts[0](backend.provider === "grok" ? { result: true } : { outcome: "injected" });
      await Promise.all([first, second]);
      expect(sidebar.posted.filter((m: HostMsg) => m.type === "restoreComposer").map((m: any) => m.text)).toEqual(["earlier"]);
    });

  it.each([true, false])("restores refused direct corrections in authored order before later entries (reverse=%s)", async reverse => {
    const sidebar = makeSidebar();
    const { session, request } = attachBackend(sidebar, new CodexBackend());
    const replies: (() => void)[] = [];
    session.queuedSends = enqueueQueuedSend([], "prior", []);
    request.mockImplementation((_m,_p,_r,_t,dispatch) => new Promise(resolve => {
      dispatch?.();
      replies.push(() => resolve({outcome:"failed"}));
    }));
    const first = sidebar.steerSend("one",session);
    const second = sidebar.steerSend("two",session);
    await vi.waitFor(() => expect(replies).toHaveLength(2));
    session.queuedSends = enqueueQueuedSend(session.queuedSends, "last", []);
    if (reverse) replies.reverse();
    replies.forEach(r => r());
    await Promise.all([first,second]);
    expect(session.queuedSends.map(q => q.text)).toEqual(["prior","one","two","last"]);
  });

  it.each([new MuseBackend(), new CodexBackend(), new ClaudeBackend(), grokBackend])(
    "retires a separate steering RPC on terminal reply (%s)", async backend => {
      const sidebar = makeSidebar();
      const { session, client } = attachBackend(sidebar, backend);
      const writes: any[] = [];
      const acp = client as any;
      acp.request = (AcpClient.prototype as any).request;
      acp.writeLine = (frame: any) => { writes.push(frame); return true; };
      const main = runTurn(sidebar, session, client);
      const pending = sidebar.steerSend("uncertain", session);
      await vi.waitFor(() => expect(writes).toHaveLength(2));
      const reply = (id: number, result: any) => acp.onLine(JSON.stringify({ jsonrpc: "2.0", id, result }));
      reply(writes[0].id, { stopReason: "end_turn" });
      await main;
      const outstanding = acp.pending.size;
      reply(writes[1].id, { outcome: "injected" });
      await pending;
      expect(outstanding).toBe(0);
      expect(client.listenerCount("exit")).toBe(0);
      expect(sidebar.posted.filter((m: any) => m.type === "restoreComposer").map((m: any) => m.text)).toEqual(["uncertain"]);
      expect(sidebar.posted.filter((m: any) => m.type === "userMessage" && m.steer)).toEqual([]);
    },
  );

  it("retires every outstanding request when the last prompt finishes first", async () => {
    const sidebar = makeSidebar();
    const { session, client } = attachBackend(sidebar,new AgyBackend());
    const writes: any[] = [];
    Object.assign(client, {
      steering:{supported:true, acceptsContent:true}, request:(AcpClient.prototype as any).request,
      writeLine:(v:any) => {writes.push(v);return true;},
    });
    const main = runTurn(sidebar, session, client);
    const a = sidebar.steerSend("first change", session);
    const b = sidebar.steerSend("last change", session);
    await vi.waitFor(() => expect(writes).toHaveLength(3));
    const reply = (id:number) => (client as any).onLine(JSON.stringify({jsonrpc:"2.0",id,result:{stopReason:"end_turn"}}));
    reply(writes[2].id);
    await Promise.all([main,a,b]);
    expect((client as any).pending.size).toBe(0);
    expect(client.listenerCount("exit")).toBe(0);
    expect(sidebar.posted.filter((m:any)=>m.type==="restoreComposer").map((m:any)=>m.text)).toEqual(["first change"]);
    expect(sidebar.posted.filter((m:any)=>m.type==="userMessage").map((m:any)=>m.text)).toEqual(["first","last change"]);
    reply(writes[1].id);
    reply(writes[0].id);
    expect(sidebar.posted.filter((m:any)=>m.type==="agentEnd")).toHaveLength(1);
  });

  it("serializes preparation but not the receipt wait", async () => {
    const sidebar = makeSidebar();
    const { session, request } = attachBackend(sidebar, new MuseBackend());
    let release!: () => void;
    sidebar.retainUploadedFilesForSession.mockImplementationOnce(() => new Promise<void>(r => { release = r; }));
    const first = sidebar.steerSend("first", session);
    const second = sidebar.steerSend("second", session);
    await Promise.resolve();
    await Promise.resolve();
    expect(request).not.toHaveBeenCalled();
    release();
    await Promise.all([first, second]);
    expect(request.mock.calls.map(([, p]) => p.prompt[0].text)).toEqual(["first", "second"]);
  });

  it("does not count a delayed acknowledgement in the next turn", async () => {
    const sidebar = makeSidebar();
    const { session, request } = attachBackend(sidebar, new CodexBackend());
    request.mockImplementationOnce(async () => {
      beginTurn(session);
      return { outcome: "injected" };
    });
    await sidebar.steerSend("original", session);
    expect(session.interjectionCount).toBe(0);
    expect(session.queuedSends).toEqual([]);
    expect(sidebar.posted.some((m: HostMsg) => m.type === "userMessage")).toBe(false);
  });

  it.each([grokBackend, new CodexBackend(), new ClaudeBackend()])(
    "queues images intact without dispatching to an incapable backend (%s)", async (backend) => {
      const sidebar = makeSidebar();
      const { session, request } = attachBackend(sidebar, backend, false, false);
      const chip = makeImageChip(stagingPng(), 1, "image/png");
      session.queuedSends = enqueueQueuedSend([], "keep text and pixels", [chip]);
      await sidebar.steerSend("keep text and pixels", session, undefined, [chip], true);
      expect(request).not.toHaveBeenCalled();
      expect(session.queuedSends).toEqual([{ text: "keep text and pixels", chips: [expect.objectContaining({ id: chip.id })] }]);
      expect(session.interjectionCount).toBe(0);
    },
  );

  it("does not emit steerUnavailable when image steering is refused on a text-steerable backend", async () => {
    const sidebar = makeSidebar();
    const { session, client, request } = attachBackend(sidebar, grokBackend, true, false);
    const chip = makeImageChip(stagingPng(), 1, "image/png");
    session.queuedSends = enqueueQueuedSend([], "keep text and pixels", [chip]);
    await sidebar.steerSend("keep text and pixels", session, undefined, [chip], true);
    expect(request).not.toHaveBeenCalled();
    expect(session.queuedSends).toEqual([{ text: "keep text and pixels", chips: [expect.objectContaining({ id: chip.id })] }]);
    expect(sidebar.posted.some((m: HostMsg) => m.type === "steerUnavailable")).toBe(false);

    // Even if interject() itself returns "unsupported" while supportsInterject() stays true,
    // steerUnavailable must not be emitted alongside steeringState { supported: true }.
    sidebar.posted.length = 0;
    vi.spyOn(client, "honorsInterjectContent").mockReturnValueOnce(true).mockReturnValue(false);
    await sidebar.steerSend("keep text and pixels", session, undefined, [chip], true);
    expect(sidebar.posted.some((m: HostMsg) => m.type === "steerUnavailable")).toBe(false);
    expect(sidebar.posted).toContainEqual({
      type: "steeringState", provider: "grok", sessionId: "s1",
      supported: true, ownsQueue: false, acceptsContent: false,
    });
  });

  it.each([new CodexBackend(), new ClaudeBackend()])("queues text on an advertised capability gap (%s)", async (backend) => {
    const sidebar = makeSidebar();
    const { session, request } = attachBackend(sidebar, backend, false);
    await sidebar.steerSend("keep my correction", session);
    expect(request).not.toHaveBeenCalled();
    expect(session.queuedSends).toEqual([{ text: "keep my correction", chips: [] }]);
    expect(session.interjectionCount).toBe(0);
    expect(sidebar.posted.some((m: HostMsg) => m.type === "steerUnavailable")).toBe(true);
  });

  it("announces capability loss when a review comment falls back to the queue", async () => {
    const sidebar = makeSidebar();
    const { session, client, request } = attachBackend(sidebar, grokBackend);
    request.mockRejectedValueOnce({ code: -32601, message: "Method not found" });
    vi.spyOn(client, "respondExitPlan").mockReturnValue(true);
    const interject = vi.spyOn(client, "interject");
    session.pendingExitPlans.set(1, { planText: "review" } as any);
    for (const method of ["setPlanActive", "syncHumanWait", "persistPlanVerdict", "noteAnswered", "divertRacingSend"]) {
      sidebar[method] = vi.fn();
    }
    sidebar.handleExitPlan(1, "rejected", "try again", session);
    await expect(interject.mock.results[0].value).resolves.toBe("unsupported");
    expect(sidebar.posted.slice(-2)).toEqual([
      { type: "steerUnavailable" },
      { type: "steeringState", provider: "grok", sessionId: "s1", supported: false, ownsQueue: false, acceptsContent: false },
    ]);
    expect(sidebar.divertRacingSend).toHaveBeenCalledWith(session, "try again", false);
  });

  it.each([grokBackend, new CodexBackend(), new ClaudeBackend()])("queues text and images on method-not-found (%s)", async (backend) => {
    const sidebar = makeSidebar();
    const { session, request } = attachBackend(sidebar, backend);
    request.mockRejectedValueOnce({ code: -32601, message: "Method not found" });
    const chip = makeImageChip(stagingPng(), 1, "image/png");
    session.queuedSends = enqueueQueuedSend([], "keep both", [chip]);
    await sidebar.steerSend("keep both", session, undefined, [chip], true);
    expect(session.queuedSends).toEqual([{ text: "keep both", chips: [expect.objectContaining({ id: chip.id })] }]);
    expect(session.interjectionCount).toBe(0);
    expect(sidebar.posted.some((m: HostMsg) => m.type === "steerUnavailable")).toBe(true);
    const disabled = {
      type: "steeringState", provider: backend.provider, sessionId: "s1",
      supported: false, ownsQueue: false, acceptsContent: false,
    };
    const unavailable = sidebar.posted.findIndex((m: HostMsg) => m.type === "steerUnavailable");
    expect(sidebar.posted[unavailable + 1]).toEqual(disabled);
    expect(sessionUiSnapshot(session, "agent")).toContainEqual(disabled);
    // Grok’s method is unadvertised, so -32601 means an old CLI and the warning
    // owes the user the thing that fixes it. Codex advertises its capability, so
    // a gap there is the adapter’s and no update of ours changes it.
    expect(sidebar.reportRequester).toHaveBeenCalledWith(
      undefined,
      "warning",
      backend.provider === "grok"
        ? expect.stringContaining("Update via Settings")
        : expect.not.stringContaining("Update via Settings"),
    );
  });

  it.each([grokBackend, new CodexBackend(), new ClaudeBackend()])(
    "queues an idle steer instead of starting a turn nobody is watching (%s)", async (backend) => {
      const sidebar = makeSidebar();
      const { session, request } = attachBackend(sidebar, backend);
      // The turn finished while the tap was crossing the relay.
      session.turnToken = undefined;
      const flushed: string[] = [];
      sidebar.maybeFlushQueuedSends = vi.fn(async (s: Session) => {
        flushed.push(...s.queuedSends.map((q) => q.text));
      });
      await sidebar.steerSend("say less", session);
      expect(request).not.toHaveBeenCalled();
      expect(session.queuedSends).toEqual([{ text: "say less", chips: [] }]);
      expect(flushed).toEqual(["say less"]);
      // The capability is fine; latching the button off would be a lie.
      expect(sidebar.posted.some((m: HostMsg) => m.type === "steerUnavailable")).toBe(false);
      // No bubble either: nothing was steered, and the flush paints the send.
      expect(sidebar.posted.some((m: HostMsg) => m.type === "userMessage")).toBe(false);
    },
  );

  // codex-acp answers a steering RPC with one of three outcomes, and its own
  // docstring is the source: the prompt "joined the active turn (injected),
  // started a new one (startedNewTurn), or could not be applied (failed)".
  // Only the last is a non-delivery, and it arrives as a SUCCESSFUL response --
  // `executeOrQueueSteeringRequest` catches its own error and returns it -- so
  // a host reading "did not throw" as "delivered" shows the user a steer bubble
  // over text the agent never received.
  it.each([
    ["injected", true],
    ["startedNewTurn", true],
    ["failed", false],
  ] as const)("believes the adapter's verdict on a steer answered %s", async (outcome, delivered) => {
    const sidebar = makeSidebar();
    const { session, request } = attachBackend(sidebar, new CodexBackend(), true, true, { outcome });
    await sidebar.steerSend("use tabs, not spaces", session);
    expect(request).toHaveBeenCalledTimes(1);
    const errors = sidebar.posted.filter((m: HostMsg) => m.type === "error");
    expect(session.interjectionCount).toBe(delivered ? 1 : 0);
    expect(sidebar.posted.filter((m: HostMsg) => m.type === "userMessage")).toHaveLength(delivered ? 1 : 0);
    if (delivered) {
      // `startedNewTurn` DID reach the agent. Re-queuing it would send it twice,
      // which is worse than the untracked turn the idle guard already makes rare.
      expect(session.queuedSends).toEqual([]);
      expect(errors).toEqual([]);
    } else {
      expect(session.queuedSends).toEqual([{ text: "use tabs, not spaces", chips: [] }]);
      expect(sidebar.reportRequester).toHaveBeenCalledWith(
        undefined, "warning", expect.stringContaining("queued instead"),
      );
      // The turn is still streaming. `agentReset` drops the in-flight agent
      // bubble to suppress the rest of a turn, so emitting it here would delete
      // the reply the person is reading to report that their CORRECTION failed.
      expect(sidebar.posted.some((m: HostMsg) => m.type === "agentReset")).toBe(false);
      expect(errors).toEqual([]);
      // Not a capability gap: the button stays, because the next steer may land.
      expect(sidebar.posted.some((m: HostMsg) => m.type === "steerUnavailable")).toBe(false);
    }
  });

  it("does not re-meter a from-queue steer the adapter refused in-band", async () => {
    const sidebar = makeSidebar();
    const { session, request } = attachBackend(sidebar, new CodexBackend(), true, true, { outcome: "failed" });
    // The phone's Steer, after queueSend, has already passed through the relay.
    session.queuedSends = enqueueQueuedSend([], "use tabs, not spaces", []);
    session.queuedSendRequiresRelay = true;
    await sidebar.steerSend("use tabs, not spaces", session, { clientId: "phone" }, undefined, true);
    expect(request).toHaveBeenCalledTimes(1);
    expect(session.queuedSends).toEqual([{ text: "use tabs, not spaces", chips: [] }]);
    // Left set, the eventual flush asks the phone to submit it again as a fresh
    // `send`, which the relay meters a second time for one failed correction.
    expect(session.queuedSendRequiresRelay).toBe(false);
  });

  it("reads that verdict per backend, never off the wire alone", async () => {
    const sidebar = makeSidebar();
    // `_x.ai/interject` has no outcome vocabulary -- it buffers and reports
    // failure by erroring -- so the same field must not be read as Grok's.
    const { session, request } = attachBackend(sidebar, grokBackend, true, true, { outcome: "failed" });
    await sidebar.steerSend("use tabs, not spaces", session);
    expect(request).toHaveBeenCalledTimes(1);
    expect(session.queuedSends).toEqual([]);
    expect(sidebar.posted.filter((m: HostMsg) => m.type === "error")).toEqual([]);
  });

  it.each([grokBackend, new CodexBackend()])(
    "does not re-meter a queued steer the relay already charged (%s)", async (backend) => {
      const sidebar = makeSidebar();
      const { session, request } = attachBackend(sidebar, backend);
      session.turnToken = undefined;
      session.queuedSends = enqueueQueuedSend([], "one correction", []);
      // `queueSend` set this when the phone queued the block. The relay then
      // metered the `steerSend` that followed, so the text is paid for once.
      session.queuedSendRequiresRelay = true;
      sidebar.maybeFlushQueuedSends = vi.fn(async () => {});
      await sidebar.steerSend("one correction", session, { clientId: "phone" }, undefined, true);
      expect(request).not.toHaveBeenCalled();
      expect(session.queuedSends).toEqual([{ text: "one correction", chips: [] }]);
      // The flag is the whole defect: a flush with it standing goes back out as
      // `submitQueuedSend`, which the phone re-sends and the relay bills again.
      expect(session.queuedSendRequiresRelay).toBe(false);
      expect(sidebar.maybeFlushQueuedSends).toHaveBeenCalledTimes(1);
    },
  );

  it("interjects image content blocks from a queued attachment", async () => {
    const sidebar = makeSidebar();
    const { session, calls } = attachClient(sidebar, { honorContent: true });
    const chip = makeImageChip(stagingPng(), 1, "image/png");
    session.queuedSends = enqueueQueuedSend([], "look at this", [chip]);

    await sidebar.steerSend("look at this", session, undefined, [chip], true);

    expect(calls).toHaveLength(1);
    expect(calls[0].text).toBe("look at this");
    expect(calls[0].content).toEqual([
      expect.objectContaining({ type: "text", text: expect.stringContaining("[Image #1]") }),
      expect.objectContaining({
        type: "image",
        mimeType: "image/png",
        data: PNG.toString("base64"),
      }),
    ]);
    expect(session.queuedSends).toEqual([]);
    expect(sidebar.posted.some((m: HostMsg) => m.type === "userMessage" && (m as any).steer)).toBe(true);
    expect(sidebar.posted.find((m: HostMsg) => m.type === "userMessage")).toMatchObject({
      chips: [expect.objectContaining({ id: chip.id })],
    });
  });

  it.each(["image", "retention", "unsupported", "desk"])("keeps the correct relay requirement on %s fallback", async cause => {
    const sidebar = makeSidebar();
    const { session, request, client } = attachBackend(sidebar, new CodexBackend());
    session.status = "working";
    const chips = [makeImageChip(stagingPng(), 1, "image/png")];
    if (cause === "image") vi.spyOn(client, "honorsInterjectContent").mockReturnValue(false);
    if (cause === "retention") sidebar.retainUploadedFilesForSession.mockRejectedValueOnce(new Error("storage unavailable"));
    if (cause === "unsupported") request.mockRejectedValueOnce({ code: -32601 });
    if (cause === "desk") request.mockResolvedValueOnce({ outcome: "failed" });
    session.queuedSendRequiresRelay = true;
    session.queuedSends = enqueueQueuedSend([], "keep", chips);
    await sidebar.steerSend("keep", session, cause === "desk" ? undefined : { clientId: "phone" }, chips, true);
    expect(session.queuedSends).toEqual([{ text: "keep", chips }]);
    expect(session.queuedSendRequiresRelay).toBe(cause === "desk");
    sidebar.remoteClients = { clientsForActiveValue: () => [] };
    sidebar.handleSend = vi.fn();
    session.turnToken = undefined;
    session.status = "done";
    await sidebar.maybeFlushQueuedSends(session);
    expect(sidebar.handleSend).toHaveBeenCalledTimes(cause === "desk" ? 0 : 1);
  });

  it.each(["reset", "different", "deleted", "disposed"])("does not paint an uncertain write after %s", async change => {
    const sidebar = makeSidebar();
    const { session, request, client } = attachBackend(sidebar, new CodexBackend());
    sidebar.pendingConfirms = new Map();
    sidebar.postLocal = vi.fn();
    request.mockImplementationOnce(async (_method, _params, _onResolve, _timeout, dispatched) => {
      dispatched!();
      if (change === "different") session.activeSessionId = "s2";
      if (change === "deleted") session.deleted = true;
      if (change === "disposed") sidebar.pool.delete(session);
      if (change !== "deleted" && change !== "different") {
        sidebar.detachClient(session);
        if (change === "reset") session.buffer = [];
        client.emit("exit", 1);
      }
      throw new Error("transport closed");
    });
    const chip = makeExplicitChip("/old", "old");
    session.queuedSends = enqueueQueuedSend([], "old", [chip]);
    await sidebar.steerSend("old", session, undefined, [chip], true);
    expect(request).toHaveBeenCalledOnce();
    expect(client.listenerCount("exit")).toBe(0);
    if (change === "reset" || change === "disposed") expect(session.client).toBeUndefined();
    expect(sidebar.posted.map((m: HostMsg) => m.type)).toEqual(["queuedSends"]);
    expect(sidebar.postLocal).not.toHaveBeenCalled();
    expect(session.queuedSends).toEqual([]);
    expect(session.restoredChips).toEqual([]);
    expect(sidebar.reportRequester).toHaveBeenCalledWith(undefined, "warning", expect.stringContaining("could not confirm delivery"));
    expect(sidebar.reportRequester.mock.calls[0][2]).not.toMatch(/still visible|restored/i);
  });

  it("omits content on a text-only steer so the legacy wire stays byte-identical", async () => {
    const sidebar = makeSidebar();
    const { session, calls } = attachClient(sidebar);
    session.queuedSends = enqueueQueuedSend([], "just text", []);

    await sidebar.steerSend("just text", session, undefined, undefined, true);

    expect(calls).toEqual([{ text: "just text", content: undefined }]);
  });

  it.each([false, true])("omits ambient selections but keeps explicit steer attachments (queued=%s)", async (queued) => {
    const sidebar = makeSidebar();
    const { session, calls } = attachClient(sidebar);
    const ambient = makeImplicitChip("/ambient.ts", "ambient.ts", 1, 3000);
    const explicit = makeExplicitChip("/attached.ts", "attached.ts");
    session.chips = [ambient, explicit];
    if (queued) {
      session.queuedSends = enqueueQueuedSend([], "first", [explicit]);
      session.queuedSends = enqueueQueuedSend(session.queuedSends, "second", []);
    }

    await sidebar.steerSend(queued ? "first\n\nsecond" : "first", session, undefined, [explicit], queued);

    expect(calls).toHaveLength(1);
    expect(calls[0].text).toContain("Attached file: attached.ts");
    expect(calls[0].text).not.toContain("ambient.ts");
    expect(calls[0].text).toContain("first");
    if (queued) expect(calls[0].text).toContain("second");
    expect(session.chips).toContainEqual(ambient);
  });

  it("queues the whole item when the CLI would ignore content (0.2.x / unverified)", async () => {
    const sidebar = makeSidebar();
    const { session, calls } = attachClient(sidebar, { honorContent: false });
    const chip = makeImageChip(stagingPng(), 1, "image/png");
    session.queuedSends = enqueueQueuedSend([], "look at this", [chip]);

    await sidebar.steerSend("look at this", session, undefined, [chip], true);

    expect(calls).toEqual([]);
    expect(session.queuedSends).toHaveLength(1);
    expect(session.queuedSends[0].chips.map((c) => c.id)).toEqual([chip.id]);
    expect(sidebar.reportRequester).toHaveBeenCalledWith(
      undefined,
      "warning",
      expect.stringMatching(/cannot steer attachments/),
    );
    expect(sidebar.posted.some((m: HostMsg) => m.type === "userMessage")).toBe(false);
    expect(sidebar.posted.some((m: HostMsg) => m.type === "steerUnavailable")).toBe(false);
  });

  it("re-queues chips on -32601 and does not latch unavailable until that path", async () => {
    const sidebar = makeSidebar();
    const { session, calls } = attachClient(sidebar, { honorContent: true, result: "unsupported" });
    const chip = makeImageChip(stagingPng(), 1, "image/png");
    session.queuedSends = enqueueQueuedSend([], "look at this", [chip]);

    await sidebar.steerSend("look at this", session, undefined, [chip], true);

    expect(calls).toHaveLength(1);
    expect(session.queuedSends[0].chips.map((c) => c.id)).toEqual([chip.id]);
    expect(sidebar.posted.some((m: HostMsg) => m.type === "steerUnavailable")).toBe(true);
  });
});
