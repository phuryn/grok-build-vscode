import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import manifest from "../package.json";
import { ConfigStore } from "../src/desktop/config-store";
import { HOST_CAPABILITIES, type HostMsg } from "../src/protocol";
import { parseRemoteWebviewMsg } from "../src/remote-frames";
import { Session } from "../src/session";
import { GrokSidebar } from "../src/sidebar";
import { replayHost } from "./sidebar-replay-harness";
import { bootWebview, dispatch, openAppSettings, type Harness } from "./webview-harness";

const KEY = "grok.steerByDefault";
const views: Harness[] = [];
const folders: string[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.window.close();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function openView(remote: boolean) {
  const view = bootWebview({ remote, ready: false });
  views.push(view);
  return view;
}

const setting = (view: Harness) =>
  view.doc.querySelector<HTMLButtonElement>('[data-id="steerByDefault"] [role="switch"]');

function showSettings(view: Harness, initial?: HostMsg) {
  if (initial) dispatch(view.window, initial);
  dispatch(view.window, { type: "initialized", info: { provider: "grok", steeringSupported: true, init: {} } });
  dispatch(view.window, { type: "session", provider: "grok", sessionId: "chat", models: [] });
  openAppSettings(view.window, view.doc);
}

function deskHost() {
  const folder = mkdtempSync(join(tmpdir(), "steer-setting-"));
  folders.push(folder);
  const file = join(folder, "prefs.json");
  const config = new ConfigStore(file);
  const { sidebar, clients, session, tab } = replayHost(new Session());
  sidebar.buildInitialStateMsg = GrokSidebar.prototype["buildInitialStateMsg"];
  Object.assign(sidebar, {
    host: {
      ...sidebar.host,
      getConfiguration: config.getConfiguration.bind(config),
      onDidChangeConfiguration: config.onDidChange.bind(config),
      createFileSystemWatcher: () => ({ onDidCreate() {}, onDidChange() {}, onDidDelete() {}, dispose() {} }),
    },
    context: { extensionVersion: "test" },
    autoCompactSettings: vi.fn(), museSettings: vi.fn(), appPurpose: () => "coding",
    defaultEffortForProvider: () => "", supportsManagedWorktrees: () => false,
    managedWorktreePreferences: () => ({ enabled: false }),
    chatLocalResourceRoots: () => [], getHtml: () => "",
    forgetPostedVoiceConfigured: vi.fn(), watchActiveEditor: vi.fn(), reaper: {},
    applyTerminalShellPref: vi.fn(), maybeStartUplink: vi.fn(),
    settingsEditor: { webview: { postMessage: vi.fn() } },
  });
  return { sidebar, clients, session, tab, config, file };
}

it.each([false, true])("shows the renderer default before receiving a setting (remote=%s)", remote => {
  const view = openView(remote);
  showSettings(view);
  expect(setting(view)?.getAttribute("aria-checked")).toBe("true");
});

it.each([undefined, false])("preserves the host fallback and explicit values (saved=%s)", saved => {
  const { sidebar, config, file } = deskHost();
  expect.soft(manifest.contributes.configuration.properties[KEY].default).toBe(true);
  config.setValue("grok.showThinking", true);
  if (saved !== undefined) config.setValue(KEY, saved);
  const expected = saved ?? true;
  expect.soft(new ConfigStore(file).getValue(KEY)).toBe(expected);
  expect.soft(new ConfigStore(file).getConfiguration("grok").inspect?.("steerByDefault")?.globalValue).toBe(saved);
  // The host fallback also covers configurations without a registered default.
  sidebar.host.getConfiguration = () => ({ get: (_key: string, fallback: unknown) => fallback });
  expect.soft(sidebar.buildInitialStateMsg().steerByDefault).toBe(true);
  sidebar.host.getConfiguration = config.getConfiguration.bind(config);
  for (const remote of [false, true]) {
    const view = openView(remote);
    showSettings(view, sidebar.buildInitialStateMsg());
    expect.soft(setting(view)?.getAttribute("aria-checked")).toBe(String(expected));
  }
});

it.each([false, true])("shows a read-only switch with the older desk's value (%s)", value => {
  const view = openView(true);
  showSettings(view, { type: "initialState", extVersion: "999.0.0",
    capabilities: { remoteSteering: true, queueSubmit: true }, steerByDefault: value } as HostMsg);
  expect(setting(view)?.getAttribute("aria-checked")).toBe(String(value));
  expect(setting(view)?.disabled).toBe(true);
  setting(view)?.click();
  expect(view.posted).not.toContainEqual(expect.objectContaining({ type: "setSteerByDefault" }));
});

it.each([true, false])("shares a phone's changes with the desk, Settings and another phone (sidebar opened=%s)", async opened => {
  const { sidebar, clients, tab, config, file } = deskHost();
  const desk = openView(false);
  const phone = openView(true);
  const other = openView(true);
  const remoteViews = new Map([["viewer", phone], ["other", other]]);
  clients.ready("other");
  sidebar.uplink = {
    queueDeliveryAvailable: true,
    hasQueueSubmit: () => true,
    broadcastTo: (ids: string[], msg: HostMsg) => ids.forEach(id => dispatch(remoteViews.get(id)!.window, msg)),
  };
  sidebar.watchConfiguration();
  const postToDesk = (msg: HostMsg) => dispatch(desk.window, msg);
  if (opened) sidebar.resolveWebviewView({ webview: { postMessage: postToDesk, onDidReceiveMessage: vi.fn() } });
  else {
    sidebar.view = undefined;
    vi.spyOn(tab.panel.webview, "postMessage").mockImplementation(msg => {
      postToDesk(msg);
      return 1;
    });
  }
  config.setValue(KEY, true);
  for (const view of [desk, phone, other]) showSettings(view, {
    ...sidebar.buildInitialStateMsg(), capabilities: { ...HOST_CAPABILITIES, queueSubmit: true, remoteSteerByDefault: true },
  });
  expect(setting(phone)?.disabled).toBe(false);
  for (const value of [false, true]) {
    setting(phone)?.click();
    expect(setting(phone)?.getAttribute("aria-checked")).toBe(String(!value));
    const request = parseRemoteWebviewMsg(phone.posted.filter(msg => msg.type === "setSteerByDefault").at(-1));
    expect(request).toEqual({ type: "setSteerByDefault", value });
    sidebar.handleRemoteMessage("viewer", request);
    await vi.waitFor(() => expect(new ConfigStore(file).getValue(KEY)).toBe(value));
    for (const view of [desk, phone, other]) expect(setting(view)?.getAttribute("aria-checked")).toBe(String(value));
    expect(sidebar.settingsEditor.webview.postMessage).toHaveBeenLastCalledWith({ type: "steerByDefault", value });
    expect(sidebar.buildInitialStateMsg().steerByDefault).toBe(value);
  }
});

it("updates the existing workspace value when it overrides the user setting", async () => {
  const { sidebar } = deskHost();
  const update = vi.fn();
  sidebar.host.getConfiguration = () => ({
    inspect: () => ({ globalValue: true, workspaceValue: false }),
    update,
  });
  sidebar.uplink = { hasQueueSubmit: () => true };
  sidebar.handleRemoteMessage("viewer", { type: "setSteerByDefault", value: true });
  await vi.waitFor(() => expect(update).toHaveBeenCalledWith("steerByDefault", true, "workspace"));
});

it("refuses a stale page's setting change even if it sends the message directly", () => {
  const { sidebar, config } = deskHost();
  config.setValue(KEY, false);
  sidebar.uplink = { queueDeliveryAvailable: true, hasQueueSubmit: () => false };
  const error = vi.fn();
  sidebar.sendRemoteClient = error;
  sidebar.handleRemoteMessage("viewer", { type: "setSteerByDefault", value: true });
  expect(config.getValue(KEY)).toBe(false);
  expect(error).toHaveBeenCalledWith("viewer", {
    type: "error", text: expect.stringMatching(/^AFK Pilot: setSteerByDefault failed — /),
  });
});
