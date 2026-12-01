import { EventEmitter } from "node:events";
import * as path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  AGY_SIGN_IN_METHOD, AGY_SIGN_IN_TIMEOUT_MS, MAX_AGY_API_KEY_CHARS, agyCredentialEnv,
  agyGoogleSignInPresent, cmdkeyListsAgyEntry, agySignInUrl, isAgySignInMethod, normalizeAgyApiKey, runAgySignIn,
} from "../src/agy-auth";
import { agyAcpCommand } from "../src/agy-backend";

import { deviceLoginFailureText } from "../src/device-login";

const home = "/home/me";
const acp = path.join(home, ".gemini", "antigravity-acp");

function probe(files: Record<string, string>, extra: Record<string, unknown> = {}) {
  return { env: {}, home, platform: "linux" as NodeJS.Platform, exists: (file: string) => file in files, ...extra };
}

describe("Antigravity stored Google sign-in", () => {
  const token = { [path.join(acp, "acp_token.json")]: "{}" };

  // The method in the server's settings.json no longer counts: that file is
  // shared with other ACP clients and a key sign-in rewrites it, so every
  // start authenticates with the way chosen here.
  it("is the token, whatever settings.json says", async () => {
    expect(await agyGoogleSignInPresent("server", probe(token))).toBe(true);
    expect(await agyGoogleSignInPresent("server", probe({ [path.join(acp, "settings.json")]: JSON.stringify({ auth: { type: "oauth-personal" } }) }))).toBe(false);
  });

  // A phone starting a Google chat on a desk host after a restart has only
  // this to go on: the CLI keeps its token in the OS store, or in a file when
  // the store is unavailable (a Mac signed in over SSH).
  it("finds the CLI's token file, else asks the OS store, and never for the key profile", async () => {
    const cli = path.join(home, ".gemini", "antigravity-cli");
    const storeEntry = vi.fn(async () => true);
    expect(await agyGoogleSignInPresent("cli", probe({ [path.join(cli, "antigravity-oauth-token")]: "{}" }, { storeEntry }))).toBe(true);
    expect(storeEntry).not.toHaveBeenCalled();
    expect(await agyGoogleSignInPresent("cli", probe({}, { storeEntry }))).toBe(true);
    expect(storeEntry).toHaveBeenCalledTimes(1);
    expect(await agyGoogleSignInPresent("cli", probe({}, { storeEntry: async () => false }))).toBe(false);
    expect(await agyGoogleSignInPresent("server", probe({}, { storeEntry }))).toBe(false);
    expect(storeEntry).toHaveBeenCalledTimes(1);
  });

  it("reads cmdkey's listing, not its header", () => {
    const header = "\r\nCurrently stored credentials for gemini:antigravity:\r\n\r\n";
    expect(cmdkeyListsAgyEntry(header + "    Target: gemini:antigravity\r\n    Type: Generic \r\n    User: antigravity\r\n")).toBe(true);
    expect(cmdkeyListsAgyEntry(header + "    Ziel: LegacyGeneric:target=gemini:antigravity\r\n")).toBe(true);
    expect(cmdkeyListsAgyEntry(header + "* NONE *\r\n")).toBe(false);
  });

  it("honours GEMINI_HOME", async () => {
    const custom = path.join("/data", "g", "antigravity-acp");
    expect(await agyGoogleSignInPresent("server", probe({ [path.join(custom, "acp_token.json")]: "{}" },
      { env: { GEMINI_HOME: path.join("/data", "g") } }))).toBe(true);
  });
});

describe("Antigravity sign-in methods", () => {
  it("takes a pasted key trimmed, and says plainly why it is not one", () => {
    expect(normalizeAgyApiKey("  AIza-test \n")).toEqual({ key: "AIza-test" });
    expect(normalizeAgyApiKey("   ")).toEqual({ error: "Paste a Gemini API key." });
    expect(normalizeAgyApiKey(undefined)).toEqual({ error: "Paste a Gemini API key." });
    expect(normalizeAgyApiKey("two words")).toEqual({ error: "That does not look like a Gemini API key." });
    expect(normalizeAgyApiKey("k".repeat(MAX_AGY_API_KEY_CHARS + 1))).toEqual({ error: "That does not look like a Gemini API key." });
  });

  it("knows its two methods", () => {
    expect(["google", "api-key", "vertex", undefined].map(isAgySignInMethod)).toEqual([true, true, false, false]);
  });
});

