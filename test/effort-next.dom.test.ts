import { HOST_CAPABILITIES } from "../src/protocol";
import { describe, expect, it } from "vitest";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";
import { allowFromRemote, remoteRequiresBoundSession } from '../src/remote-policy';
import { parseRemoteWebviewMsg } from '../src/remote-frames';
import { effortHost } from "./effort-harness";
import { bootWebview, click, dispatch, pickerPage } from './webview-harness';

describe("effort for the next turn", () => {
  it("uses the existing bound-session preference route", () => {
    const m = { type: "setEffort", level: "low" };
    expect(parseRemoteWebviewMsg(m)).toEqual(m);
    expect(remoteRequiresBoundSession("setEffort")).toBe(true);
    for (const isCloud of [false, true]) {
      expect(allowFromRemote("setEffort", "propose", { isCloud })).toBe(true);
      expect(allowFromRemote("setEffort", "read-only", { isCloud })).toBe(false);
    }
  });

  it.each(["vscode", "desktop", "phone", "idle"])("applies the selected level on the next prompt (%s)", async surface => {
    const remote = surface === "phone";
    const busy = surface !== "idle";
    const view = bootWebview({ remote, vscode: surface === "vscode", ready: false,
      beforeScripts: w => {
        if (surface === "vscode") return;
        const rail = w.document.createElement("aside");
        rail.id = "projects-rail";
        rail.innerHTML = '<div id="rail-scroll"></div><div class="rail-foot"></div>';
        w.document.body.appendChild(rail);
      },
    });
    try {
      const { sidebar, session, token, values, client, prompts, modelId, finish, uninterrupted } = effortHost(undefined, busy);
      const model = client.availableModels[0];
      const deliver = (message: unknown) => {
        const parsed = remote ? parseRemoteWebviewMsg(message) : surface === "desktop" ? parseWebviewMsg(message) : message;
        expect(parsed).toBeTruthy();
        return sidebar.onMessage(parsed, remote ? "remote" : "local", remote ? "viewer" : undefined);
      };
      const { doc, window, posted } = view;
      for (const msg of [
        { ...sidebar.buildInitialStateMsg(), capabilities: HOST_CAPABILITIES, effort: "high" }, sidebar.providerStateMessage(),
        { type: "session", sessionId: "current", provider: "codex", currentModelId: model.modelId, models: [model] },
        { type: "userMessage", text: "go" }, ...(busy ? [{ type: "agentStart" }] : []),
        { type: "setBusy", value: busy, locked: false },
      ]) dispatch(window, msg);
      const toggle = () => click(window, doc.getElementById("gear-btn")!);
      toggle();
      if (busy) expect(doc.querySelector<HTMLButtonElement>(".model-picker-row")!.disabled).toBe(true);
      pickerPage(window, doc, "effort");
      posted.length = 0;
      const low = doc.querySelector<HTMLButtonElement>('.effort-picker-row[data-effort="low"]')!;
      expect(low.disabled).toBe(false);
      click(window, low);
      const changes = () => posted.filter(m => ["setEffort", "setModel", "cancel"].includes(m.type));
      const expected = { type: "setEffort", level: "low", ...(busy ? {
        nextTurn: { sessionId: "current", provider: "codex", modelId },
      } : { pickerCommitId: expect.any(String) }) };
      if (busy) expect(changes()).toEqual([expected]);
      toggle();
      if (busy) {
        dispatch(window, { type: "modelChanged", modelId: model.modelId, effort: "high" });
        pickerPage(window, doc, "effort");
        expect(doc.querySelector('.effort-picker-row[aria-checked="true"]')?.getAttribute("data-effort")).toBe("low");
        doc.querySelector(".effort-picker-row")!.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as any);
        expect(doc.getElementById("gear-popover")!.hidden).toBe(true);
      }
      expect(changes()).toEqual([expected]);
      await deliver(changes()[0]);
      expect(values["grok.defaultEffortByProvider"]?.codex).toBe("low");
      if (token) {
        expect(session.turnToken).toBe(token);
        expect(client.currentReasoningEffort).toBe("high");
        expect(prompts).toEqual([]);
        finish();
        dispatch(window, { type: "agentEnd" });
        dispatch(window, { type: "setBusy", value: false });
      }
      posted.length = 0;
      const input = doc.getElementById("input") as HTMLTextAreaElement;
      input.value = "next";
      input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }) as any);
      const send = posted.find(m => m.type === "send");
      expect(send?.text).toBe("next");
      await deliver(send);
      expect(prompts).toEqual(["low"]);
      uninterrupted();
    } finally { view.window.close(); }
  });
});
