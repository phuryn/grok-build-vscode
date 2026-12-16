import { afterAll, expect, it, vi } from "vitest";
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
