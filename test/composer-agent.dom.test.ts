import { describe, expect, it } from "vitest";
import { bootWebview, click, dispatch } from "./webview-harness";

// What the composer asks before the host has named the conversation's agent.
// It used to start at "Ask Grok…" whatever the agent was, and kept it through
// a resumed Codex chat's whole start (owner, 2026-11-30: "Ask Grok continues
// even when I see Starting Codex"). It never guesses Grok now: the startup
// strip's agent, the host's hint on the desk, the phone's last-named agent,
// or "Ask the agent…".

const placeholder = (h: ReturnType<typeof bootWebview>) =>
  (h.doc.getElementById("input") as HTMLTextAreaElement).placeholder;

describe("the composer's agent before the host names it", () => {
  it("says the agent, not Grok, when nothing is known yet", async () => {
    const h = bootWebview({ ready: false });
    expect(placeholder(h)).toBe("Ask the agent…");
    await h.window.happyDOM.close();
  });

  it("uses the agent the desk's page was drawn with", async () => {
    const h = bootWebview({
      ready: false,
      beforeScripts: (w) => { (w as any).document.getElementById("input").dataset.agent = "codex"; },
    });
    expect(placeholder(h)).toBe("Ask Codex…");
    await h.window.happyDOM.close();
  });

  it("ignores a hint it does not know", async () => {
    const h = bootWebview({
      ready: false,
      beforeScripts: (w) => { (w as any).document.getElementById("input").dataset.agent = "constructor"; },
    });
    expect(placeholder(h)).toBe("Ask the agent…");
    await h.window.happyDOM.close();
  });

  it("follows the startup strip's agent until the session names one", async () => {
    const h = bootWebview({
      ready: false,
      beforeScripts: (w) => { (w as any).document.getElementById("input").dataset.agent = "claude"; },
    });
    dispatch(h.window, { type: "startupStatus", provider: "codex", stage: "loading", elapsedMs: 0 });
    expect(placeholder(h)).toBe("Ask Codex…");
    dispatch(h.window, { type: "session", sessionId: "s", provider: "codex", models: [] });
    dispatch(h.window, { type: "setBusy", value: false });
    expect(placeholder(h)).toBe("Ask Codex…");
    await h.window.happyDOM.close();
  });

  it("a phone remembers the agent its host last named, per device", async () => {
    const first = bootWebview({ remote: true, ready: false });
    expect(placeholder(first)).toBe("Ask the agent…");
    dispatch(first.window, { type: "session", sessionId: "s", provider: "claude", models: [] });
    expect(placeholder(first)).toBe("Ask Claude…");
    const stored = (first.window as any).localStorage.getItem("grok.remote.lastAgent:default");
    expect(stored).toBe("claude");
    await first.window.happyDOM.close();

    const again = bootWebview({
      remote: true,
      ready: false,
      beforeScripts: (w) => { (w as any).localStorage.setItem("grok.remote.lastAgent:default", stored); },
    });
    expect(placeholder(again)).toBe("Ask Claude…");
    await again.window.happyDOM.close();
  });
});

describe("a conversation that continued in another", () => {
  const continued = { type: "sessionName", sessionId: "old", name: "Fix login", cwd: "/work",
    continuedIn: { id: "new", title: "Fix login 2" } };

  it("is kept to read: the composer gives way to a card that opens the new one", async () => {
    const h = bootWebview();
    dispatch(h.window, continued);
    const card = h.doc.getElementById("session-superseded-banner")!;
    expect(card.textContent).toContain("This conversation continued in another");
    expect(card.textContent).toContain("open Fix login 2");
    expect(h.doc.body.classList.contains("session-superseded")).toBe(true);
    const input = h.doc.getElementById("input") as HTMLTextAreaElement;
    expect(input.disabled).toBe(true);
    expect((h.doc.getElementById("send-btn") as HTMLButtonElement).disabled).toBe(true);

    input.value = "one more thing";
    input.dispatchEvent(new (h.window as any).KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(h.posted.filter((m) => m.type === "send")).toEqual([]);

    click(h.window, card.querySelector(".session-superseded-btn")!);
    expect(h.posted.filter((m) => m.type === "resumeSession")).toEqual([
      { type: "resumeSession", id: "new", cwd: "/work", claim: true },
    ]);
    // The handoff row stays the last thing in the transcript.
    const transcript = h.doc.getElementById("messages")!;
    expect(transcript.lastElementChild?.classList.contains("continuation-link")).toBe(true);
    await h.window.happyDOM.close();
  });

  it("opens again for a conversation that did not continue, and for a new chat", async () => {
    const h = bootWebview();
    dispatch(h.window, continued);
    dispatch(h.window, { type: "sessionName", sessionId: "other", name: "Other", cwd: "/work" });
    expect(h.doc.getElementById("session-superseded-banner")).toBeNull();
    expect((h.doc.getElementById("input") as HTMLTextAreaElement).disabled).toBe(false);

    dispatch(h.window, continued);
    dispatch(h.window, { type: "clearMessages" });
    expect(h.doc.getElementById("session-superseded-banner")).toBeNull();
    expect(h.doc.body.classList.contains("session-superseded")).toBe(false);
    await h.window.happyDOM.close();
  });
});
