import { afterEach, expect, it, vi } from "vitest";
import { Session } from "../src/session";
import { replayHost } from "./sidebar-replay-harness";
import { bootWebview, dispatch } from "./webview-harness";

afterEach(() => vi.restoreAllMocks());

function host(provider: "codex" | "claude", stored: Record<string, unknown>) {
  const session = new Session();
  session.activeSessionId = "chat";
  session.provider = provider;
  const { sidebar, local } = replayHost(session);
  Object.assign(sidebar, { sessionMetaWrites: Promise.resolve(), sendRemoteHistorySnapshot: vi.fn(),
    state: { get: (key: string, fallback: unknown) => stored[key] ?? fallback,
      update: async (key: string, value: unknown) => { stored[key] = value; } } });
  session.client = { supportsTurnFork: () => true, lastPromptStopReason: "end_turn" } as any;
  const post = (frame: any) => sidebar.emit(session, frame);
  return { sidebar, session, post, local };
}

function times(frames: any[]) {
  const h = bootWebview();
  dispatch(h.window, { type: "historyReplay", active: true });
  for (const msg of frames) dispatch(h.window, msg);
  dispatch(h.window, { type: "historyReplay", active: false });
  const labels = [...h.doc.querySelectorAll(".msg-timestamp")].map(el => el.textContent);
  h.window.close();
  return labels;
}

it.each(["codex", "claude"] as const)("%s keeps observed send and reply times across focus and restart", async provider => {
  const stored = {};
  const { session, sidebar, post } = host(provider, stored);
  const now = vi.spyOn(Date, "now").mockReturnValue(+new Date(2026, 8, 1, 16, 8));
  post({ type: "userMessage", text: "Private prompt" });
  post({ type: "agentStart" });
  session.forkPoints.reply("reply-id", false);
  post({ type: "messageChunk", text: "Private reply", agentMessageId: "reply-id" });
  now.mockReturnValue(+new Date(2026, 8, 1, 16, 10));
  sidebar.emitForkableTurnEnd(session, session.client, {}, { type: "agentEnd" });
  await sidebar.sessionMetaWrites;
  now.mockRestore();
  expect.soft(times(session.buffer)).toEqual(["4:08 PM", "4:10 PM"]);
  expect(JSON.stringify(stored)).not.toContain("Private");

  async function reopen(id: string, text = "Private prompt") {
    const cold = host(provider, stored);
    await cold.sidebar.replayLoadedHistory(cold.session, async () => {
      cold.session.replayUserRaw = text;
      cold.post({ type: "userMessageChunk", text });
      cold.post({ type: "messageChunk", text: "Private reply", agentMessageId: id,
        forkPoint: cold.session.forkPoints.reply(id, true) });
    }, "chat");
    return times(cold.local);
  }
  expect(await reopen("other")).toEqual(["", ""]);
  expect(await reopen("reply-id", "changed")).toEqual(["", "4:10 PM"]);
  expect(await reopen("reply-id")).toEqual(["4:08 PM", "4:10 PM"]);
});
