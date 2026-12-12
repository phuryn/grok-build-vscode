import { describe, expect, it } from "vitest";
import { bootWebview, dispatch, type Harness, type Posted } from "./webview-harness";

// happy-dom doesn't set the browser's isTrusted flag on posted messages.
function dispatchPostedMessage(h: Harness, data: Posted, source: Harness["window"] | null) {
  const event = new h.window.MessageEvent("message", { data, source, origin: h.window.location.origin });
  Object.defineProperty(event, "isTrusted", { value: true });
  h.window.dispatchEvent(event);
}

describe("host message delivery", () => {
  it("uses the editor and desktop bridges, and accepts only page-dispatched host messages on remote", async () => {
    const vscode = bootWebview({ vscode: true });
    const desktop = bootWebview({ beforeScripts: (window) => Object.assign(window, { grokDesktopShell: true }) });
    const remote = bootWebview({ remote: true });
    const message = (text: string) => ({ type: "restoreComposer", text, draft: true });
    const composer = (h: Harness) => (h.doc.getElementById("input") as HTMLTextAreaElement).value;
    try {
      dispatchPostedMessage(vscode, message("Editor draft"), vscode.window.parent);
      expect(composer(vscode)).toBe("Editor draft");
      dispatch(desktop.window, message("Desktop draft"));
      expect(composer(desktop)).toBe("Desktop draft");
      dispatch(remote.window, message("Remote draft"));
      expect(composer(remote)).toBe("Remote draft");

      dispatchPostedMessage(remote, message("Other window draft"), vscode.window);
      expect(composer(remote)).toBe("Remote draft");

      const event = new remote.window.MessageEvent("message", {
        data: message("Message with a source"), source: vscode.window,
      });
      remote.window.dispatchEvent(event);
      expect(composer(remote)).toBe("Remote draft");
    } finally {
      for (const h of [vscode, desktop, remote]) await h.window.happyDOM.abort();
    }
  });

  it("refreshes the remote waiting strip only on a page-dispatched host link message", async () => {
    const waking = { reachable: false, phase: "waking", since: Date.now(), restored: false, connection: 1 };
    const online = { ...waking, reachable: true, phase: "up", restored: true };
    const h = bootWebview({
      remote: true,
      beforeScripts: (window) => Object.assign(window, { afkpilotHostLink: waking }),
    });
    try {
      (h.window as any).GrokHostWait.get().begin({ label: "Opening file" });
      const strip = h.doc.getElementById("host-wait-strip")!;
      expect(strip.textContent).toBe("Waking your machine. Opening file");
      Object.assign(h.window, { afkpilotHostLink: online });
      const message = { type: "hostLink", link: online };

      dispatchPostedMessage(h, message, null);
      expect(strip.textContent).toBe("Waking your machine. Opening file");

      dispatch(h.window, message);
      expect(strip.textContent).toBe("Opening file…");
    } finally {
      await h.window.happyDOM.abort();
    }
  });
});
