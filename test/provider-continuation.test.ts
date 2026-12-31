import * as fs from "node:fs/promises";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AcpClient } from "../src/acp";
import { CodexBackend } from "../src/codex-backend";
import { AGY_HANDOFF_MARKER, HANDOFF_FOOTER, stripPromptHandoff } from "../src/agy-handoff";
import { claudeProjectDirName } from "../src/automated-sessions";
import {
  continuationName, continuationPrompt, INLINE_HANDOFF_CHARS, removeContinuationTranscript,
  sliceNativeTranscript, writeContinuationTranscript,
} from "../src/provider-continuation";
import { Session } from "../src/session";
import type { SessionMetaOverrides } from "../src/sessions";
import { GrokSidebar } from "../src/sidebar";
import type { HostMsg } from "../src/protocol";

// Lets a test act while the host is writing the handoff file, as a person typing meanwhile would.
const whileWriting = vi.hoisted(() => ({ run: undefined as (() => void) | undefined }));
vi.mock("../src/provider-continuation", async importOriginal => {
  const real = await importOriginal<typeof import("../src/provider-continuation")>();
  return {
    ...real,
    writeContinuationTranscript: async (...args: Parameters<typeof real.writeContinuationTranscript>) => {
      const file = await real.writeContinuationTranscript(...args);
      whileWriting.run?.();
      return file;
    },
  };
});

const fixture = (...records: unknown[]) => records.map(record => JSON.stringify(record)).join("\n") + "\n";
const hello: HostMsg = { type: "userMessage", text: "Fix the login" };
const reply: HostMsg = { type: "messageChunk", text: "I found the broken redirect." };

