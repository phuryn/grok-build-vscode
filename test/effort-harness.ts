import { expect, vi } from "vitest";
import { tmpdir } from "node:os";
import { AcpClient } from "../src/acp";
import type { AcpBackend } from "../src/acp-backend";
import { CodexBackend } from "../src/codex-backend";
import { AgyBackend } from "../src/agy-backend";
import { ClaudeBackend } from "../src/claude-backend";
import { grokBackend } from "../src/grok-backend";
import { MuseBackend } from "../src/muse-backend";
import { DeepSeekBackend } from "../src/deepseek-backend";
import { parseRemoteWebviewMsg } from "../src/remote-frames";
import { beginTurn, endTurn, Session } from "../src/session";
import { replayHost } from "./sidebar-replay-harness";

export const backends = [new CodexBackend(), new AgyBackend(), grokBackend, new ClaudeBackend(),
  new MuseBackend(), new DeepSeekBackend({ storageRoot: tmpdir() })];

// Exercise the real session, send preflight, queue, ACP client setter and provider
// translation. Replace transport, ancillary host services and the final prompt.
export function effortHost(backend: AcpBackend = new CodexBackend(), busy = true) {
  const session = new Session();
  const modelId = "probe-model", sessionId = "current";
  session.activeSessionId = sessionId;
  session.provider = backend.provider;
  session.status = busy ? "working" : "done";
  session.hasHistory = true;
  const token = busy ? beginTurn(session) : undefined;
  const events: string[] = [], prompts: string[] = [], values: Record<string, any> = {};
  const blocksReceived: any[] = [];
  const client = new AcpClient({ cliPath: "unused", cwd: process.cwd(), backend, log: () => {} });
  const request = vi.fn(async (method: string, params: any) => {
    const level = method === "session/set_model" ? params._meta?.reasoningEffort : params.value;
    events.push((token && session.turnToken === token ? "during:" : "after:") + level);
    if (backend.provider === "grok") {
      // The Grok notification, not the success result, sets the effective level.
      await (client as any).handleServerRequest({ method: "x.ai/session_notification", params: {
        sessionId, update: { sessionUpdate: "model_changed", reasoning_effort: level, model_id: modelId },
      } });
    }
    return { _meta: { model: { Ok: true } } };
  });
  Object.assign(client, {
    sessionId, currentModelId: modelId, currentReasoningEffort: "high", request, cancel: vi.fn(),
    availableModels: [{ modelId, name: modelId, supportsReasoningEffort: true, reasoningEfforts: ["low", "high"], reasoningEffort: "high" }],
    prompt: vi.fn(async (blocks: any[]) => {
      blocksReceived.push(...blocks);
      prompts.push(String(client.currentReasoningEffort));
      events.push("prompt");
      return {};
    }),
  });
  session.client = client;
  const host = replayHost(session);
  const { sidebar } = host;
  Object.assign(sidebar, {
    sessionMetaWrites: Promise.resolve(),
    pool: new Set([session]), pendingAttach: new Set(),
    remoteMediaDeps: { readFile: () => Buffer.from([1, 2, 3]), toBase64: (b: Uint8Array) => Buffer.from(b).toString("base64") },
    state: { get: (k: string, fallback: any) => values[k] ?? fallback, update: async (k: string, v: any) => { values[k] = v; } },
    waitForSessionStart: vi.fn(), reportRequester: vi.fn(), retainUploadedFilesForSession: vi.fn(),
    rememberGrokConfig: vi.fn(), startSession: vi.fn(), restartSession: vi.fn(), pickRestartMode: vi.fn(),
    reportActivation: vi.fn(), reportRemoteMessage: vi.fn(), maybeAskToAddProject: vi.fn(),
    cancelPendingStarPrompt: vi.fn(), startTurnDiffBaseline: vi.fn(), noteSessionActivity: vi.fn(),
    scheduleStarPrompt: vi.fn(), emitForkableTurnEnd: vi.fn(), noteLiveTurnEnded: vi.fn(),
    setProviderNeedsLogin: vi.fn(), maybeGenerateTitle: vi.fn(), postSessionName: vi.fn(),
    setStatus: (s: Session, status: Session["status"]) => { s.status = status; },
  });
  const receive = async (m: unknown) => {
    const parsed = parseRemoteWebviewMsg(m);
    if (!parsed) throw Error("phone message rejected by parser");
    await sidebar.onMessage(parsed, "remote", "viewer");
  };
  const finish = () => {
    expect(session.turnToken).toBe(token);
    expect(endTurn(session, token!)).toBe(true);
    session.status = "done";
  };
  const uninterrupted = () => {
    expect(client.cancel).not.toHaveBeenCalled();
    expect(sidebar.startSession).not.toHaveBeenCalled();
    expect(sidebar.restartSession).not.toHaveBeenCalled();
    expect(sidebar.pickRestartMode).not.toHaveBeenCalled();
  };
  return { ...host, sessionId, modelId, token, values, events, prompts, blocksReceived, client, request, receive, finish, uninterrupted };
}
