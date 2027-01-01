/**
 * Connecting an agent from a phone, in the real webview.
 *
 * The panel this replaces was a dead end: "accounts can only be connected on
 * the computer running this workspace." What a DOM run has to show is that the
 * dead end is gone in the ways that matter — a button that posts the SAME
 * message the desk posts (so there is one capability, not two), a code that
 * arrives mid-flow and is copyable, and a provider that genuinely cannot work
 * here saying so without offering a retry that would loop.
 *
 * The desk surface renders from the same function, so it is pinned here too:
 * nothing about this feature may change what someone at their computer sees.
 */
import { describe, expect, it } from "vitest";
import { bootWebview, click, dispatch, type Harness } from "./webview-harness";

function boot(opts: { remote?: boolean; caps?: Record<string, unknown> } = {}) {
  const h = bootWebview({ remote: opts.remote });
  dispatch(h.window, {
    type: "initialState",
    effort: "", cwd: "/w", useCtrlEnter: false, extVersion: "3.18.0",
    showThinking: false, expandCommandOutputs: false, steerByDefault: false,
    soundNotifications: false, processingSound: false, inputNeededSound: false, readRepliesAloud: false,
    appPurpose: "coding",
    capabilities: opts.caps ?? { remoteAgentSignIn: true },
  });
  h.posted.length = 0;
  return h;
}

// Where the connect flow renders. Since 3.19.9 a LIVE flow renders in the
// connect wizard — one renderer, in a dialog, because the welcome card cannot
// paint over a conversation and Settings had grown a second copy to work
// around that. The card is still the empty-state OFFER, so this helper reads
// whichever is showing and every assertion below keeps its original meaning.
const onb = (h: Harness) =>
  (h.doc.querySelector(".connect-wizard-body") as HTMLElement | null)
  ?? (h.doc.querySelector("#welcome-onboarding") as HTMLElement);
const text = (h: Harness) => (onb(h).textContent || "").replace(/\s+/g, " ").trim();
const actions = (h: Harness) =>
  [...onb(h).querySelectorAll(".onb-action")].map((el) => (el.querySelector("strong")?.textContent || el.textContent || "").trim());
const byAct = (h: Harness, act: string) =>
  onb(h).querySelector(`[data-act="${act}"]`) as HTMLElement | null;

function onboarding(h: Harness, extra: Record<string, unknown>) {
  dispatch(h.window, { type: "onboarding", state: "auth-required", platform: "linux", provider: "grok", ...extra });
}

