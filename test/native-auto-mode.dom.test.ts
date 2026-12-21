/**
 * Claude Code's native Auto in the mode picker: offered only when the host
 * advertises it (Claude sessions), described as the agent deciding and asking,
 * and never offered by the fallback list an older host gets.
 */
import { describe, expect, it } from "vitest";
import { bootWebview, click, dispatch, pickerPage } from "./webview-harness";

function openModes(h: ReturnType<typeof bootWebview>) {
  const pop = h.doc.getElementById("gear-popover") as HTMLElement;
  pickerPage(h.window, h.doc, "mode");
  return pop;
}
const labels = (doc: Document) => [...doc.querySelectorAll("#gear-popover .mode-item-label")].map((el) => el.textContent);
const descs = (doc: Document) => [...doc.querySelectorAll("#gear-popover .mode-item-desc")].map((el) => el.textContent);

describe("native Auto mode in the picker", () => {
  it.each([{}, { remote: true }])("offers Claude's Auto beside Agent, Plan and Bypass permissions, and posts it (%j)", (surface) => {
    const h = bootWebview(surface);
    dispatch(h.window, { type: "providerState", providers: [{ id: "claude", connected: true }] });
    dispatch(h.window, { type: "session", sessionId: "c", provider: "claude", models: [] });
    dispatch(h.window, { type: "modeChanged", modeId: "auto", modes: ["agent", "auto", "plan", "yolo"] });
    expect(h.doc.getElementById("gear-btn")!.title).toContain("Auto mode");
    openModes(h);
    expect(labels(h.doc)).toEqual(["Agent mode", "Auto mode", "Plan mode", "Bypass permissions"]);
    expect(descs(h.doc)[1]).toBe("Claude decides which actions are safe to run and asks you about the rest");
    click(h.window, h.doc.querySelectorAll(".mode-popover-item")[0]);
    expect(h.posted).toContainEqual({ type: "setMode", modeId: "agent" });
  });

  it("never offers Auto to a host that does not advertise its modes", () => {
    const h = bootWebview();
    dispatch(h.window, { type: "providerState", providers: [{ id: "claude", connected: true }] });
    dispatch(h.window, { type: "session", sessionId: "c", provider: "claude", models: [] });
    dispatch(h.window, { type: "modeChanged", modeId: "agent" });
    openModes(h);
    expect(labels(h.doc)).toEqual(["Agent mode", "Plan mode", "Bypass permissions"]);
  });

  // Pawel, 2026-11-30: "call it Bypass ... Same for Agy, so people don't confuse it with Auto".
  it.each([["claude", ["agent", "auto", "plan", "yolo"]], ["agy", ["agent", "acceptEdits", "auto", "plan", "yolo"]], ["agy", ["agent", "yolo"]]])(
    "names %s's Auto accept Bypass permissions, in the footer too (%j)", (provider, modes) => {
      const h = bootWebview();
      dispatch(h.window, { type: "providerState", providers: [{ id: provider as string, connected: true }] });
      dispatch(h.window, { type: "session", sessionId: "c", provider, models: [] });
      dispatch(h.window, { type: "modeChanged", modeId: "yolo", modes });
      expect(h.doc.getElementById("gear-btn")!.title).toContain("Bypass permissions");
      openModes(h);
      expect(labels(h.doc).at(-1)).toBe("Bypass permissions");
      expect(labels(h.doc)).not.toContain("Auto accept");
    });

  // Pawel, 2026-11-30: "are those identical icons?" Accept edits wore Auto's shield.
  it.each([["claude", ["agent", "auto", "plan", "yolo"]], ["agy", ["agent", "acceptEdits", "auto", "plan", "yolo"]],
    ["codex", ["agent", "askApproval", "plan", "yolo"]]])("gives every %s mode its own icon (%j)", (provider, modes) => {
    const h = bootWebview();
    dispatch(h.window, { type: "providerState", providers: [{ id: provider as string, connected: true }] });
    dispatch(h.window, { type: "session", sessionId: "c", provider, models: [] });
    dispatch(h.window, { type: "modeChanged", modeId: "agent", modes });
    openModes(h);
    const icons = [...h.doc.querySelectorAll("#gear-popover .mode-item-icon")].map((el) => el.innerHTML);
    expect(icons).toHaveLength(modes.length);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it.each(["grok", "codex", "deepseek"])("keeps the name Auto accept for %s, which has no Auto of its own", (provider) => {
    const h = bootWebview();
    dispatch(h.window, { type: "session", sessionId: "c", provider, models: [] });
    dispatch(h.window, { type: "modeChanged", modeId: "yolo", modes: ["agent", "yolo"] });
    expect(h.doc.getElementById("gear-btn")!.title).toContain("Auto accept");
  });
});

describe("Codex modes in the picker", () => {
  it.each([{}, { remote: true }])("offers four modes on an advertising host (%j)", (surface) => {
    const h = bootWebview(surface);
    dispatch(h.window, { type: "session", sessionId: "c", provider: "codex", models: [] });
    dispatch(h.window, { type: "modeChanged", modeId: "askApproval", modes: ["agent", "askApproval", "plan", "yolo"] });
    expect(h.doc.getElementById("gear-btn")!.title).toContain("Ask for approval");
    for (const [index, modeId] of ["agent", "askApproval", "plan", "yolo"].entries()) {
      openModes(h);
      expect(labels(h.doc)).toEqual(["Agent mode", "Ask for approval", "Plan mode", "Auto accept"]);
      expect(descs(h.doc)[1]).toContain("You decide every request");
      expect(descs(h.doc)[2]).toContain("review before implementation");
      dispatch(h.window, { type: "modeChanged", modeId: modeId === "agent" ? "askApproval" : "agent", modes: ["agent", "askApproval", "plan", "yolo"] });
      click(h.window, h.doc.querySelectorAll(".mode-popover-item")[index]);
      expect(h.posted.at(-1)).toEqual({ type: "setMode", modeId });
    }
  });

  it.each([{ modes: undefined }, { modes: ["agent", "yolo"] }])("keeps the old Codex menu with legacy modes %j", ({ modes }) => {
    const h = bootWebview({ remote: true });
    dispatch(h.window, { type: "session", sessionId: "c", provider: "codex", models: [] });
    dispatch(h.window, { type: "modeChanged", modeId: "agent", modes });
    openModes(h);
    expect(labels(h.doc)).toEqual(["Agent mode", "Auto accept"]);
  });
});