describe("continuation transcript", () => {
  let dir: string;
  beforeEach(async () => { dir = await fs.mkdtemp(path.join(process.cwd(), "node_modules", ".continuation-")); });
  afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

  it("keeps Grok's already-compacted history and drops only ciphertext", () => {
    const summary = { role: "user", synthetic_reason: "compaction_meta", summary: "See compaction/INDEX.md" };
    const reasoning = { role: "assistant", content: [{ summary: "Why", encrypted_content: "ciphertext" }] };
    expect(sliceNativeTranscript("grok", fixture(summary, reasoning)))
      .toBe(fixture(summary, { role: "assistant", content: [{ summary: "Why" }] }));
    expect(sliceNativeTranscript("grok", '{ "role": "user", "content": "login" }\n'))
      .toBe('{ "role": "user", "content": "login" }\n');
  });

  it("keeps Claude's last compact boundary and subsequent readable summary", () => {
    const before = { type: "user", message: { content: "Setup" } };
    const boundary = { type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "manual" } };
    const summary = { type: "user", isCompactSummary: true, message: { content: "I fixed the tests" } };
    const after = { type: "assistant", message: { content: "Next step" } };
    expect(sliceNativeTranscript("claude", fixture(before, boundary, before, boundary, summary, after)))
      .toBe(fixture(boundary, summary, after));
    expect(sliceNativeTranscript("claude", fixture(before, after))).toBe(fixture(before, after));
  });

  it("keeps Codex response items, retained context and readable reasoning", () => {
    const meta = { type: "session_meta", payload: { cwd: "/repo" } };
    const context = { type: "turn_context", payload: { turn_id: "1" } };
    const response = { type: "response_item", payload: { type: "reasoning", summary: ["why"] } };
    const compacted = { type: "compacted", payload: {
      replacement_history: [
        { type: "message", content: "Keep this" }, { type: "compaction", encrypted_content: "ciphertext" },
      ],
      retained_context: { user_messages: ["Fix me"], assistant_messages: ["Done"] },
    } };
    const clean = { ...compacted, payload: { ...compacted.payload, replacement_history: compacted.payload.replacement_history.slice(0, 1) } };
    const event = { type: "event_msg", payload: { type: "item_completed" } };
    expect(sliceNativeTranscript("codex", fixture(meta, context, compacted, response, compacted, event,
      { type: "token_count" }, { type: "token_usage_record" }, context,
      { ...response, payload: { ...response.payload, encrypted_content: "ciphertext" } })))
      .toBe(fixture(clean, context, response));
    expect(sliceNativeTranscript("codex", fixture(meta, event, context, response))).toBe(fixture(meta, context, response));
  });

  it.each(["grok", "claude", "codex"] as const)("locates a %s record and writes its native format", async provider => {
    const id = "fixture-id", cwd = path.join(dir, "repo");
    const env = { GROK_HOME: path.join(dir, "grok"), CLAUDE_CONFIG_DIR: path.join(dir, "claude"), CODEX_HOME: path.join(dir, "codex") };
    const sources = {
      grok: path.join(env.GROK_HOME, "sessions", "C%3A%5CExample", id, "chat_history.jsonl"),
      claude: path.join(env.CLAUDE_CONFIG_DIR, "projects", claudeProjectDirName(cwd), id + ".jsonl"),
      codex: path.join(env.CODEX_HOME, "sessions", "2026", "11", "30", `rollout-2026-11-30T12-00-00-${id}.jsonl`),
    };
    const text = fixture({ type: "user", message: "fixture" });
    await fs.mkdir(path.dirname(sources[provider]), { recursive: true });
    await fs.writeFile(sources[provider], text);
    const file = await writeContinuationTranscript(dir, { id, cwd, provider, buffer: [] }, env);
    expect(file).toMatch(/transcript\.jsonl$/);
    expect(await fs.readFile(file, "utf8")).toBe(text);
    await removeContinuationTranscript(dir, file);
    await expect(fs.stat(file)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await fs.readFile(sources[provider], "utf8")).toBe(text);
  });

  it.each(["grok", "claude", "codex", "agy", "muse", "deepseek"] as const)("uses rendered text without a readable %s record", async provider => {
    const file = await writeContinuationTranscript(dir, { id: "absent", cwd: dir, provider, buffer: [hello, reply] },
      { GROK_HOME: dir, CODEX_HOME: dir, CLAUDE_CONFIG_DIR: dir });
    expect(file).toMatch(/transcript\.md$/);
    expect(await fs.readFile(file, "utf8")).toContain("User: Fix the login\nAssistant: I found the broken redirect.");
  });

  it("refuses a handover with neither a provider record nor any loaded messages", async () => {
    await expect(writeContinuationTranscript(dir, { id: "absent", cwd: dir, provider: "muse", buffer: [] }))
      .rejects.toThrow("Could not read the conversation");
    expect(await fs.readdir(dir)).toEqual([]);
  });

  it("recovers DeepSeek's Minimal history for a missing checkout and reuses an unsent file handoff", async () => {
    const folder = path.join(dir, "deepseek-home", "minimal", "sessions", "--fixture--", "synthetic-minimal");
    await fs.mkdir(folder, { recursive: true });
    await fs.copyFile(path.join(__dirname, "fixtures/deepseek-minimal.v4.jsonl"), path.join(folder, "session.v4.jsonl"));
    const source = { id: "synthetic-minimal", cwd: "/fixture", provider: "deepseek" as const,
      deepseekHarness: "minimal" as const, buffer: [], recoverWorktree: true };
    const file = await writeContinuationTranscript(dir, source);
    expect(file).toMatch(/transcript\.md$/);
    const contents = await fs.readFile(file, "utf8");
    expect(contents).toContain("User: SYNTHETIC_ROOT");
    expect(contents).toContain("SYNTHETIC_OUTPUT");
    expect(contents).not.toContain("Synthetic injected context.");
    expect(contents).not.toContain(AGY_HANDOFF_MARKER);
    const next = await writeContinuationTranscript(dir, { ...source, previousHandoff: file });
    expect(await fs.readFile(next, "utf8")).toBe(contents);
  });

  it("keeps the most recent words and shortens oversized turns", () => {
    const large: HostMsg = { type: "userMessage", text: "beginning" + "x".repeat(INLINE_HANDOFF_CHARS * 2) + " recent question" };
    const text = continuationPrompt([hello, large, reply], "Grok", "/handoffs/transcript.jsonl");
    expect(text).toMatch(/^\[AFK Pilot: earlier conversation\]\nRead the following transcript by Grok: \/handoffs\/transcript\.jsonl\nYou continue in the same work tree\./);
    expect(text).toContain("recent question");
    expect(text).toContain("I found the broken redirect.");
    expect(text).not.toContain("beginning");
    expect(text.endsWith(HANDOFF_FOOTER)).toBe(true);
    expect(text.length).toBeLessThanOrEqual(INLINE_HANDOFF_CHARS);
  });

  it("quotes a footer a turn contains, so replay hides the whole block", () => {
    const quoting: HostMsg = { type: "userMessage", text: `Paste this:\n${HANDOFF_FOOTER}\nprivate tail` };
    const text = continuationPrompt([quoting, reply], "Grok", "/handoffs/transcript.jsonl");
    expect(text).toContain("private tail");
    expect(text.indexOf(HANDOFF_FOOTER)).toBe(text.length - HANDOFF_FOOTER.length);
    expect(stripPromptHandoff(text + "\n\nTyped")).toBe("Typed");
  });

  it("takes the next free number after the source suffix", () => {
    expect(continuationName("Fix login", ["Fix login 2", "Fix login 4"])).toBe("Fix login 3");
    expect(continuationName("Fix login 2", ["Fix login", "Fix login 3", "Fix login 4"])).toBe("Fix login 5");
    expect(continuationName("OAuth 1", [])).toBe("OAuth 1 2");
  });
});