describe("a phone with nothing connected", () => {
  it.each(["cancel", "failed", "unavailable"])("offers sign-in again when first Connect ends with %s", outcome => {
    const h = boot({ remote: true });
    dispatch(h.window, { type: "session", sessionId: "c", provider: "codex", models: [] });
    const account = (connected: boolean) => dispatch(h.window, {
      type: "providerState", providers: [{ id: "codex", connected, needsLogin: connected }],
    });
    const flow = (device?: Record<string, unknown>) => onboarding(h, { state: "codex-login", provider: "codex", device });
    const card = () => h.doc.getElementById("provider-signin-card");
    account(false);
    flow();
    click(h.window, byAct(h, "connectRemote")!);
    account(true);
    expect(card()).toBeNull();
    const preflight = { reason: "One setting first", steps: ["Turn on device authorization"] };
    if (outcome !== "unavailable") {
      flow({ status: "waiting", code: "ABCD", preflight });
      expect(card()).toBeNull();
    }
    if (outcome === "cancel") flow();
    else flow({ status: outcome, message: "Try again", preflight });
    expect(card()?.querySelector("button")).toBeTruthy();
    flow({ status: "verifying", preflight });
    expect(card()?.textContent ?? "").not.toContain("sign-in expired");
  });

  it("distinguishes consent on the first Connect from a later expired credential", () => {
    const h = boot({ remote: true });
    const account = (connected: boolean, needsLogin = false) => dispatch(h.window, {
      type: "providerState", providers: [{ id: "grok", connected, needsLogin }],
    });
    const card = () => h.doc.getElementById("provider-signin-card");
    account(false);
    onboarding(h, { state: "connect-agent" });
    click(h.window, byAct(h, "connectRemote")!);
    account(true, true);
    expect(card()).toBeNull();
    for (const status of ["starting", "waiting", "verifying"]) {
      onboarding(h, { device: { status } });
      expect(card()).toBeNull();
    }
    account(true);
    onboarding(h, { device: { status: "done" } });
    account(true, true);
    expect(card()?.textContent).toContain("sign-in expired");
  });

  it("shows a machine sign-in started from another conversation", () => {
    const h = boot({ remote: true });
    dispatch(h.window, { type: "session", sessionId: "muse-chat", provider: "muse", models: [] });
    dispatch(h.window, { type: "userMessage", text: "Working in Muse" });
    onboarding(h, { state: "agy-login", provider: "agy", deviceWide: true,
      device: { status: "waiting", needsCode: true, url: "https://accounts.google.com/o/oauth2/auth" } });
    expect(h.doc.querySelector(".connect-wizard-body .onb-code-input")).not.toBeNull();
    expect(h.doc.querySelector("#messages")!.textContent).toContain("Working in Muse");
  });

  it("keeps an error for a different conversation out of a phone restore", () => {
    const h = boot({ remote: true });
    let restoring = "muse-chat";
    Object.assign(h.window, { __grokRestoringSessionId: () => restoring });
    const error = { type: "error", sessionId: "agy-chat", text: "Antigravity could not start." };
    dispatch(h.window, { type: "session", sessionId: "muse-chat", provider: "muse", models: [] });
    dispatch(h.window, error);
    expect(h.doc.querySelector(".msg.error")).toBeNull();
    restoring = "agy-chat";
    dispatch(h.window, error);
    expect(h.doc.querySelector(".msg.error")?.textContent).toContain(error.text);
  });

  it("shows a desk start error for a continuation opened from the transcript", async () => {
    const h = boot({ remote: false });
    try {
      dispatch(h.window, { type: "session", sessionId: "source", provider: "grok", models: [] });
      dispatch(h.window, { type: "sessionName", sessionId: "source", cwd: "/w", name: "Old conversation",
        continuedIn: { id: "agy-chat", title: "Antigravity conversation" } });
      dispatch(h.window, { type: "userMessage", text: "The old conversation's prompt" });
      click(h.window, h.doc.querySelector(".continuation-link.in")!);
      expect(h.posted).toContainEqual({ type: "resumeSession", id: "agy-chat", cwd: "/w", claim: true });
      dispatch(h.window, { type: "sessionOpening", sessionId: "agy-chat" });
      dispatch(h.window, { type: "clearMessages" });
      dispatch(h.window, { type: "setBusy", value: false });
      const error = "Antigravity sign-in is already in progress. Finish it, then try again.";
      dispatch(h.window, { type: "error", sessionId: "agy-chat", text: error });
      expect(h.doc.querySelector(".msg.error")?.textContent).toContain(error);
      expect(h.doc.querySelector("#messages")!.textContent).not.toContain("The old conversation's prompt");
    } finally {
      await h.window.happyDOM.close();
    }
  });

  it("keeps the Muse device URL and code visible in a desk wizard", () => {
    const h = boot({ remote: false });
    dispatch(h.window, { type: "providerState", providers: [{ id: "muse", connected: false }] });
    onboarding(h, { state: "muse-login", provider: "muse" });
    click(h.window, byAct(h, "connectProvider")!);
    expect(h.posted).toContainEqual({ type: "runGrokLogin", provider: "muse" });
    onboarding(h, { state: "muse-login", provider: "muse",
      device: { status: "waiting", url: "https://auth.meta.com/device", code: "ABCD-EFGH" } });
    expect(h.doc.querySelector(".connect-wizard-body")).not.toBeNull();
    expect(text(h)).toContain("ABCD-EFGH");
    expect(onb(h).innerHTML).toContain("https://auth.meta.com/device");
    expect(h.doc.querySelector("#welcome-onboarding")!.textContent).not.toContain("ABCD-EFGH");
  });

  it("runs Muse's device flow in the shared wizard from a Windows browser on a Mac host", () => {
    const h = boot({ remote: true });
    Object.defineProperty(h.window.navigator, "platform", { value: "Win32", configurable: true });
    dispatch(h.window, { type: "providerState", providers: [{ id: "muse", connected: false }] });
    onboarding(h, { state: "muse-login", provider: "muse", platform: "darwin" });
    expect(actions(h)).toContain("Connect Muse Code");
    click(h.window, byAct(h, "connectRemote")!);
    expect(h.posted).toContainEqual({ type: "runGrokLogin", provider: "muse" });
    onboarding(h, { state: "muse-login", provider: "muse", platform: "darwin",
      device: { status: "waiting", url: "https://auth.meta.com/oauth/device/?code=FLVM-CRRJ", code: "FLVM-CRRJ" } });
    expect(h.doc.querySelector(".connect-wizard-body")).not.toBeNull();
    expect(text(h)).toContain("FLVM-CRRJ");
    expect(onb(h).querySelector(".onb-code-input")).toBeNull();
    expect(h.doc.querySelector("#welcome-onboarding")!.textContent).not.toContain("FLVM-CRRJ");
    onboarding(h, { state: "muse-login", provider: "muse", device: { status: "failed", message: "Code expired" } });
    const retry = byAct(h, "connectRemote")!;
    expect(retry).not.toBeNull();
    h.posted.length = 0;
    click(h.window, retry);
    expect(h.posted).toEqual([{ type: "runGrokLogin", provider: "muse" }]);
    dispatch(h.window, { type: "providerState", providers: [{ id: "grok", connected: true }] });
    h.posted.length = 0;
    click(h.window, retry);
    expect(h.posted).toEqual([]);
  });

  it("does not offer Muse sign-in when the execution host reports the provider unavailable", () => {
    const h = boot({ remote: true });
    const unavailableReason = "This provider is disabled by the host administrator";
    dispatch(h.window, { type: "providerState", providers: [{ id: "muse", connected: false, unavailableReason }] });
    onboarding(h, { state: "muse-login", provider: "muse", platform: "win32" });
    expect(text(h)).toContain(unavailableReason);
    expect(byAct(h, "connectRemote")).toBeNull();
  });

  it("offers to connect, instead of saying it cannot be done here", () => {
    const h = boot({ remote: true });
    onboarding(h, {});
    expect(text(h)).not.toMatch(/only be connected on the computer/i);
    expect(actions(h)).toContain("Connect Grok Build");
  });

  it("offers every agent when none is connected, rather than guessing", () => {
    const h = boot({ remote: true });
    dispatch(h.window, { type: "onboarding", state: "connect-agent", platform: "linux" });
    expect(actions(h)).toEqual(["Connect Grok Build", "Connect Codex", "Connect Claude Code"]);
  });

  it("offers Claude on a cloud machine instead of a dead-end note", () => {
    const h = boot({ remote: true, caps: { remoteAgentSignIn: true, remoteAgentSignOut: true } });
    dispatch(h.window, { type: "onboarding", state: "connect-agent", platform: "linux" });
    expect(text(h)).not.toMatch(/not available yet/i);
    expect(actions(h)).toEqual([
      "Connect Grok Build (Recommended)",
      "Connect Codex",
      "Connect Claude Code",
    ]);
  });

  it("posts the same message the desk posts — one capability, not two", () => {
    const h = boot({ remote: true });
    onboarding(h, {});
    click(h.window, byAct(h, "connectRemote")!);
    expect(h.posted).toEqual([{ type: "runGrokLogin", provider: "grok" }]);
  });

  it("explains how each provider signs in beside its action", () => {
    const h = boot({ remote: true });
    const deepseek = { id: "deepseek", connected: false, remoteSetup: true };
    const antigravity = { id: "agy", connected: false, remoteSetup: true };
    dispatch(h.window, { type: "providerState", providers: [deepseek, antigravity] });
    onboarding(h, { state: "connect-agent", provider: undefined });
    expect(onb(h).querySelector(".onb-heading")?.textContent).toBe("Connect an agent");
    expect(h.doc.getElementById("welcome-version")?.textContent).toBe("");
    expect(onb(h).querySelector('[data-provider="grok"] small')?.textContent).toBe("Open a link and confirm a short code.");
    expect(onb(h).querySelector('[data-provider="claude"] small')?.textContent).toBe("Open a link and paste the code it gives you.");
    expect(onb(h).querySelector('[data-provider="deepseek"] small')?.textContent).toBe("Requires a DeepSeek API key.");
    expect(onb(h).querySelector('[data-provider="agy"] small')?.textContent).toBe("Requires a Gemini API key.");
    dispatch(h.window, { type: "providerState", providers: [deepseek, { ...antigravity, googleSignInPaste: true }] });
    onboarding(h, { state: "connect-agent", provider: undefined });
    expect(onb(h).querySelector('[data-provider="agy"] small')?.textContent).toBe("Use your Google account or a Gemini API key.");
  });
});

