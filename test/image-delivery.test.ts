import { afterAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AcpClient } from "../src/acp";
import { makeImageChip } from "../src/chips";
import { backends, effortHost } from "./effort-harness";

// Two synthetic JPEGs captured from real portrait File selections in Chromium.
// The first half is red or blue respectively, the second is always green.
const storage = mkdtempSync(join(tmpdir(), "image-delivery-"));
afterAll(() => rmSync(storage, { recursive: true, force: true }));
const pair = ["red","blue"].map(color => readFileSync(join(__dirname,"fixtures","portrait-" + color + ".jpg")).toString("base64"));
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const cases = [
  ["text", []], ["image", [png]], ["mixed", [pair[0]]],
  ["pair", pair], ["three", [...pair, png]], ["four", [png, ...pair, png]],
] as const;
it("keeps a successful disk preview when a sibling attachment fails", () => {
  const { sidebar } = effortHost();
  sidebar.registerFullImage = () => "preview";
  const chip = makeImageChip(join(__dirname,"fixtures","portrait-blue.jpg"), 1, "image/jpeg");
  const frame = Object.getPrototypeOf(sidebar).localizeHistoryMessage.call(sidebar,
    { type:"chips", chips:[chip], attachmentWarning:"Another file failed" },
    { asWebviewUri: () => "local-preview" });
  expect(frame.chips[0].previewSrc).toBe("local-preview");
});

it("hands back an unreadable image-only send before the agent starts", async () => {
  const h = effortHost(undefined, false);
  const chip = makeImageChip(join(storage, "missing.png"), 1, "image/png");
  h.session.chips = [chip];
  await h.receive({type:"send", text:"", chips:[chip], requireChips:true});
  expect(h.client.prompt).not.toHaveBeenCalled();
  expect(h.remote).toContainEqual(expect.objectContaining({type:"restoreComposer", text:"", chips:[]}));
  expect(h.session.chips).toEqual([chip]);
});

