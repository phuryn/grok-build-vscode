import { expect, it, vi } from "vitest";
import { tmpdir } from "node:os";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { ConfigStore } from '../src/desktop/config-store';
import { GrokSidebar } from '../src/sidebar';
import { APP_PURPOSE_KEY } from '../src/app-purpose';
import { CHAT_SETUP_KEY } from '../src/chat-setup';
import { parseRemoteWebviewMsg } from '../src/remote-frames';
import { parseWebviewMsg } from '../src/desktop/webview-msg-validate';
import { bootWebview, dispatch } from './webview-harness';

// Use a new desktop prefs file even for phone tests. A phone may change
// its own display without changing the paired desktop's display.
function setup() {
  const file = join(mkdtempSync(join(tmpdir(), "chat-setup-prefs-")), "prefs.json");
  const config = new ConfigStore(file);
  const values = new Map<string, unknown>([[APP_PURPOSE_KEY, "coding"]]);
  const requester = { clientId: "phone" };
  const host = Object.assign(Object.create(GrokSidebar.prototype), {
    defaultModeCohort: "existing", context: { extensionVersion: "test" },
    state: {
      get: (key: string, fallback?: unknown) => values.get(key) ?? fallback,
      update: async (key: string, value: unknown) => { values.set(key, value); },
      getOrCreate: (key: string, create: () => string) => {
        if (!values.has(key)) values.set(key, create());
        return values.get(key);
      },
    },
    host: { getConfiguration: config.getConfiguration.bind(config), appendLine: vi.fn(), canSwitchWorkspaceFolder: true },
    focused: { provider: "grok", client: { sessionId: "empty" }, priming: false, hasHistory: false },
    remoteClients: {
      active: () => host.focused, cwd: () => "/project", isCurrent: () => true,
      ready: vi.fn(), metadata: () => ({ usesTouch: true })
    },
    workspaceRoot: () => "/project", sessionCwd: () => "/project", authorizedSessionCwds: () => ["/project"],
    captureRemoteRequester: () => requester, sendRemoteRequester: vi.fn(), post: vi.fn(),
    autoCompactSettings: vi.fn(), museSettings: vi.fn(), defaultEffortForProvider: () => "",
    postDesktopWorktreeOptions: vi.fn(), refreshManagedWorktreeSettings: vi.fn(), reportTelemetry: vi.fn(),
  });
  const persisted = (key: string) => new ConfigStore(file).getConfiguration("grok").inspect?.<boolean>(key)?.globalValue;
  return { host, values, config, persisted };
}

for (const phone of [false, true]) for (const purpose of ["coding", "worktrees"]) for (const expand of [false, true]) {
  const detail = expand ? "everything" : "summary";
  it((phone ? "phone" : "desktop") + " saves preselected " + purpose + " " + detail + " at Done", async () => {
    const { host, values, config, persisted } = setup();
    config.setValue("grok.showThinking", expand);
    config.setValue("grok.expandCommandOutputs", expand);
    if (phone || expand) config.setValue("grok.expandDiffCard", phone ? !expand : true);
    const view = bootWebview({
      remote: phone, ready: false, beforeScripts: w => {
        if (phone && expand) w.localStorage.setItem("grok.remote.expandDiffCard", "true");
      }
    });
    try {
      const initial = host.buildInitialStateMsg();
      expect(initial.capabilities.remoteChatDetailSettings).toBe(true);
      for (const m of [
        initial, { type: "providerState", providers: [{ id: "grok", connected: true }] },
        { type: "initialized", info: { provider: "grok", version: "1.0.5" } },
        { type: "session", sessionId: "empty", provider: "grok", models: [] },
        { type: "setBusy", value: false },
      ]) dispatch(view.window, m);
      const card = view.doc.querySelector("#chat-setup")!;
      card.querySelector<HTMLInputElement>('input[value="' + purpose + '"]')!.click();
      const action = () => card.querySelector<HTMLButtonElement>(".chat-setup-action")!.click();
      action();
      expect(card.querySelector<HTMLInputElement>('input[value="' + detail + '"]')!.checked).toBe(true);
      action();
      const answer = view.posted.find(m => m.type === "completeChatSetup");
      expect(answer).toMatchObject({ purpose, detail, reason: "done", detailChanged: false });
      const parsed = phone ? parseRemoteWebviewMsg(answer) : parseWebviewMsg(answer);
      expect(parsed).toBeTruthy();
      await host.onAdmittedMessage(parsed, phone ? "remote" : "local", phone ? "phone" : undefined);
      expect(values.has(CHAT_SETUP_KEY)).toBe(true);
      expect(host.host.appendLine).not.toHaveBeenCalled();
      if (phone) {
        for (const [, reply] of host.sendRemoteRequester.mock.calls) dispatch(view.window, reply);
        expect(persisted("expandDiffCard")).toBe(!expand);
        expect(persisted("showTurnDiffSummary")).toBeUndefined();
        expect.soft(view.window.localStorage.getItem("grok.remote.expandDiffCard")).toBe(String(expand));
        expect(view.window.localStorage.getItem("grok.remote.showTurnDiffSummary")).toBe("true");
      } else {
        expect.soft(persisted("expandDiffCard")).toBe(expand);
        expect(persisted("showTurnDiffSummary")).toBe(true);
      }
    } finally { view.window.close(); }
  });
}