describe("while the flow runs", () => {
  it("says something between the tap and the code", () => {
    const h = boot({ remote: true });
    onboarding(h, { device: { status: "starting" } });
    expect(text(h)).toMatch(/Connecting Grok Build/);
    expect(byAct(h, "cancelDeviceLogin")).toBeTruthy();
  });

  it("shows the URL as a real link and the code as copyable text", () => {
    const h = boot({ remote: true });
    onboarding(h, {
      device: { status: "waiting", url: "https://accounts.x.ai/oauth2/device?user_code=SDCN-9XZS", code: "SDCN-9XZS" },
    });
    const link = onb(h).querySelector("a.onb-action") as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("https://accounts.x.ai/oauth2/device?user_code=SDCN-9XZS");
    // A phone has to leave this page to authorise, and come back to it.
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    const copy = onb(h).querySelector(".onb-copy") as HTMLElement;
    expect(copy.dataset.cmd).toBe("SDCN-9XZS");
    expect(onb(h).querySelector(".onb-cmd code")?.textContent).toBe("SDCN-9XZS");
  });

  it("explains that closing the dialog keeps sign-in running", () => {
    const h = boot({ remote: true });
    onboarding(h, { device: { status: "waiting", url: "https://x.test/d", code: "AAAA-BBBB" } });
    expect(text(h)).toContain("Sign-in can finish after you close this dialog.");
  });

  it("still shows the link when the CLI printed no code", () => {
    const h = boot({ remote: true });
    onboarding(h, { device: { status: "waiting", url: "https://x.test/d" } });
    expect(onb(h).querySelector("a.onb-action")).toBeTruthy();
    expect(onb(h).querySelector(".onb-cmd")).toBeNull();
  });

  it("shows a paste field when the host says the flow needs a code, not a read-only chip", () => {
    const h = boot({ remote: true });
    dispatch(h.window, {
      type: "onboarding",
      state: "claude-login",
      provider: "claude",
      device: {
        status: "waiting",
        url: "https://claude.com/cai/oauth/authorize?code=true&client_id=x",
        needsCode: true,
      },
    });
    expect(onb(h).querySelector(".onb-code-input")).toBeTruthy();
    expect(onb(h).querySelector(".onb-cmd code")).toBeNull();
    expect(text(h)).not.toContain("Sign-in can finish after you close this dialog.");
    const input = onb(h).querySelector(".onb-code-input") as HTMLInputElement;
    input.value = "paste-me-now";
    h.posted.length = 0;
    click(h.window, byAct(h, "submitDeviceLoginCode")!);
    expect(h.posted).toEqual([{ type: "submitDeviceLoginCode", provider: "claude", code: "paste-me-now" }]);
  });

  it("hides the paste field after the code is sent", () => {
    const h = boot({ remote: true });
    dispatch(h.window, {
      type: "onboarding",
      state: "claude-login",
      provider: "claude",
      device: {
        status: "waiting",
        url: "https://claude.com/cai/oauth/authorize",
        needsCode: true,
        submitted: true,
      },
    });
    expect(onb(h).querySelector(".onb-code-input")).toBeNull();
    expect(byAct(h, "submitDeviceLoginCode")).toBeNull();
    expect(text(h)).toContain("Sign-in can finish after you close this dialog.");
  });

  it("does not submit a blank paste", () => {
    const h = boot({ remote: true });
    dispatch(h.window, {
      type: "onboarding",
      state: "claude-login",
      provider: "claude",
      device: { status: "waiting", url: "https://claude.com/cai/oauth/authorize", needsCode: true },
    });
    h.posted.length = 0;
    click(h.window, byAct(h, "submitDeviceLoginCode")!);
    expect(h.posted).toEqual([]);
  });

  it("cancels the flow rather than the whole panel", () => {
    const h = boot({ remote: true });
    onboarding(h, { device: { status: "waiting", url: "https://x.test/d", code: "AAAA-BBBB" } });
    h.posted.length = 0;
    click(h.window, byAct(h, "cancelDeviceLogin")!);
    expect(h.posted).toEqual([{ type: "cancelDeviceLogin", provider: "grok" }]);
  });
});