describe("attachment admission", () => {
  it.each(["local", "remote"] as const)("DeepSeek delivers an image on its advertised model and retains it on a text model (%s)", async origin => {
    const backend = backends.find(backend => backend.provider === "deepseek")!;
    const h = effortHost(backend, false);
    const { sidebar, session, client, local, remote } = h;
    Object.assign(sidebar, { context: { globalStorageUri: { fsPath: storage } }, revealAndFocusComposer: vi.fn() });
    const calls: any[] = [];
    Object.assign(client, {
      deepseekImageModels: new Set(["vision"]), currentModelId: "vision", prompt: AcpClient.prototype.prompt, refreshCommands: vi.fn(),
      request: async (method: string, params: any) => { calls.push({ method, params }); return { stopReason: "end_turn" }; },
    });
    const receive = (msg: any) => origin === "remote" ? h.receive(msg) : sidebar.onMessage(msg, "local");
    await receive({ type: "pasteImage", mimeType: "image/png", data: png });
    expect(session.chips).toHaveLength(1);
    sidebar.usableProviders = () => ["deepseek"];
    sidebar.localPreviewChips = () => session.chips;
    sidebar.rehydrateWebviewFromFocused();
    sidebar.sendRemoteHistorySnapshot(session);
    for (const frames of [local, remote]) {
      expect(frames).toContainEqual(expect.objectContaining({ type: "session", currentModelId: "vision", imageAttachments: true }));
      expect(frames).toContainEqual(expect.objectContaining({ type: "modelChanged", modelId: "vision", imageAttachments: true }));
      frames.length = 0;
    }
    client.currentModelId = "text";
    sidebar.rehydrateWebviewFromFocused();
    sidebar.sendRemoteHistorySnapshot(session);
    for (const frames of [local, remote]) {
      const model = frames.filter(frame => frame.type === "modelChanged").at(-1);
      expect(model).toMatchObject({ modelId: "text" });
      expect(model).not.toHaveProperty("imageAttachments");
    }
    await receive({ type: "send", text: "Describe it", chips: session.chips });
    expect(calls).toHaveLength(0);
    expect(session.chips).toHaveLength(1);
    client.currentModelId = "vision";
    const read = sidebar.readImageChip.bind(sidebar);
    sidebar.readImageChip = async (...args: any[]) => {
      const result = await read(...args);
      client.currentModelId = "text";
      return result;
    };
    await receive({ type: "send", text: "Describe it", chips: session.chips });
    expect(calls).toHaveLength(0);
    expect(session.chips).toHaveLength(1);
    sidebar.readImageChip = read;
    client.currentModelId = "vision";
    await receive({ type: "send", text: "Describe it", chips: session.chips });
    expect(calls.filter(call => call.method === "session/prompt")).toHaveLength(1);
    expect(calls.find(call => call.method === "session/prompt").params.prompt).toContainEqual({ type: "image", mimeType: "image/png", data: png });
    expect(session.chips).toHaveLength(0);
  });
  it("replays live chips without repeating an old warning on desk or phone", () => {
    const { sidebar, session, local, remote } = effortHost();
    sidebar.usableProviders = () => [session.provider];
    sidebar.localPreviewChips = () => session.chips;
    sidebar.emit(session, { type: "chips", chips: [], attachmentWarning: "Try again" });
    for (const frames of [local, remote]) {
      expect(frames).toContainEqual(expect.objectContaining({ attachmentWarning: "Try again" }));
      frames.length = 0;
    }
    session.chips = [makeImageChip(join(storage, "new.png"), 1, "image/png")];
    sidebar.rehydrateWebviewFromFocused();
    sidebar.sendRemoteHistorySnapshot(session);
    for (const frames of [local, remote]) {
      expect(frames.filter(m => m.type === "chips")).toEqual([
        expect.objectContaining({ chips: [expect.objectContaining({ id: session.chips[0].id })] }),
      ]);
    }
  });

  it.each(["send", "queueSend", "steerSend"])("includes each photo once during a multi-select on %s", async type => {
    const { sidebar, session, client, local, blocksReceived } = effortHost(undefined, type !== "send");
    sidebar.context = { globalStorageUri: { fsPath: storage } };
    sidebar.revealAndFocusComposer = vi.fn();
    sidebar.host.showOpenDialog = async () => ["red", "blue"].map(c => join(__dirname, "fixtures", `portrait-${c}.jpg`));
    sidebar.localPreviewChips = () => session.chips.slice();
    Object.assign(client, {
      steering: { supported: true, acceptsContent: true },
      request: async (_method: string, params: any, _resolve: unknown, _timeout: unknown, write: () => void) => {
        write();
        blocksReceived.push(...params.prompt);
        return { outcome: "injected" };
      },
    });
    const importImage = sidebar.importImageFromDisk.bind(sidebar);
    let resume!: () => void;
    sidebar.importImageFromDisk = async (path: string, owner: unknown) => {
      if (path.endsWith("blue.jpg")) await new Promise<void>(resolve => { resume = resolve; });
      return importImage(path, owner);
    };
    const picking = sidebar.onMessage({ type: "pickFile" }, "local");
    await vi.waitFor(() => expect(resume).toBeDefined());
    const first = local.find(m => m.type === "chips");
    expect(first?.chips).toHaveLength(1);
    const sending = sidebar.onMessage({ type, text: "Compare", chips: first!.chips, requireChips: true }, "local");
    resume();
    await Promise.all([picking, sending]);
    const images = type === "queueSend"
      ? session.queuedSends.flatMap(q => q.chips.map(c => readFileSync(c.path).toString("base64")))
      : blocksReceived.filter(b => b.type === "image").map(b => b.data);
    expect(images).toEqual(pair);
    expect(session.chips).toEqual([]);
    expect(local.some(m => m.type === "restoreComposer")).toBe(false);
  });

  it.each(["", "keep this text"])("returns a failed send with a pending disk read (%s)", async text => {
    const { sidebar, session, local, client } = effortHost(undefined, false);
    if (text) {
      session.hasHistory = false;
      session.activeSessionId = undefined;
    }
    const chip = makeImageChip(join(__dirname, "fixtures", "portrait-blue.jpg"), 1, "image/jpeg");
    session.chips = [chip];
    const missing = sidebar.onMessage({ type: "dropFile", path: join(storage, "missing.jpg"), shift: false }, "local");
    const sending = sidebar.onMessage({ type: "send", text, chips: [chip], requireChips: true }, "local");
    session.activeSessionId = client.sessionId;
    await Promise.all([missing, sending]);
    expect(local.filter(m => m.type === "restoreComposer")).toEqual([
      { type: "restoreComposer", text, chips: [], sessionId: client.sessionId },
    ]);
    expect(session.chips).toEqual([chip]);
    expect(client.prompt).not.toHaveBeenCalled();
  });

  it("never pastes a failed draft into a replacement conversation", async () => {
    const { sidebar, session, local, client } = effortHost(undefined, false);
    session.activeSessionId = undefined;
    const missing = sidebar.onMessage({ type: "dropFile", path: join(storage, "missing.jpg"), shift: false }, "local");
    const sending = sidebar.onMessage({ type: "send", text: "private draft" }, "local");
    session.gen++;
    session.activeSessionId = "different";
    await Promise.all([missing, sending]);
    expect(local.some(m => m.type === "restoreComposer")).toBe(false);
    expect(client.prompt).not.toHaveBeenCalled();
  });
});