it.each([false, true])("saves a chosen coding preset on first send (phone=%s)", async phone => {
  const { host, persisted } = setup();
  await host.onAdmittedMessage({
    type: "completeChatSetup", reason: "sent", purpose: "coding", detail: "summary",
    purposeChanged: false, detailChanged: false,
  }, phone ? "remote" : "local", phone ? "phone" : undefined);
  if (phone) {
    expect(host.sendRemoteRequester).toHaveBeenCalledWith(
      { clientId: "phone" }, { type: "chatSetupComplete", expandDiffCard: false });
  }
  expect(persisted("expandDiffCard")).toBe(phone ? undefined : false);
  expect(persisted("showTurnDiffSummary")).toBe(phone ? undefined : true);
});

it("defaults to showing changed files for coding with a collapsed card", () => {
  const { host, config } = setup();
  config.setValue("grok.expandDiffCard", false);
  expect(host.buildInitialStateMsg().showTurnDiffSummary).toBe(true);
});

it.each(["skipped", "knowledge"])("preserves both saved choices for %s", async kind => {
  const { host, config, persisted } = setup();
  config.setValue("grok.expandDiffCard", true);
  config.setValue("grok.showTurnDiffSummary", false);
  const answer = kind === "skipped"
    ? { reason: "sent", skipped: true, purpose: "coding", detail: "summary" }
    : { reason: "done", purpose: "knowledge" };
  await host.onAdmittedMessage({ type: "completeChatSetup", purposeChanged: false, detailChanged: false, ...answer }, "local");
  expect(host.post).toHaveBeenCalledWith({ type: "chatSetupComplete" });
  expect(persisted("expandDiffCard")).toBe(true);
  expect(persisted("showTurnDiffSummary")).toBe(false);
});

it.each([
  { target: "global", values: { defaultValue: false }, expected: true },
  { target: "global", values: { defaultValue: false, globalValue: false }, expected: false },
  { target: "workspace", values: { globalValue: false, workspaceValue: true }, expected: true },
  { target: "workspaceFolder", values: { workspaceValue: true, workspaceFolderValue: false }, expected: false },
])("uses explicit VS Code overrides and writes to $target for $values", async ({ target, values, expected }) => {
  const { host, config } = setup();
  config.setValue("grok.expandDiffCard", true);
  const cfg = config.getConfiguration("grok");
  const inspect = (key: string) => key === "showTurnDiffSummary" ? values : cfg.inspect?.(key);
  const update = vi.fn();
  host.host.getConfiguration = () => ({ ...cfg, inspect, update });
  expect(host.buildInitialStateMsg().showTurnDiffSummary).toBe(expected);
  await host.onAdmittedMessage({ type: "setShowTurnDiffSummary", value: !expected }, "local");
  expect(update.mock.calls).toEqual([["showTurnDiffSummary", !expected, target]]);
});

it("keeps a phone's display setting off the desk even for an otherwise valid message", () => {
  const { host, persisted } = setup();
  const msg = parseRemoteWebviewMsg({ type: "setShowTurnDiffSummary", value: true });
  expect(msg).toBeTruthy();
  host.onAdmittedMessage = vi.fn();
  host.handleRemoteMessage("phone", msg);
  expect(host.onAdmittedMessage).not.toHaveBeenCalled();
  expect(persisted("showTurnDiffSummary")).toBeUndefined();
});