describe("when it ends", () => {
  it("confirms success", () => {
    const h = boot({ remote: true });
    onboarding(h, { device: { status: "done" } });
    expect(text(h)).toMatch(/Grok Build connected/);
  });

  it("offers a retry on a failure that retrying could fix", () => {
    const h = boot({ remote: true });
    onboarding(h, { device: { status: "failed", message: "The code may have expired — try again." } });
    expect(text(h)).toMatch(/code may have expired/);
    click(h.window, byAct(h, "connectRemote")!);
    expect(h.posted).toEqual([{ type: "runGrokLogin", provider: "grok" }]);
  });

  it("offers NO retry for a provider that cannot work here — a dead end must not look like a loop", () => {
    const h = boot({ remote: true });
    dispatch(h.window, {
      type: "onboarding",
      state: "claude-login",
      provider: "claude",
      device: { status: "unavailable", message: "Claude's sign-in needs a real terminal, so it has to be done at your computer." },
    });
    expect(text(h)).toMatch(/needs a real terminal/);
    expect(byAct(h, "connectRemote")).toBeNull();
    expect(byAct(h, "cancelDeviceLogin")).toBeNull();
  });

  it("bolds the part of a preflight step people could not find, and still escapes", () => {
    const h = boot({ remote: true });
    dispatch(h.window, {
      type: "onboarding",
      state: "codex-login",
      provider: "codex",
      device: {
        status: "unavailable",
        message: "Codex needs one setting turned on.",
        preflight: {
          reason: "Codex needs one setting turned on.",
          steps: [
            "Turn on \"Device code authorization for Codex\" **at the very bottom**",
            "<img src=x onerror=alert(1)> **and this**",
          ],
          url: "https://chatgpt.com/#settings/Security",
        },
      },
    });
    const strong = [...onb(h).querySelectorAll("strong")].map((n) => n.textContent);
    expect(strong).toContain("at the very bottom");
    // Escape FIRST, then bold: the emphasis is re-admitted onto text that is
    // already inert, so a step string still cannot become markup.
    expect(onb(h).querySelector("img")).toBeNull();
    expect(text(h)).toContain("<img src=x onerror=alert(1)>");
    expect(strong).toContain("and this");
  });

  it("makes step one a link, and refuses a link that is not https", () => {
    // The step is a PLACE to go: ChatGPT's own security page. It arrives as
    // `[label](url)` in host text and comes out as a new-tab link, on the same
    // escape-first pass as the bold — so a javascript: or data: URL, or a
    // quote-bearing one, stays inert text (owner asked for the link back,
    // 2026-08-31).
    const h = boot({ remote: true });
    dispatch(h.window, {
      type: "onboarding",
      state: "codex-login",
      provider: "codex",
      device: {
        status: "unavailable",
        message: "Codex needs one setting turned on.",
        preflight: {
          reason: "Codex needs one setting turned on.",
          steps: [
            "[Open ChatGPT](https://chatgpt.com/#settings/Security) and go to Settings → Security",
            "[Nope](javascript:alert(1)) stays text",
          ],
          url: "https://chatgpt.com/#settings/Security",
        },
      },
    });
    const links = [...onb(h).querySelectorAll(".onb-steps a")] as HTMLAnchorElement[];
    expect(links.map((a) => a.textContent)).toEqual(["Open ChatGPT"]);
    expect(links[0].getAttribute("href")).toBe("https://chatgpt.com/#settings/Security");
    expect(links[0].getAttribute("target")).toBe("_blank");
    expect(links[0].getAttribute("rel")).toContain("noopener");
    expect(text(h)).toContain("[Nope](javascript:alert(1)) stays text");
  });

  it("bolds the warning the vendor is about to show, in the note beside the code", () => {
    const h = boot({ remote: true });
    dispatch(h.window, {
      type: "onboarding",
      state: "codex-login",
      provider: "codex",
      device: {
        status: "waiting",
        url: "https://auth.openai.com/codex/device",
        code: "ABCD-1234",
        note: "OpenAI will show a **security warning** about device codes.",
      },
    });
    const strong = [...onb(h).querySelectorAll(".onb-note strong")].map((n) => n.textContent);
    expect(strong).toEqual(["security warning"]);
  });

  it("offers the connect button again on a preflight card, because the advice is not a gate", () => {
    // The host shows this card once and then attempts for real. If the panel
    // stopped offering the button, the person who fixed the setting would have
    // no way to say so.
    const h = boot({ remote: true });
    dispatch(h.window, {
      type: "onboarding",
      state: "codex-login",
      provider: "codex",
      device: {
        status: "unavailable",
        message: "Codex needs one setting turned on.",
        preflight: { reason: "Codex needs one setting turned on.", steps: ["Do the thing"] },
      },
    });
    expect(byAct(h, "connectRemote")).not.toBeNull();
  });

  it("escapes whatever the host put in the message", () => {
    const h = boot({ remote: true });
    onboarding(h, { device: { status: "failed", message: "<img src=x onerror=alert(1)>" } });
    expect(onb(h).querySelector("img")).toBeNull();
    expect(text(h)).toContain("<img src=x onerror=alert(1)>");
  });
});

