import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { expect, it, vi } from "vitest";
import { GrokSidebar } from "../src/sidebar";
import { Session } from "../src/session";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";

it("updates one request, resolves it in the conversation, and delivers a host-authored follow-up", async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "chat-secret-host-"));
  const session = new Session();
  session.cwd = cwd;
  session.activeSessionId = "test-chat";
  session.status = "working";
  const view = { visible: true, webview: {} };
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
    focused: session, view,
    secretLocalViews: new WeakSet(),
    secretRemoteViews: new Set(),
    host: { workspaceRoot: () => cwd, appendLine: vi.fn() },
    remoteClients: { active: () => undefined, cwd: () => cwd },
    editorChatFor: () => undefined,
    authorizedSessionCwds: () => [cwd],
    postLocal: vi.fn(),
    emit: vi.fn(),
    withCloudHostWork: (run: () => unknown) => run(),
    pickerFor: () => undefined,
    continuationMeta: () => undefined,
    pool: { has: () => true },
    runPreparedPrompt: vi.fn(),
  });
  const ask = { name: "APP_TOKEN", reason: "Test email" };
  try {
    expect(sidebar.askChatSecret(session, ask).isError).toBe(true);
    await sidebar.onMessage({ type: "secretViewReady" }, "local");
    expect(sidebar.askChatSecret(session, ask).text).toContain("End your turn");
    const first = sidebar.emit.mock.lastCall?.[1].cards[0];
    expect(first?.status).toBe("open");
    sidebar.askChatSecret(session, { ...ask, reason: "Verify the mail job" });
    const cards = sidebar.emit.mock.lastCall?.[1].cards;
    expect(cards?.length).toBe(1);
    expect(cards?.[0]).toMatchObject({ id: first?.id, reason: "Verify the mail job" });
    const save = { type: "chatSecretAction", action: "save", requestId: "test-request", sessionId: session.activeSessionId,
      cardId: first.id, name: "RENAMED_KEY", value: ["faux", "token", "31Zk"].join("-"), file: ".env.local", acceptGit: true };
    expect(parseWebviewMsg({ ...save, file: "api/../.env" })).toBeNull();
    expect(parseWebviewMsg(save)?.type).toBe("chatSecretAction");
    await sidebar.onMessage({ ...save, sessionId: "a-different-chat" }, "local");
    expect(fs.existsSync(path.join(cwd, save.file))).toBe(false);
    await sidebar.onMessage(save, "local");
    expect(sidebar.postLocal.mock.lastCall?.[0].status).toBe("saved");
    expect(sidebar.emit.mock.lastCall?.[1].cards[0]).toMatchObject({ status: "saved", name: save.name });
    expect(sidebar.runPreparedPrompt.mock.calls.length).toBe(0);
    expect(session.agentMessages.snapshot().length).toBe(0);
    expect(fs.readFileSync(path.join(cwd, save.file), "utf8") === save.name + "=" + save.value).toBe(true);
    session.status = "idle";
    session.client = { sessionId: session.activeSessionId } as typeof session.client;
    await sidebar.maybeFlushQueuedSends(session);
    const prepared = sidebar.runPreparedPrompt.mock.lastCall;
    expect(prepared?.[2].includes("The person saved RENAMED_KEY in .env.local.")).toBe(true);
    expect(prepared?.[4].agentMessage).toBe(true);
    expect(JSON.stringify(prepared?.[3]).includes(save.value)).toBe(false);
    expect(JSON.stringify(sidebar.emit.mock.calls.map(([, msg]: unknown[]) => msg)).includes(save.value)).toBe(false);
    expect(JSON.stringify(sidebar.postLocal.mock.calls).includes(save.value)).toBe(false);
    expect(JSON.stringify(sidebar.host.appendLine.mock.calls).includes(save.value)).toBe(false);
  } finally { fs.rmSync(cwd, { force: true, recursive: true }); }
}, 90_000);