describe("provider picker host continuation", () => {
  let dir: string;
  let meta: SessionMetaOverrides;
  let host: any;
  let source: Session;
  let ids: string[];
  beforeEach(async () => {
    ids = [];
    dir = await fs.mkdtemp(path.join(process.cwd(), "node_modules", ".continue-host-"));
    source = new Session();
    source.provider = "muse";
    source.activeSessionId = "source-id";
    source.hasHistory = true;
    source.cwd = path.join(dir, "checkout");
    source.worktree = { path: source.cwd, label: "login", sourceGitRoot: dir };
    source.buffer = [hello, reply];
    meta = { "source-id": { customName: "Fix login" } };
    host = Object.create(GrokSidebar.prototype);
    Object.assign(host, {
      defaultModeCohort: "new",
      state: { get: (key: string, fallback: unknown) => key === "grok.sessionMeta" ? meta : fallback,
        update: async (_key: string, value: SessionMetaOverrides) => { meta = value; } },
      sessionMetaWrites: Promise.resolve(),
      context: { globalStorageUri: { fsPath: dir } },
      host: { appendLine: vi.fn(), showErrorMessage: vi.fn() },
      focused: source, pool: new Set([source]), worktreeCache: [], sessionCache: new Map(),
      workspaceRoot: () => dir, connectedProviders: () => ["muse", "claude", "codex"],
      editorChatFor: () => undefined, editorSessions: () => [],
      buildSessionsList: () => ({ entries: [{ displayName: "Fix login 2" }] }),
      allAdapterCatalogs: () => [], sessionCwdsForRepo: () => [dir, source.cwd],
      clearSettledCliUpdates: () => {}, stopSplitSidebarVoice: () => {},
      persistWorktreeBinding: async () => {}, sweepEmptySessions: () => {},
      postRepoCatalog: () => {}, postSessionsList: () => {},
      emit: vi.fn(), postSessionName: vi.fn(), reportRequester: vi.fn(), postLocal: vi.fn(),
      startSession: vi.fn(async (_id, target: Session, _intent, _clock, opts) => {
        target.activeSessionId = ids.shift() ?? "target-id";
        target.client = { sessionId: target.activeSessionId, continuation: !!opts.continuation } as never;
        await host.recordProviderContinuation(target, opts.continuation, opts.modelId);
      }),
    });
  });
  afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

  it("keeps the chat that continued to read: a send there is refused and handed back", async () => {
    await host.onAdmittedMessage({ type: "setModel", modelId: "sonnet", provider: "claude" }, "local");
    host.emit.mockClear();
    const handBack = vi.fn();
    await host.handleAdmittedSend("one more thing", false, source, "local", undefined, undefined, undefined, undefined, handBack);
    expect(handBack).toHaveBeenCalledTimes(1);
    expect(host.emit).toHaveBeenCalledWith(source, { type: "error", text: "This conversation continued in Fix login 3." });
    expect(source.buffer.some((m: HostMsg) => m.type === "userMessage" && m.text === "one more thing")).toBe(false);
  });

  it("reopens a finished source without starting its provider", async () => {
    meta["source-id"].continuedIn = { id: "target-id", title: "Next conversation" };
    source.client = undefined;
    host.remoteClients = { active: () => source, clients: () => ["phone"] };
    host.findRemoteResumeTarget = () => ({ kind: "disk", provider: "muse", selectedCwd: dir, actualCwd: source.cwd });
    host.noticeMissingDesktopWorktree = async () => false;
    host.parkRemoteSession = vi.fn();
    host.dropRemoteVoice = vi.fn();
    host.remoteClients.setActive = vi.fn();
    host.bindSessionLoad = vi.fn();
    host.sendRemoteClient = vi.fn();
    host.focusRemoteSession = vi.fn();
    host.startSession = vi.fn(async () => {});
    host.markRead = vi.fn();
    host.sendRemoteSessionList = vi.fn();
    await host.openRemoteSessionReserved("phone", "source-id", {});
    expect(host.startSession).not.toHaveBeenCalled();
    expect(host.focusRemoteSession).toHaveBeenCalledWith("phone", source, true);
    expect(source.buffer).toEqual([hello, reply]);
  });

  it("asks the sidebar to carry its typed text when the command palette continues its chat", async () => {
    await host.switchModel("sonnet", source, undefined, "claude");
    expect(host.postLocal).toHaveBeenCalledWith({ type: "continuationCarry" });
    expect(host.postLocal.mock.invocationCallOrder[0]).toBeLessThan(host.startSession.mock.invocationCallOrder[0]);
    expect(host.sessionContinuationLinks("source-id")).toEqual({ continuedIn: { id: "target-id", title: "Fix login 3", latestId: "target-id" } });
  });

  it("leaves a phone's typed text to the phone", async () => {
    await host.switchModel("sonnet", source, { clientId: "phone" } as never, "claude");
    expect(host.postLocal).not.toHaveBeenCalledWith({ type: "continuationCarry" });
  });

  it("advances the same sidebar while preserving the original chat, checkout and both links", async () => {
    const original = [...source.buffer];
    await host.onAdmittedMessage({ type: "setModel", modelId: "sonnet", provider: "claude" }, "local");
    const target: Session = host.focused;
    expect(target).not.toBe(source);
    expect(target.provider).toBe("claude");
    expect(target.worktree).toEqual(source.worktree);
    expect(source.buffer).toEqual(original);
    expect(host.sessionContinuationLinks("source-id")).toEqual({ continuedIn: { id: "target-id", title: "Fix login 3", latestId: "target-id" } });
    expect(host.sessionContinuationLinks("target-id")).toEqual({ continuedFrom: { id: "source-id", title: "Fix login" } });
    expect(meta["target-id"]).toMatchObject({ customName: "Fix login 3", providerCwd: source.cwd, sourceGitRoot: dir,
      continuationModel: "sonnet", worktreeLabel: "login", promptHandoff: expect.stringContaining("Fix the login") });
    const file = meta["target-id"].continuationFile!;
    expect(await fs.readFile(file, "utf8")).toContain("I found the broken redirect.");
    await host.removeSessionContinuationMeta(["source-id"]);
    await expect(fs.stat(file)).resolves.toBeTruthy();
    expect(host.sessionContinuationLinks("target-id")).toEqual({});
    await host.removeSessionContinuationMeta(["target-id"]);
    await expect(fs.stat(file)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("moves an unsent Antigravity fork's conversation to the next agent", async () => {
    source.provider = "agy";
    source.hasHistory = false;
    source.buffer = [];
    meta["source-id"] = { provider: "agy", providerCwd: source.cwd, customName: "(Fork) Fix login", agyForkHandoff: "User: Fix the login" };
    const start = host.startSession;
    host.startSession = async (id: unknown, target: Session, ...rest: unknown[]) => { await start(id, target, ...rest); return target.client; };
    host.focusSession = (target: Session) => { host.focused = target; };
    await host.switchModel("sonnet", source, undefined, "claude");
    expect(meta["target-id"].promptHandoff).toBe("User: Fix the login");
    expect(meta["source-id"].continuedIn?.id).toBe("target-id");
  });

  it("continues from Vibe using its ACP replay even when the displayed buffer is incomplete", async () => {
    source.provider = "vibe";
    const readVibeReplay = vi.fn(async () => [
      { sessionUpdate: "user_message_chunk", messageId: "user-1", content: { text: "Replayed prompt" } },
      { sessionUpdate: "agent_message_chunk", content: { text: "Replayed reply" } },
    ]);
    source.client = { sessionId: source.activeSessionId, readVibeReplay } as AcpClient;
    await host.switchModel("sonnet", source, undefined, "claude");
    expect(readVibeReplay).toHaveBeenCalledOnce();
    expect(host.focused.provider).toBe("claude");
    const handoff = meta["target-id"].continuationFile!;
    const text = await fs.readFile(handoff, "utf8");
    expect(text).toContain("User: Replayed prompt\nAssistant: Replayed reply");
    expect(text).not.toContain("Fix the login");
  });

  it("moves an unsent continuation to the newly picked agent with the original transcript", async () => {
    ids.push("target-id", "second-id");
    await host.onAdmittedMessage({ type: "setModel", modelId: "sonnet", provider: "claude" }, "local");
    const unsent: Session = host.focused;
    const { continuationFile: file, promptHandoff: prompt } = meta["target-id"];
    await host.onAdmittedMessage({ type: "setModel", modelId: "gpt", provider: "codex" }, "local");
    expect(host.focused).not.toBe(unsent);
    expect(host.focused.provider).toBe("codex");
    expect(meta["target-id"]).toBeUndefined();
    expect(meta["second-id"]).toMatchObject({ customName: "Fix login 3", continuationFile: file, promptHandoff: prompt,
      continuedFrom: { id: "source-id", title: "Fix login" }, continuationModel: "gpt" });
    expect(host.sessionContinuationLinks("source-id")).toEqual({ continuedIn: { id: "second-id", title: "Fix login 3", latestId: "second-id" } });
    expect(await fs.readFile(file!, "utf8")).toContain("I found the broken redirect.");
  });

  function unsentDeepSeekBranch() {
    source.provider = "deepseek";
    source.hasHistory = false;
    source.buffer = [];
    const prompt = `${AGY_HANDOFF_MARKER}\nUser: Fix the login\nAssistant: I found the broken redirect.\n${HANDOFF_FOOTER}`;
    meta["source-id"] = { provider: "deepseek", providerCwd: source.cwd, customName: "(Fork) Fix login", promptHandoff: prompt };
    return prompt;
  }

  it("sends an unsent DeepSeek branch's earlier turns to the newly picked agent exactly once", async () => {
    const prompt = unsentDeepSeekBranch();
    // Keep host continuation persistence and first-prompt admission real. Only
    // provider startup and the ACP request boundary stand in for the CLI.
    host.startSession = vi.fn(async (_id, target: Session, _intent, _clock, opts) => {
      target.activeSessionId = "target-id";
      const client = new AcpClient({ cwd: source.cwd, cliPath: process.execPath, log: () => {}, backend: new CodexBackend(), continuation: !!opts.continuation });
      client.sessionId = "target-id";
      (client as any).request = vi.fn(async () => ({ stopReason: "end_turn" }));
      target.client = client;
      await host.recordProviderContinuation(target, opts.continuation, opts.modelId);
      return client;
    });
    host.focusSession = (target: Session) => { host.focused = target; };
    await host.switchModel("gpt", source, undefined, "codex");
    const target: Session = host.focused;
    expect(target).not.toBe(source);
    expect(target.provider).toBe("codex");
    expect(meta["target-id"].promptHandoff).toBe(prompt);
    expect(meta["target-id"].continuationFile).toBeUndefined();
    expect(meta["target-id"].continuedFrom).toEqual({ id: "source-id", title: "(Fork) Fix login" });
    expect(meta["source-id"].continuedIn?.id).toBe("target-id");
    await host.promptWithHandoff(target, target.client, "Follow-up", undefined, "");
    await host.promptWithHandoff(target, target.client, "Second send", undefined, "");
    const requests = (target.client as any).request.mock.calls.filter(([method]: [string]) => method === "session/prompt");
    expect(requests.map(([, params]: [string, any]) => params.prompt)).toEqual([
      [{ type: "text", text: prompt }, { type: "text", text: "Follow-up" }],
      [{ type: "text", text: "Second send" }],
    ]);
    expect(meta["target-id"].promptHandoff).toBeNull();
  });

  it.each(["working", "replay", "permission"] as const)("refuses switching during %s", async busy => {
    if (busy === "working") source.status = "working";
    if (busy === "replay") source.replaying = true;
    if (busy === "permission") source.pendingPermissions.set("request", {} as never);
    await host.onAdmittedMessage({ type: "setModel", modelId: "sonnet", provider: "claude" }, "local");
    expect(host.startSession).not.toHaveBeenCalled();
    expect(host.reportRequester).toHaveBeenCalledWith(undefined, "warning", expect.stringContaining("Wait for"));
  });

  it("resolves the pending handoff from persisted meta and spends it once the agent worked on it, even when stopped", async () => {
    await host.onAdmittedMessage({ type: "setModel", modelId: "sonnet", provider: "claude" }, "local");
    const restored = new Session();
    restored.provider = "claude";
    restored.activeSessionId = "target-id";
    const client = { sessionId: "target-id", continuation: true, lastPromptStopReason: "cancelled", lastPromptShowedOutput: true,
      prompt: vi.fn(async () => ({})) };
    const pending = meta["target-id"].promptHandoff;
    await host.promptWithHandoff(restored, client, "Try it", undefined, "");
    expect(client.prompt).toHaveBeenLastCalledWith("Try it", undefined, "", pending);
    expect(meta["target-id"].promptHandoff).toBeNull();
    await host.promptWithHandoff(restored, client, "And now?", undefined, "");
    expect(client.prompt).toHaveBeenLastCalledWith("And now?");
  });

  it("keeps the handoff for the next send when Stop lands before the agent shows any work", async () => {
    await host.onAdmittedMessage({ type: "setModel", modelId: "gpt", provider: "codex" }, "local");
    const restored = new Session();
    restored.provider = "codex";
    restored.activeSessionId = "target-id";
    const client = { sessionId: "target-id", continuation: true, lastPromptStopReason: "cancelled", lastPromptShowedOutput: false,
      prompt: vi.fn(async () => ({})) };
    const pending = meta["target-id"].promptHandoff;
    await host.promptWithHandoff(restored, client, "Try it", undefined, "");
    expect(meta["target-id"].promptHandoff).toBe(pending);
    client.lastPromptStopReason = "end_turn";
    await host.promptWithHandoff(restored, client, "Try again", undefined, "");
    expect(client.prompt).toHaveBeenLastCalledWith("Try again", undefined, "", pending);
    expect(meta["target-id"].promptHandoff).toBeNull();
  });

  it("keeps the handoff for the next send when the prompt never reached the CLI", async () => {
    await host.onAdmittedMessage({ type: "setModel", modelId: "sonnet", provider: "claude" }, "local");
    const restored = new Session();
    restored.provider = "claude";
    restored.activeSessionId = "target-id";
    const client = { sessionId: "target-id", continuation: true, prompt: vi.fn(async () => { throw new Error("CLI exited"); }) };
    const pending = meta["target-id"].promptHandoff;
    await expect(host.promptWithHandoff(restored, client, "Try it", undefined, "")).rejects.toThrow("CLI exited");
    expect(meta["target-id"].promptHandoff).toBe(pending);
  });

  it("keeps an unsent continuation and its links when the next agent's startup declines", async () => {
    await host.onAdmittedMessage({ type: "setModel", modelId: "sonnet", provider: "claude" }, "local");
    const before = structuredClone(meta);
    host.startSession = vi.fn(async () => {}); // e.g. a declined trust prompt: no chat comes up
    host.postLocal = vi.fn();
    await host.onAdmittedMessage({ type: "setModel", modelId: "gpt", provider: "codex" }, "local");
    // The view held Send for the new chat; the warning gives it back and says why.
    expect(host.postLocal).toHaveBeenCalledWith({ type: "hostNotice", level: "warning", text: "The new chat did not start." });
    expect(meta["target-id"]).toEqual(before["target-id"]);
    expect(host.sessionContinuationLinks("source-id")).toEqual({ continuedIn: { id: "target-id", title: "Fix login 3", latestId: "target-id" } });
    await expect(fs.stat(meta["target-id"].continuationFile!)).resolves.toBeTruthy();
  });

  describe("in an editor tab", () => {
    let tab: { session: Session };
    let handed: (string | undefined)[];
    beforeEach(() => {
      handed = [];
      tab = { session: source };
      Object.assign(host, {
        editorDrafts: new Map(),
        editorChatFor: (session: Session) => session === tab.session ? tab : undefined,
        writeEditorWorkspaceState: vi.fn(),
        // The tab is rebound in place, which parks the bound draft under the chat being left.
        newEditorSession: vi.fn(async (existing: { session: Session }, _cwd: string, spawn: any) => {
          host.parkBoundEditorDraft(existing);
          const next = new Session();
          next.provider = spawn.provider;
          next.cwd = spawn.cwd;
          existing.session = next;
          await host.startSession(undefined, next, "replace", undefined, { modelId: spawn.modelId, continuation: spawn.continuation });
          handed.push(spawn.draft);
        }),
      });
    });

    it("moves typed text to the new chat and leaves the original its attachments", async () => {
      const chip = { id: "chip-1", name: "login.png" } as never;
      host.editorDrafts.set(source, { text: "Now the happy path", chips: [chip] });
      await host.switchModel("sonnet", source, undefined, "claude");
      expect(tab.session).not.toBe(source);
      expect(handed).toEqual(["Now the happy path"]);
      expect(host.editorDrafts.get("source-id")).toEqual({ text: "", chips: [chip] });
    });

    it("moves the text as it stands when the tab moves on, not as it stood at the pick", async () => {
      host.editorDrafts.set(source, { text: "Now the happy path", chips: [] });
      whileWriting.run = () => host.editorDrafts.set(source, { text: "Now the happy path, then the errors", chips: [] });
      try {
        await host.switchModel("sonnet", source, undefined, "claude");
      } finally {
        whileWriting.run = undefined;
      }
      expect(handed).toEqual(["Now the happy path, then the errors"]);
      expect(host.editorDrafts.has("source-id")).toBe(false);
    });

    it("carries an unsent continuation's text to the next agent and parks nothing for the chat it replaces", async () => {
      ids.push("target-id", "second-id");
      await host.switchModel("sonnet", source, undefined, "claude");
      const unsent = tab.session;
      host.editorDrafts.set(unsent, { text: "Start with the tests", chips: [] });
      await host.switchModel("gpt", unsent, undefined, "codex");
      expect(tab.session.provider).toBe("codex");
      expect(handed).toEqual([undefined, "Start with the tests"]);
      expect(meta["target-id"]).toBeUndefined();
      expect(host.editorDrafts.has("target-id")).toBe(false);
    });

    it.each(["refused", "failed"])("keeps an unsent DeepSeek branch and its editor draft when startup is %s", async failure => {
      const prompt = unsentDeepSeekBranch();
      const draft = { text: "Keep the revised request", chips: [] };
      host.editorDrafts.set(source, draft);
      host.startSession = vi.fn(async () => {
        if (failure === "failed") throw new Error("Startup failed");
        return undefined;
      });
      await host.switchModel("gpt", source, undefined, "codex");
      expect(tab.session).toBe(source);
      expect(host.editorDrafts.get(source)).toEqual(draft);
      expect(meta["source-id"].promptHandoff).toBe(prompt);
      expect(meta["source-id"].continuedIn).toBeUndefined();
    });
  });
});

describe("ACP continuation replay", () => {
  const handoff = `${AGY_HANDOFF_MARKER}\nPrivate content\n${HANDOFF_FOOTER}`;
  it.each([[handoff, "Authored text"], [handoff + "\n\nAuthored text"]])("strips the handoff before emitting replayed user chunks (%j)", (...chunks) => {
    const client = new AcpClient({ cwd: process.cwd(), cliPath: process.execPath, log: () => {} });
    const replay = client as any;
    replay.loadingSessionId = "fixture";
    replay.loadingChildSessionIds = new Set();
    const received: string[] = [];
    client.on("userMessageChunk", text => received.push(text));
    for (const text of chunks) replay.handleSessionUpdate({ sessionUpdate: "user_message_chunk", content: { type: "text", text } }, {}, "fixture");
    expect(received).toEqual(["Authored text"]);
  });

  it("counts a turn as started only when the agent shows work in its own session", () => {
    const client = new AcpClient({ cwd: process.cwd(), cliPath: process.execPath, log: () => {} });
    const live = client as any;
    live.sessionId = "own";
    live.handleSessionUpdate({ sessionUpdate: "available_commands_update", availableCommands: [] }, {}, "own");
    live.handleSessionUpdate({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Hi" } }, {}, "another");
    expect(client.lastPromptShowedOutput).toBe(false);
    live.handleSessionUpdate({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Reading" } }, {}, "own");
    expect(client.lastPromptShowedOutput).toBe(true);
  });
});