describe("after the sign-in succeeds", () => {
  it.each([true, false])("confirms only the account and retires the offer (account first: %s)", accountFirst => {
    const h = boot({ remote: true });
    const connected = () => dispatch(h.window, { type: "providerState", providers: [{ id: "grok", connected: true }] });
    onboarding(h, { device: { status: "starting" } });
    if (accountFirst) connected();
    onboarding(h, { device: { status: "done" } });
    if (!accountFirst) connected();
    expect(h.doc.querySelector("#welcome [data-act=connectRemote]")).toBeNull();
    expect(text(h)).toBe("Grok Build connected");
  });

  it("stops offering to connect an agent that is now connected", () => {
    // The dismissal was keyed on the OLD recovery button, which a device-code
    // card never draws — so the owner finished connecting Grok and the card
    // underneath still said "Connect Grok Build" (2026-08-31).
    const h = boot({ remote: true });
    dispatch(h.window, { type: "onboarding", state: "connect-agent", platform: "linux" });
    expect(actions(h).length).toBeGreaterThan(0);
    dispatch(h.window, {
      type: "providerState",
      providers: [
        { id: "grok", connected: true },
        { id: "codex", connected: false },
        { id: "claude", connected: false },
      ],
    });
    expect((h.doc.getElementById("welcome") as HTMLElement).hidden).toBe(true);
  });

  it("keeps offering while the connected account still needs a sign-in", () => {
    // The frame order a fresh cloud machine sends on its first attach: the
    // credential probe fails, the host posts connect-agent, then a broadcast
    // providerState lands BEHIND it with grok configured (connected) but
    // needsLogin. Dismissing on "connected" alone hid the card, and the owner
    // saw an empty page until a reload (2026-09-05).
    const h = boot({ remote: true });
    dispatch(h.window, { type: "onboarding", state: "connect-agent", platform: "linux" });
    dispatch(h.window, {
      type: "providerState",
      providers: [
        { id: "grok", connected: true, cliVersion: "1.0.13", needsLogin: true },
        { id: "codex", connected: false },
        { id: "claude", connected: false },
      ],
    });
    expect((h.doc.getElementById("welcome") as HTMLElement).hidden).toBe(false);
    expect(actions(h)).toContain("Connect Grok Build");

    // The sign-in lands: the same frame without needsLogin answers the card.
    dispatch(h.window, {
      type: "providerState",
      providers: [
        { id: "grok", connected: true, cliVersion: "1.0.13" },
        { id: "codex", connected: false },
        { id: "claude", connected: false },
      ],
    });
    expect((h.doc.getElementById("welcome") as HTMLElement).hidden).toBe(true);
  });

  it("keeps offering while the account it asked about is still not connected", () => {
    const h = boot({ remote: true });
    onboarding(h, { provider: "codex" });
    dispatch(h.window, {
      type: "providerState",
      providers: [
        { id: "grok", connected: false },
        { id: "codex", connected: false },
        { id: "claude", connected: false },
      ],
    });
    expect(actions(h).length).toBeGreaterThan(0);
    expect((h.doc.getElementById("welcome") as HTMLElement).hidden).toBe(false);
  });

  it("dismisses a provider-scoped card when THAT provider connects", () => {
    const h = boot({ remote: true });
    onboarding(h, { provider: "codex" });
    dispatch(h.window, {
      type: "providerState",
      providers: [
        { id: "grok", connected: false },
        { id: "codex", connected: true },
        { id: "claude", connected: false },
      ],
    });
    expect((h.doc.getElementById("welcome") as HTMLElement).hidden).toBe(true);
  });
});

