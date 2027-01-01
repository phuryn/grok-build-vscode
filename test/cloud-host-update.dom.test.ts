import { afterEach, describe, expect, it, vi } from "vitest";
import { CloudHostUpdate, cloudHostBusyReason } from "../src/cloud-host-update";
import { bootWebview, click, dispatch, openAppSettings, type Harness } from "./webview-harness";

const opened: Harness[] = [];
function boot(remote = true, beforeScripts?: NonNullable<Parameters<typeof bootWebview>[0]>["beforeScripts"]) {
  const h = bootWebview({ remote, beforeScripts }); opened.push(h); return h;
}
afterEach(async () => { for (const h of opened.splice(0)) await h.window.happyDOM.abort(); });
const available = { type: "cloudHostUpdateState", installed: "4.13.0", latest: "4.13.1", state: "available" };
function banner(h: Harness) { return h.doc.getElementById("cloud-host-update-banner"); }
function link(h: Harness, reachable: boolean, connection = 1) {
  dispatch(h.window, { type: "hostLink", link: { reachable, connection, phase: reachable ? "up" : "offline", restored: reachable, since: Date.now() } });
}
function request(h: Harness) {
  dispatch(h.window, available);
  click(h.window, banner(h)!.querySelector("button")!);
}

describe("cloud update capability and outcome", () => {
  it("keeps background refusals out of the transcript while the server restart banner explains them", () => {
    const h = boot(); link(h, true);
    const refusal = "AFK Pilot is updating on your server. Please wait for it to reconnect.";
    dispatch(h.window, { ...available, server: true, state: "updating" });
    for (let n = 0; n < 5; n++) dispatch(h.window, { type: "error", text: refusal });
    expect(banner(h)?.textContent).toContain("Updating AFK Pilot on your server");
    expect(h.doc.body.textContent).not.toContain(refusal);
    dispatch(h.window, { type: "error", text: "A different error" });
    expect(h.doc.body.textContent).toContain("A different error");
    dispatch(h.window, { ...available, server: true });
    dispatch(h.window, { type: "error", text: refusal });
    expect(h.doc.body.textContent).toContain(refusal);
  });

  it("explains the server quiet period once when the last command finishes", () => {
    const h = boot();
    const busyReason = cloudHostBusyReason([], { server: true, lastAgentActivity: 0, now: 1 });
    dispatch(h.window, { ...available, server: true, state: "queued", busyReason });
    expect(banner(h)?.textContent).toBe("Update to 4.13.1 requested. Waiting for 90 seconds of quiet after the last agent activity.");
  });

  it("clears the restart deadline if a server could not hand off to its launcher", () => {
    const h = boot(); link(h, true);
    const server = { ...available, server: true, busyReason: null };
    dispatch(h.window, server);
    click(h.window, banner(h)!.querySelector("button")!);
    dispatch(h.window, { ...server, state: "updating" });
    dispatch(h.window, { ...server, state: "failed", error: "Could not restart AFK Pilot on your server." });
    link(h, false);
    expect(banner(h)?.textContent).toBeUndefined();
  });

  it("shows a server update in both places, waits while queued and explains the restart offline", () => {
    const h = boot(); link(h, true);
    const server = { ...available, server: true, busyReason: "An agent is working." };
    openAppSettings(h.window, h.doc);
    click(h.window, h.doc.querySelector('[data-category="about"]')!);
    dispatch(h.window, server);
    const row = h.doc.querySelector('[data-id="aboutCloudHostUpdate"]')!;
    expect(row.textContent).toContain("Server update");
    expect(row.textContent).toContain("An agent is working.");
    expect(row.textContent).not.toMatch(/cloud|interrupt/i);
    expect(banner(h)?.querySelector("button")?.textContent).toBe("Update now");
    click(h.window, banner(h)!.querySelector("button")!);
    expect(h.posted).toContainEqual({ type: "cloudHostUpdate" });
    dispatch(h.window, { ...server, state: "queued" });
    expect(banner(h)?.textContent).toContain("90 seconds");
    expect(banner(h)?.querySelector("button")).toBeNull();
    link(h, false);
    expect(banner(h)).toBeNull();
    link(h, true, 2);
    dispatch(h.window, { ...server, state: "updating", busyReason: null });
    link(h, false, 2);
    expect(banner(h)?.textContent).toContain("Updating AFK Pilot on your server");
    link(h, true, 3);
    dispatch(h.window, { ...server, state: "failed", error: "4.13.0 is still running.", busyReason: null });
    expect(banner(h)?.textContent).toContain("4.13.0 is still running.");
    expect(banner(h)?.textContent).not.toMatch(/cloud/i);
    expect(banner(h)?.querySelector("button")?.textContent).toBe("Update now");
  });

  it("uses frame arrival, never the host version or cloud hint", () => {
    const h = boot(true, (win) => { (win as any).grokCloudHost = true; });
    dispatch(h.window, { type: "initialState", extVersion: "99.0.0", hostKind: "desktop" });
    expect(banner(h)).toBeNull();
    dispatch(h.window, available);
    expect(banner(h)?.textContent).toContain("Update available — 4.13.1");
    h.posted.length = 0;
    click(h.window, banner(h)!.querySelector("button")!);
    expect(h.posted).toEqual([{ type: "cloudHostUpdate" }]);
  });

  it("forgets both banner and About row across a host reconnect until a new frame", () => {
    const h = boot(); link(h, true);
    dispatch(h.window, available);
    openAppSettings(h.window, h.doc);
    click(h.window, h.doc.querySelector('[data-category="about"]')!);
    const row = () => h.doc.querySelector('[data-id="aboutCloudHostUpdate"]');
    expect(row()?.textContent).toContain("Request update");
    h.posted.length = 0;
    click(h.window, row()!.querySelector("button")!);
    expect(h.posted).toContainEqual({ type: "cloudHostUpdate" });
    link(h, false); link(h, true, 2);
    expect(banner(h)).toBeNull(); expect(row()).toBeNull();
    dispatch(h.window, { type: "initialState", extVersion: "4.13.1" });
    expect(banner(h)).toBeNull();
    dispatch(h.window, available);
    expect(banner(h)?.textContent).toContain("came back on 4.13.0");
  });

  it("also forgets capability on the legacy hostReachable signal", () => {
    const h = boot(); dispatch(h.window, available);
    dispatch(h.window, { type: "hostReachable" });
    expect(banner(h)).toBeNull();
  });

  it.each([
    ["available and idle", { busyReason: null },
      "Update available — 4.13.1. Update now restarts the cloud host.", "Update now"],
    ["available and busy", { busyReason: "Claude is working in “Solution analysis”." },
      "Update available — 4.13.1. Claude is working in “Solution analysis”. Updating now will restart the host and interrupt any ongoing work.", "Update now"],
    ["required and waiting", { state: "queued", mandatory: true, busyReason: "A command an agent started is still running in “Solution analysis”." },
      "Required update to 4.13.1. A command an agent started is still running in “Solution analysis”. Updating now will restart the host and interrupt any ongoing work.", "Update now"],
    ["required and waiting on an older host", { state: "queued", mandatory: true },
      "Required update to 4.13.1. Installs after about 90 seconds without agent activity, once all work is finished and nothing is waiting for your input.", null],
    ["available on an older host", {},
      "Update available — 4.13.1. Installs after about 90 seconds without agent activity, once all work is finished and nothing is waiting for your input.", "Request update"],
  ] as const)("shows matching banner and About copy when %s", (_name, update, description, label) => {
    const h = boot();
    openAppSettings(h.window, h.doc);
    click(h.window, h.doc.querySelector('[data-category="about"]')!);
    dispatch(h.window, { ...available, ...update });

    const surface = banner(h)!;
    const row = h.doc.querySelector(`[data-id="${label ? "aboutCloudHostUpdate" : "aboutCloudHostUpdateStatus"}"]`)!;
    const bannerButton = surface.querySelector("button");
    const aboutButton = row?.querySelector("button");
    expect.soft(surface.firstElementChild?.textContent).toBe(description);
    expect.soft(row?.textContent ?? "").toContain(description);
    expect.soft(bannerButton?.textContent ?? null).toBe(label);
    expect.soft(aboutButton?.textContent ?? null).toBe(label);
    for (const button of [bannerButton, aboutButton]) {
      if (!button) continue;
      h.posted.length = 0;
      click(h.window, button);
      expect(h.posted).toEqual([{ type: "cloudHostUpdate" }]);
    }
    dispatch(h.window, { ...available, state: "updating", busyReason: null });
    expect(surface.textContent).toContain("Updating the cloud host");
    expect(surface.querySelector("button")).toBeNull();
    expect(h.doc.querySelector('[data-id="aboutCloudHostUpdate"]')).toBeNull();
  });

  it("keeps saying it is updating while the host is away, and stops once it is back", () => {
    const h = boot(); link(h, true); request(h);
    dispatch(h.window, { ...available, state: "updating" });
    link(h, false);
    expect(banner(h)?.textContent).toBe("Updating the cloud host… This page reconnects by itself when it is ready.");
    expect(banner(h)?.querySelector("button")).toBeNull();
    dispatch(h.window, { type: "hostLink", link: { reachable: true, restored: false, connection: 2, phase: "up", since: Date.now() } });
    expect(banner(h)?.textContent).toContain("Updating the cloud host");
    link(h, true, 2);
    dispatch(h.window, { ...available, installed: "4.13.1", state: "current" });
    expect(banner(h)?.textContent).toBe("Updated to 4.13.1");
  });

  it("says so when Update now takes the host away before it could answer, and after a reload", () => {
    const h = boot(); link(h, true);
    dispatch(h.window, { ...available, busyReason: null });
    click(h.window, banner(h)!.querySelector("button")!);
    link(h, false);
    expect(banner(h)?.textContent).toContain("Updating the cloud host");
    const storage = h.window.sessionStorage;
    const key = Array.from({ length: storage.length }, (_, i) => storage.key(i)!).find(k => k.startsWith("grok.cloudHostUpdate:"))!;
    const saved = storage.getItem(key)!;
    const reopened = boot(true, win => { win.sessionStorage.setItem(key, saved); });
    link(reopened, false);
    expect(banner(reopened)?.textContent).toContain("Updating the cloud host");
  });

  it("does not claim an update when the connection drops while one is only requested", () => {
    const h = boot(); link(h, true); request(h);
    link(h, false);
    expect(banner(h)).toBeNull();
  });

  it("claims success only from the asset version after reconnect, including a newer BOOT release", () => {
    const h = boot(); request(h);
    dispatch(h.window, { ...available, state: "updating" });
    link(h, false); link(h, true, 2);
    expect(banner(h)).toBeNull();
    dispatch(h.window, { ...available, installed: "4.13.2", latest: "4.13.2", state: "current" });
    expect(banner(h)?.textContent).toBe("Updated to 4.13.2");
    expect(banner(h)?.querySelector("button")).toBeNull();
  });

  it("remembers the request across a page reload but never persists capability", () => {
    const first = boot(); request(first);
    dispatch(first.window, { ...available, state: "updating" });
    const storage = first.window.sessionStorage;
    const key = Array.from({ length: storage.length }, (_, i) => storage.key(i)!)
      .find((k) => k.startsWith("grok.cloudHostUpdate:"))!;
    const saved = storage.getItem(key)!;
    const second = boot(true, (win) => { win.sessionStorage.setItem(key, saved); });
    expect(banner(second)).toBeNull();
    dispatch(second.window, { ...available, installed: "4.13.1", state: "current" });
    expect(banner(second)?.textContent).toBe("Updated to 4.13.1");
  });

  it.each(["network", "latest:null"])("keeps the successful outcome when the new host's first check fails (%s)", async (failure) => {
    const h = boot(); request(h);
    dispatch(h.window, { ...available, state: "updating" });
    link(h, false); link(h, true, 2);
    const publish = vi.fn((frame) => { dispatch(h.window, frame); });
    const update = new CloudHostUpdate({
      installed: "4.13.1", attempt: { target: "4.13.1", at: Date.now() },
      saveAttempt: vi.fn(), random: () => 0.5,
      check: async () => {
        if (failure === "network") throw new Error("network unavailable");
        return { latest: null };
      },
      busyReason: () => null, publish, maintenance: async () => {}, removeStamp: async () => {}, exit: vi.fn(),
    });
    try {
      dispatch(h.window, update.snapshot);
      expect(banner(h)?.textContent).toBe("Updated to 4.13.1");
      await update.check();
      expect(publish).not.toHaveBeenCalled();
      expect(banner(h)?.textContent).toBe("Updated to 4.13.1");
      expect(banner(h)?.querySelector("button")).toBeNull();
    } finally { update.dispose(); }
  });

  it("preserves success across frames and reconnects until a later request fails", () => {
    const h = boot(); request(h);
    dispatch(h.window, { ...available, state: "updating" });
    link(h, false); link(h, true, 2);
    const current = { ...available, installed: "4.13.1", state: "current" };
    dispatch(h.window, current);
    link(h, false, 2); link(h, true, 3);
    expect(banner(h)).toBeNull();
    dispatch(h.window, current);
    expect(banner(h)?.textContent).toBe("Updated to 4.13.1");
    const later = { ...current, latest: "4.13.2", state: "available" };
    dispatch(h.window, later);
    expect(banner(h)?.textContent).toContain("Updated to 4.13.1");
    dispatch(h.window, { ...current, state: "failed", error: "An old failure" });
    expect(banner(h)?.textContent).toContain("Updated to 4.13.1");
    dispatch(h.window, later);
    click(h.window, banner(h)!.querySelector("button")!);
    dispatch(h.window, { ...later, state: "failed", error: "Could not restart the cloud host to update. Please try again." });
    expect(banner(h)?.textContent).toContain("Could not restart the cloud host to update. Please try again.");
    expect(banner(h)?.textContent).not.toContain("Updated to");
  });

  it("clears a confirmed update after about 8 s, while a failed one stays until acted on", () => {
    vi.useFakeTimers();
    try {
      const timed = (win: Harness["window"]) => {
        win.setTimeout = setTimeout as any; win.clearTimeout = clearTimeout as any;
      };
      const ok = boot(true, timed); request(ok);
      dispatch(ok.window, { ...available, state: "updating" });
      link(ok, false); link(ok, true, 2);
      dispatch(ok.window, { ...available, installed: "4.13.1", state: "current" });
      expect(banner(ok)?.textContent).toBe("Updated to 4.13.1");
      vi.advanceTimersByTime(7_999);
      expect(banner(ok)?.textContent).toBe("Updated to 4.13.1");
      vi.advanceTimersByTime(1);
      expect(banner(ok)).toBeNull();

      const stuck = boot(true, timed); request(stuck);
      dispatch(stuck.window, { ...available, state: "updating" });
      link(stuck, false); link(stuck, true, 2);
      dispatch(stuck.window, { ...available, state: "current", latest: "4.13.1" });
      expect(banner(stuck)?.textContent).toContain("The update was not confirmed");
      vi.advanceTimersByTime(60_000);
      expect(banner(stuck)?.textContent).toContain("The update was not confirmed");
    } finally { vi.useRealTimers(); }
  });

  it("shows the host's retry explanation instead of the generic old-version outcome", () => {
    const h = boot(); request(h);
    dispatch(h.window, { ...available, state: "updating" });
    link(h, false); link(h, true, 2);
    dispatch(h.window, { ...available, state: "failed", error: "The update did not finish installing." });
    const error = "The update to 4.13.1 did not finish installing. It will retry automatically in about an hour — or press Update now.";
    dispatch(h.window, { ...available, state: "failed", mandatory: true, error, busyReason: "Sign-in is in progress." });
    expect(banner(h)?.textContent).toContain(error);
    expect(banner(h)?.textContent).toContain("Sign-in is in progress.");
    expect(banner(h)?.querySelector("button")?.textContent).toBe("Update now");
  });

  it("reports the deadline without resurrecting controls on a disconnected host", () => {
    let deadline: (() => void) | undefined;
    const h = boot(true, (win) => {
      const original = win.setTimeout.bind(win);
      win.setTimeout = ((fn: () => void, ms: number) => {
        if (ms > 899_000 && ms <= 900_000) { deadline = fn; return 1; }
        return original(fn, ms);
      }) as typeof win.setTimeout;
    });
    request(h); dispatch(h.window, { ...available, state: "updating" }); link(h, false);
    expect(deadline).toBeTypeOf("function"); deadline!();
    expect(h.doc.body.textContent).toContain("has not confirmed its update after 15 minutes");
    expect(banner(h)).toBeNull();
  });

  it("does not change the desk UI", () => {
    const h = boot(false);
    dispatch(h.window, available);
    expect(banner(h)).toBeNull();
  });
});
