import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { GrokSidebar } from "../src/sidebar";
import { Session } from "../src/session";

describe("host routing for the environment viewer", () => {
  it("uses the conversation folder for environment links and their changes in a multi-folder window", async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "env-multi-root-"));
    const first = path.join(cwd, "first");
    const second = path.join(cwd, "second");
    const relPath = ".env.local";
    for (const [folder, name] of [[first, "FIRST_KEY"], [second, "SECOND_KEY"]]) {
      fs.mkdirSync(folder);
      fs.writeFileSync(path.join(folder, relPath), name + "=\n");
    }
    const session = new Session();
    session.cwd = second;
    const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
      focused: session, host: { workspaceRoot: () => first, canSwitchWorkspaceFolder: false, appendLine: vi.fn() },
      postLocal: vi.fn(),
    });
    try {
      const read = { type: "readProjectFile", cwd: second, relPath, requestId: "env-link" };
      await sidebar.onMessage(read, "local");
      const result = sidebar.postLocal.mock.lastCall?.[0];
      expect(result?.env?.entries.map((entry: { name: string }) => entry.name)).toEqual(["SECOND_KEY"]);
      await sidebar.onMessage({ ...read, type: "changeEnvEntry", action: "rename", id: 0,
        name: "RENAMED_KEY", revision: result.env.revision }, "local");
      expect(sidebar.postLocal.mock.lastCall?.[0].ok).toBe(true);
      expect(fs.readFileSync(path.join(first, relPath), "utf8") === "FIRST_KEY=\n").toBe(true);
      expect(fs.readFileSync(path.join(second, relPath), "utf8") === "RENAMED_KEY=\n").toBe(true);
    } finally { fs.rmSync(cwd, { force: true, recursive: true }); }
  });
  it("answers a legacy read with names, refuses its whole-file write, and reveals only to the local webview", async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "env-host-test-"));
    const relPath = ".env.test";
    const absPath = path.join(cwd, relPath);
    const value = "synthetic-env-host-value";
    fs.writeFileSync(absPath, `API_KEY=${value}`);
    const sidebar = Object.create(GrokSidebar.prototype);
    sidebar.focused = new Session();
    sidebar.focused.cwd = cwd;
    sidebar.host = { workspaceRoot: () => cwd, appendLine: vi.fn() };
    sidebar.remoteClients = { active: () => undefined, cwd: () => cwd };
    sidebar.remoteTargetableCwd = (selected: string) => selected === cwd;
    sidebar.captureRemoteRequester = () => ({ clientId: "linked" });
    sidebar.sendRemoteRequester = vi.fn();
    sidebar.view = { webview: { postMessage: vi.fn() } };
    const parcel = { cwd, relPath, requestId: "env-fixture" };
    try {
      await sidebar.onMessage({ ...parcel, type: "readProjectFile" }, "remote", "linked");
      const read = sidebar.sendRemoteRequester.mock.lastCall?.[1];
      expect(read?.kind).toBe("env");
      expect(read?.env?.entries.map((entry: { name: string }) => entry.name)).toEqual(["API_KEY"]);
      expect(JSON.stringify(read).includes(value)).toBe(false);
      const stat = fs.statSync(absPath);
      await sidebar.onMessage({ ...parcel, type: "writeProjectFile", text: "", expectedAbsPath: absPath,
        stamp: { mtimeMs: stat.mtimeMs, size: stat.size } }, "remote", "linked");
      expect(sidebar.sendRemoteRequester.mock.lastCall?.[1].ok).toBe(false);
      expect(fs.readFileSync(absPath, "utf8") === `API_KEY=${value}`).toBe(true);
      const reveal = { ...parcel, type: "revealEnvEntry", action: "reveal", id: 0, revision: read.env.revision };
      sidebar.sendRemoteRequester.mockClear();
      await sidebar.onMessage(reveal, "remote", "linked");
      expect(sidebar.sendRemoteRequester.mock.calls.length).toBe(0);
      expect(sidebar.view.webview.postMessage.mock.calls.length).toBe(0);
      await sidebar.onMessage(reveal, "local");
      const response = sidebar.view.webview.postMessage.mock.lastCall?.[0];
      expect(response?.type).toBe("envEntryValue");
      expect(response?.value === value).toBe(true);
      expect(sidebar.sendRemoteRequester.mock.calls.length).toBe(0);
    } finally { fs.rmSync(cwd, { force: true, recursive: true }); }
  });
});