describe("a host that predates this feature", () => {
  // The relay serves this page, so after a deploy every 3.18.0 user's phone is
  // running THIS client against a host that classifies runGrokLogin as
  // host-local and drops it without a word. Offering Connect there is a button
  // that does nothing — strictly worse than the dead end it replaced, because a
  // dead end tells you where to go.
  it("falls back to the old guidance instead of offering a button that does nothing", () => {
    const h = boot({ remote: true, caps: {} });
    onboarding(h, {});
    expect(byAct(h, "connectRemote")).toBeNull();
    expect(text(h)).toContain("only be connected on the computer");
  });

  it("offers nothing on the connect-agent panel either", () => {
    const h = boot({ remote: true, caps: {} });
    dispatch(h.window, { type: "onboarding", state: "connect-agent", platform: "linux" });
    expect(onb(h).querySelectorAll("button")).toHaveLength(0);
  });

  it("an explicit false is treated the same as absent", () => {
    const h = boot({ remote: true, caps: { remoteAgentSignIn: false } });
    onboarding(h, {});
    expect(byAct(h, "connectRemote")).toBeNull();
  });
});

describe("the desk is untouched", () => {
  it("still offers the terminal, not a device code", () => {
    const h = boot();
    dispatch(h.window, { type: "onboarding", state: "auth-required", platform: "linux", provider: "grok" });
    expect(text(h)).toMatch(/Open terminal/);
    expect(byAct(h, "connectRemote")).toBeNull();
    expect(byAct(h, "runLogin")).toBeTruthy();
  });

  it("ignores a device payload if one ever reached it", () => {
    const h = boot();
    dispatch(h.window, {
      type: "onboarding", state: "auth-required", platform: "linux", provider: "grok",
      device: { status: "waiting", url: "https://x.test/d", code: "AAAA-BBBB" },
    });
    expect(text(h)).toMatch(/Open terminal/);
    expect(text(h)).not.toContain("AAAA-BBBB");
  });
});