describe("Antigravity sign-in runner", () => {
  it("finds the OAuth link the CLI prints while it waits", () => {
    expect(agySignInUrl("I1014 noise\nOpen the following link to authenticate the ACP server: https://accounts.google.com/o/oauth2/v2/auth?x=1&y=2\n"))
      .toBe("https://accounts.google.com/o/oauth2/v2/auth?x=1&y=2");
    expect(agySignInUrl("Open the following link to authenticate the ACP server: http://evil")).toBeUndefined();
  });

  function fakeClient(authenticate: () => Promise<unknown>) {
    const emitter = new EventEmitter();
    return Object.assign(emitter, {
      start: vi.fn(async () => {}),
      authenticate: vi.fn(authenticate),
      dispose: vi.fn(async () => {}),
    });
  }

  it("reports the link once, then success, and always stops the CLI", async () => {
    let resolve!: () => void;
    const client = fakeClient(() => new Promise<void>((r) => { resolve = r; }));
    const onPrompt = vi.fn();
    const onDone = vi.fn();
    runAgySignIn(client, { onPrompt, onDone });
    await vi.waitFor(() => expect(client.authenticate).toHaveBeenCalledWith(AGY_SIGN_IN_METHOD, AGY_SIGN_IN_TIMEOUT_MS));
    client.emit("stderr", "Open the following link to authenticate the ACP");
    client.emit("stderr", " server: https://accounts.google.com/o/oauth2/auth?a=1\n");
    client.emit("stderr", "Open the following link to authenticate the ACP server: https://accounts.google.com/o/oauth2/auth?a=2\n");
    expect(onPrompt).toHaveBeenCalledTimes(1);
    expect(onPrompt).toHaveBeenCalledWith({ url: "https://accounts.google.com/o/oauth2/auth?a=1" });
    resolve();
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith({ ok: true, output: "" }));
    await vi.waitFor(() => expect(client.dispose).toHaveBeenCalled());
  });

  it("reports a refused or timed-out sign-in as failed with the CLI's reason", async () => {
    const client = fakeClient(async () => { throw { code: -32000, message: "Authentication required", data: { message: "Onboarding failed: x" } }; });
    const onDone = vi.fn();
    runAgySignIn(client, { onPrompt: vi.fn(), onDone });
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith({ ok: false, failure: "failed", output: "Onboarding failed: x" }));
  });

  it("settles a cancel at once and stops the CLI, ignoring what follows", async () => {
    let reject!: (error: Error) => void;
    const client = fakeClient(() => new Promise((_r, j) => { reject = j; }));
    const onDone = vi.fn();
    const handle = runAgySignIn(client, { onPrompt: vi.fn(), onDone });
    await vi.waitFor(() => expect(client.authenticate).toHaveBeenCalled());
    handle.cancel();
    expect(onDone).toHaveBeenCalledWith({ ok: false, cancelled: true, output: "" });
    expect(client.dispose).toHaveBeenCalled();
    reject(new Error("server exited"));
    await new Promise((r) => setTimeout(r, 10));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("has nothing to paste into at the desk", () => {
    const handle = runAgySignIn(fakeClient(() => new Promise(() => {})), { onPrompt: vi.fn(), onDone: vi.fn() });
    expect(handle.submitCode("4/0Acode")).toBe(false);
    handle.cancel();
  });
});

describe("Antigravity headless sign-in command", () => {
  // The token must land in the profile the chat then reads.
  it("is `agy acp --login` with the chat's own profile flags", () => {
    const env = { GEMINI_HOME: path.join("/data", "g") };
    expect(agyAcpCommand("/bin/agy", env, { login: true })).toEqual({ command: "/bin/agy", args: ["acp", "--login"], env });
    expect(agyAcpCommand("/bin/agy", env, { profile: "server", login: true }).args)
      .toEqual(["acp", "--gemini-dir", path.resolve("/data/g"), "--app-data-dir", "antigravity-acp", "--login"]);
    expect(agyAcpCommand("/bin/agy", env, { profile: "server" }).args)
      .toEqual(["acp", "--gemini-dir", path.resolve("/data/g"), "--app-data-dir", "antigravity-acp"]);
  });

  it("says Google refused the code when agy reports a failed token exchange", () => {
    const refused = "\ncouldn't log in: token exchange failed: oauth2: \"invalid_grant\" \"Bad Request\"\n";
    expect(deviceLoginFailureText("agy", "failed", "Antigravity", refused)).toMatch(/^Google did not accept that code\./);
    expect(deviceLoginFailureText("agy", "failed", "Antigravity", "Onboarding failed: x")).toMatch(/^Google sign-in for Antigravity did not finish/);
    const noBrowser = "No browser is available here (no graphical display is available to open a browser). Run `agy acp --login` in a terminal on this machine, then retry; or use a Gemini API key.";
    expect(deviceLoginFailureText("agy", "failed", "Antigravity", noBrowser)).toMatch(/^This computer has no browser for Google's sign-in\. Run `agy acp --login`/);
    expect(deviceLoginFailureText("agy", "expired", "Antigravity", refused)).toBe("This sign-in expired after five minutes. Start again.");
  });
});
