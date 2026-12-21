import { describe, expect, it } from "vitest";
import { bootWebview, dispatch, press } from "./webview-harness";

describe("composer visual states", () => {
  it.each([{}, { vscode: true }, { remote: true }])("keeps quiet Send enabled and distinguishes text, attachments and Stop (%j)", surface => {
    const h = bootWebview(surface);
    const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
    const send = h.doc.querySelector<HTMLButtonElement>("#send-btn")!;
    const quiet = () => send.classList.contains("quiet");
    expect(quiet()).toBe(true);
    expect(send.disabled).toBe(false);
    input.value = "Draft";
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }) as unknown as Event);
    expect(quiet()).toBe(false);
    input.value = "";
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }) as unknown as Event);
    expect(quiet()).toBe(true);
    dispatch(h.window, { type: "chips", chips: [{ id: "file:one", path: "/a.txt", relPath: "a.txt" }] });
    expect(quiet()).toBe(false);
    expect(send.disabled).toBe(false);
    dispatch(h.window, { type: "setBusy", value: true });
    expect(send.title).toContain("Queue");
    expect(quiet()).toBe(false);
    expect(h.doc.querySelector(".send.stop:not([hidden])")).not.toBe(send);
    dispatch(h.window, { type: "chips", chips: [] });
    expect(send.classList.contains("stop")).toBe(true);
    expect(quiet()).toBe(false);
    dispatch(h.window, { type: "setBusy", value: false });
    expect(quiet()).toBe(true);
    h.window.close();
  });

  it("marks field interaction, clears on blur, and leaves programmatic focus neutral", () => {
    const h = bootWebview({ remote: true });
    const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
    const card = input.closest(".composer-card")!;
    const engaged = () => card.classList.contains("field-engaged");
    input.focus();
    expect(engaged()).toBe(false);
    press(h.window, input);
    expect(engaged()).toBe(true);
    input.blur();
    expect(engaged()).toBe(false);
    input.focus();
    expect(engaged()).toBe(false);
    input.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "a", bubbles: true }));
    expect(engaged()).toBe(true);
    input.blur();
    expect(engaged()).toBe(false);
    h.window.close();
  });
});