describe("Antigravity Google sign-in on a cloud host", () => {
  function cloud(h = boot({ remote: true })) {
    dispatch(h.window, { type: "providerState", providers: [{ id: "agy", connected: false, remoteSetup: true, googleSignIn: false, googleSignInPaste: true }] });
    onboarding(h, { state: "agy-login", provider: "agy", agyChoice: true });
    return h;
  }
  // Hosts before 4.17.23 printed a link that redirects to the machine's own
  // loopback port; `agy acp --login` lands on Google's page, which shows a code.
  const LOOPBACK = "https://accounts.google.com/auth?" + new URLSearchParams({ redirect_uri: "http://127.0.0.1:43210/", state: "this-run" });
  const GOOGLE_PAGE = "https://accounts.google.com/o/oauth2/auth?" + new URLSearchParams({ redirect_uri: "https://antigravity.google/oauth-callback", state: "this-run" });
  const waiting = (h: Harness, extra: Record<string, unknown> = {}) => onboarding(h, {
    state: "agy-login", provider: "agy",
    device: { status: "waiting", url: LOOPBACK, needsCode: true, ...extra },
  });

  it("shows Google only when the cloud host advertises the paste route", () => {
    const h = cloud();
    click(h.window, byAct(h, "agySignInGoogle")!);
    expect(h.posted).toContainEqual({ type: "agySignIn", method: "google" });
    onboarding(h, { state: "agy-login", provider: "agy", device: { status: "starting" } });
    expect(text(h)).toContain("Google sign-in link will appear here");
    expect(text(h)).not.toContain("opens in your browser");
  });

  it("asks a current host's sign-in for the code Google's page shows", () => {
    const h = cloud();
    waiting(h, { url: GOOGLE_PAGE });
    const description = text(h);
    expect(description).toContain("Open the sign-in page, sign in, then paste the code it shows you");
    expect(description).not.toContain("will not load");
    expect(onb(h).querySelector("input")!.getAttribute("placeholder")).toBe("Paste code");
    waiting(h, { url: GOOGLE_PAGE, submitted: true });
    expect(text(h)).toContain("Code sent");
  });

  it("an older host's loopback link: puts the link before the failed-page instructions and field, and shows a rejected paste inline", () => {
    const h = cloud();
    waiting(h);
    const panel = onb(h);
    const description = text(h);
    expect(description).toContain("sign in with Google");
    expect(description).toContain("The page you land on will not load; this is expected");
    expect(description).toContain("Copy the whole address from the address bar and paste it here");
    const link = panel.querySelector("a.onb-action")!;
    const field = panel.querySelector("input")!;
    expect(link.compareDocumentPosition(field) & h.window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(field.getAttribute("placeholder")).toBe("Paste full address");
    waiting(h, { message: "That is not the address from this sign-in. Copy the full address from the page that did not load.", submitted: false });
    expect(onb(h).querySelector('[role="alert"]')?.textContent).toContain("That is not the address from this sign-in.");
    expect(byAct(h, "submitDeviceLoginCode")).not.toBeNull();
  });

  it("sends once, clears the address, and excludes the input from authored-text capture and persistence", () => {
    const saved: unknown[] = [];
    const h = bootWebview({ remote: true, beforeScripts: window => {
      const acquire = (window as any).acquireVsCodeApi;
      (window as any).acquireVsCodeApi = () => ({ ...acquire(), setState: (state: unknown) => saved.push(state) });
    } });
    dispatch(h.window, { type: "initialState", capabilities: { remoteAgentSignIn: true } });
    cloud(h); waiting(h);
    const address = "http://127.0.0.1:43210/?state=this-run&code=sentinel-phone-callback";
    const input = onb(h).querySelector("input") as HTMLInputElement;
    input.value = address;
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    // These are the relay web client's authored-text capture selectors.
    expect(input.matches(".confirm-overlay .confirm-input, .settings-text")).toBe(false);
    click(h.window, byAct(h, "submitDeviceLoginCode")!);
    expect(h.posted.filter(m => m.type === "submitDeviceLoginCode")).toEqual([{ type: "submitDeviceLoginCode", provider: "agy", code: address }]);
    expect(input.value).toBe("");
    expect(JSON.stringify(saved)).not.toContain("sentinel-phone-callback");
    for (const storage of [h.window.localStorage, h.window.sessionStorage]) {
      expect(Array.from({ length: storage.length }, (_, i) => storage.getItem(storage.key(i)!)).join("")).not.toContain("sentinel-phone-callback");
    }
    for (const connected of [false, true]) {
      (h.window as any).afkpilotHostLink = { reachable: connected, restored: connected };
      dispatch(h.window, { type: "hostLink", link: { reachable: connected, restored: connected } });
    }
    expect(h.posted.filter(m => m.type === "submitDeviceLoginCode")).toHaveLength(1);
  });

  it("does not send an offline paste into the outbox or replay it on reconnect", () => {
    const h = cloud(); waiting(h);
    (h.window as any).afkpilotHostLink = { reachable: false, restored: false };
    dispatch(h.window, { type: "hostLink", link: { reachable: false, restored: false } });
    const input = onb(h).querySelector("input") as HTMLInputElement;
    input.value = "http://127.0.0.1:43210/?state=this-run&code=sentinel-offline-callback";
    click(h.window, byAct(h, "submitDeviceLoginCode")!);
    expect(input.value).toBe("");
    expect(h.posted.some(m => m.type === "submitDeviceLoginCode")).toBe(false);
    (h.window as any).afkpilotHostLink = { reachable: true, restored: true };
    dispatch(h.window, { type: "hostLink", link: { reachable: true, restored: true } });
    expect(h.posted.some(m => m.type === "submitDeviceLoginCode")).toBe(false);
  });

  it("shows expiry and can start a fresh Google sign-in", () => {
    const h = cloud();
    waiting(h);
    onboarding(h, { state: "agy-login", provider: "agy", device: { status: "failed", message: "This sign-in expired after five minutes. Start again." } });
    expect(text(h)).toContain("expired after five minutes");
    expect(byAct(h, "agySignInGoogle")?.textContent).toBe("Start again");
    h.posted.length = 0;
    click(h.window, byAct(h, "agySignInGoogle")!);
    expect(h.posted).toEqual([{ type: "agySignIn", method: "google" }]);
  });
});