it("reserves the image number through a delayed refusal", async () => {
  const h = effortHost();
  Object.assign(h.sidebar, {context:{globalStorageUri:{fsPath:storage}},revealAndFocusComposer:vi.fn()});
  const paste = () => h.receive({type:"pasteImage",mimeType:"image/jpeg",data:pair[0]});
  await paste();
  let resolve!: () => void;
  Object.assign(h.client, { steering: {supported:true,acceptsContent:true},
    request: (_m: any,_p: any,_r: any,_t: any,write: any) => new Promise(r => {
      write();
      resolve = () => r({outcome:"failed"});
    }) });
  const pending = h.receive({type:"steerSend",text:"first",chips:h.session.chips});
  await vi.waitFor(() => expect(resolve).toBeDefined());
  await paste();
  resolve();
  await pending;
  expect(h.session.queuedSends[0].chips[0].imageIndex).toBe(1);
  expect(h.session.chips[0].imageIndex).toBe(2);
});

for (const backend of backends) {
  for (const action of ["send","queueSend","steerSend"]) {
    for (const [kind, data] of cases) {
      it(backend.provider + " " + action + " " + kind, async () => {
        const h = effortHost(backend, action !== "send");
        const { session, client, sidebar, receive } = h;
        Object.assign(sidebar, { context: { globalStorageUri: { fsPath: storage } }, revealAndFocusComposer: vi.fn() });
        const caps = backend.steeringCapabilities({
          agentInfo: { version: "1.5.30" }, agentCapabilities: { promptCapabilities: { image: true } },
          _meta: { steering: { supported: true } },
        }, { grokVersion: "1.0.5", grokVersionVerified: true });
        const calls: any[] = [];
        const answer = { outcome: "injected", stopReason: "end_turn" };
        Object.assign(client, {
          steering: caps, prompt: AcpClient.prototype.prompt, refreshCommands: vi.fn(),
          request: async (method: string, params: any, onResolve: any, _timeout: any, dispatch: any) => {
            calls.push({ method, params });
            dispatch?.();
            onResolve?.(answer);
            return answer;
          },
          ...(action === "steerSend" && backend.provider === "agy" ? {replaceablePrompt: {latest:Promise.resolve(answer)}} : {}),
        });
        const files = data.map((bytes, i) => ({ type: "pasteImage", mimeType: bytes === png ? "image/png" : "image/jpeg",
          data: bytes, previewId: "synthetic_preview_number_" + (i+1) }));
        await Promise.all(files.map(receive));
        const text = kind === "image" ? "" : "Compare the examples";
        if (backend.provider === "deepseek" && data.length) {
          expect(session.chips).toHaveLength(0);
          expect(sidebar.reportRequester).toHaveBeenCalledWith(expect.anything(), "error", expect.stringContaining("DeepSeek"));
          // Stale chip from an older client. No text-only downgrade.
          session.chips = files.map((f,i) => makeImageChip("/missing", i+1, f.mimeType));
        } else {
          expect(session.chips.map(c => readFileSync(c.path).toString("base64"))).toEqual(data);
          expect(session.chips.map(c => c.imageIndex)).toEqual(files.map((_,i) => i+1));
        }
        await receive({ type: action, text, chips: session.chips });
        if (action === "queueSend") {
          expect(calls).toHaveLength(0);
          h.finish();
          await sidebar.maybeFlushQueuedSends(session);
          const frame = h.remote.find(m => m.type === "submitQueuedSend")!;
          await receive({ type: "send", text, queuedSendId: frame.id });
        }
        if (backend.provider === "deepseek" && data.length) {
          expect(calls).toEqual([]);
          expect(action === "queueSend" ? session.queuedSendPaused : session.chips.length + session.restoredChips.length).toBeTruthy();
          return;
        }
        if (backend.provider === "deepseek" && action === "steerSend") {
          expect(calls).toEqual([]);
          expect(session.queuedSends.map(q => q.text)).toEqual([text]);
          return;
        }
        expect(calls).toHaveLength(1);
        const { method, params } = calls[0];
        expect(method).toBe(action !== "steerSend" || backend.provider === "agy" ? "session/prompt"
          : backend.provider === "grok" ? "_x.ai/interject" : "_session/steering");
        const blocks = params.content ?? params.prompt ?? [{type:"text", text:params.text}];
        expect(blocks.filter((b:any) => b.type === "image")).toEqual(files.map(({data, mimeType}) => ({type:"image", data, mimeType})));
        expect(blocks[0].text).toContain(text);
        expect(session.chips).toEqual([]);
        expect(session.queuedSends).toEqual([]);
      });
    }
  }
}
