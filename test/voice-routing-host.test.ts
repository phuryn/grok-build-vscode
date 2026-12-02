import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ streams: [] as any[], startGate: undefined as Promise<void> | undefined, stopGate: undefined as Promise<string> | undefined }));
vi.mock("../src/voice-streamer", async () => {
  const { EventEmitter } = await import("node:events");
  class Stream extends EventEmitter {
    transcript = "";
    finalizedTranscript = "";
    active = true;
    constructor(public backend?: string) { super(); mock.streams.push(this); }
    start = vi.fn(async (_opts: any) => { await mock.startGate; });
    writePcm = vi.fn(() => true);
    stop = vi.fn(async () => mock.stopGate ?? this.transcript);
    cancel = vi.fn(() => { this.active = false; });
  }
  return { PcmVoiceStreamer: Stream, VoiceStreamer: Stream, createPcmVoiceStreamer: (backend: string) => new Stream(backend) };
});
vi.mock("../src/voice-recorder", async importOriginal => {
  const original = await importOriginal<typeof import("../src/voice-recorder")>();
  class Recorder {
    active = false;
    outputPath = "";
    async start({ outputPath }: { outputPath: string }) {
      this.active = true;
      this.outputPath = outputPath;
    }
    async stop() {
      this.active = false;
      return this.outputPath;
    }
    cancel() { this.active = false; }
  }
  return { ...original, VoiceRecorder: Recorder, transcribeAudio: vi.fn() };
});
import { GrokSidebar } from "../src/sidebar";
import { Session } from "../src/session";
import { RemoteClientState } from "../src/remote-client-state";
import { DEFAULT_SEND_PHRASE } from "../src/voice";
import { transcribeAudio } from "../src/voice-recorder";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";
import { bootWebview, dispatch, type Posted } from "./webview-harness";

function host(provider: Session["provider"] = "codex") {
  const s = Object.create(GrokSidebar.prototype) as any;
  s.focused = new Session(); s.focused.cwd = "/repo"; s.focused.provider = provider;
  s.sessionCwd = (session: Session) => session.cwd;
  s.workspaceRoot = () => "/repo";
  s.defaultProviderForProject = () => "grok";
  s.remoteClients = new RemoteClientState<Session>("/repo");
  s.remoteClients.ready("phone"); s.remoteClients.setActive("phone", s.focused);
  s.remoteVoice = new Map(); s.lastVoiceConfiguredByCwd = new Map(); s.lastPostedVoiceConfigured = new Map();
  s.postLocal = vi.fn(); s.sendRemoteClient = vi.fn();
  s.voiceSetting = vi.fn((_cwd: string, _key: string, fallback: any) => fallback);
  s.readDotEnv = () => ({});
  s.resolveSttApiKey = vi.fn((_cwd: string, backend: string) => backend + "-key");
  s.host = { appendLine: vi.fn(), showErrorMessage: vi.fn(), showWarningMessage: vi.fn() };
  s.voiceGeneration = 1; s.voiceRecorder = { cancel: vi.fn(), active: false };
  return s;
}

beforeEach(() => {
  mock.streams.length = 0; mock.startGate = mock.stopGate = undefined;
  vi.stubEnv("GEMINI_API_KEY", "");
  vi.stubEnv("GOOGLE_API_KEY", "");
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("backend-aware host readiness", () => {
  it.each(["grok", "codex", "claude"] as const)("OpenAI-only %s is configured, including its remote destination", provider => {
    const s = host(provider); s.resolveSttApiKey = (_cwd: string, backend: string) => backend === "openai" ? "key" : undefined;
    s.postVoiceConfigured();
    const message = s.postLocal.mock.calls[0][0];
    expect(message).toMatchObject({ type: "voiceConfigured", value: true, backendState: { provider, backend: "openai", hasXai: false, hasOpenAi: true } });
    expect(message.backendState.backends).toEqual({ grok: "openai", codex: "openai", claude: "openai", muse: "openai", agy: "openai", deepseek: "openai" });
    expect(s.sendRemoteClient).toHaveBeenCalledWith("phone", message, "/repo");
    expect(JSON.stringify(message)).not.toContain("openai-key");
  });

  it("resolves each destination's provider and project instead of the desk provider", () => {
    const s = host("codex");
    const remote = new Session(); remote.provider = "claude"; remote.cwd = "/other";
    s.remoteClients.setActive("phone", remote);
    s.postVoiceConfigured();
    expect(s.postLocal.mock.calls[0][0].backendState.backend).toBe("openai");
    expect(s.sendRemoteClient.mock.calls[0]).toEqual(["phone", expect.objectContaining({ backendState: expect.objectContaining({ provider: "claude", backend: "xai" }) }), "/other"]);
    expect(s.resolveSttApiKey).toHaveBeenCalledWith("/other", "openai");
  });

  it("refreshes a provider change even when the boolean and project are unchanged", () => {
    const s = host("codex"); s.postVoiceConfigured(); s.focused.provider = "grok"; s.postVoiceConfigured();
    expect(s.postLocal).toHaveBeenCalledTimes(2);
    expect(s.postLocal.mock.calls[1][0].backendState.backend).toBe("xai");
  });

  it("honors a strict explicit selection, including missing-key setup", () => {
    const s = host(); s.voiceSetting = (_cwd: string, key: string, fallback: any) => key === "voiceBackend" ? "xai" : fallback;
    s.resolveSttApiKey = (_cwd: string, backend: string) => backend === "openai" ? "key" : undefined;
    s.postVoiceConfigured(); expect(s.postLocal.mock.calls[0][0].value).toBe(false);
  });

  it("advertises Google to new renderers and preserves a valid legacy picker alongside actual mic readiness", () => {
    const s = host("agy");
    s.resolveSttApiKey = () => undefined;
    s.voiceSetting = (_cwd: string, setting: string, fallback: unknown) => setting === "voiceBackend" ? "google" : fallback;
    s.setStoredGoogleVoiceKeyAvailable(true);
    const frame = s.postLocal.mock.calls[0][0];
    expect(frame).toMatchObject({ type: "voiceConfigured", value: true, backendState: {
      provider: "agy", preference: "auto", googlePreference: "google", hasGoogle: true, backend: "google",
      backends: { grok: "google", codex: "google", claude: "google", muse: "google", agy: "google", deepseek: "google" },
    } });
    expect(s.sendRemoteClient).toHaveBeenCalledWith("phone", frame, "/repo");
    s.setStoredGoogleVoiceKeyAvailable(false);
    expect(s.postLocal.mock.calls[1][0]).toMatchObject({ value: false, backendState: { hasGoogle: false, googlePreference: "google", backends: { agy: null } } });
  });

  it("advertises Muse installation, projects the explicit setting for a legacy picker, and accepts it over IPC", () => {
    const request = { type: "setVoiceBackend", value: "muse" };
    expect(parseWebviewMsg(request)).toEqual(request);
    expect(parseWebviewMsg({ ...request, value: "unknown" })).toBeNull();
    const s = host("codex");
    s.museCliPath = "/bin/muse";
    s.voiceSetting = (_cwd: string, setting: string, fallback: unknown) => setting === "voiceBackend" ? "muse" : fallback;
    s.postVoiceConfigured();
    expect(s.postLocal.mock.calls[0][0]).toMatchObject({ value: true, backendState: {
      preference: "auto", musePreference: "muse", hasMuse: true, backend: "muse",
      backends: { grok: "muse", codex: "muse", claude: "muse", muse: "muse", agy: "muse", deepseek: "muse" },
    } });
    s.museCliPath = undefined;
    s.postVoiceConfigured();
    expect(s.postLocal.mock.calls[1][0]).toMatchObject({ value: false, backendState: {
      preference: "auto", musePreference: "muse", hasMuse: false, backends: { codex: null },
    } });
  });

  it("refreshes the desk and phone when Muse is discovered after opening chat", () => {
    const s = host("muse");
    s.resolveSttApiKey = () => undefined;
    s.postVoiceConfigured();
    s.museCliPath = "/bin/muse";
    s.postMuseVoiceAvailability();
    s.postMuseVoiceAvailability();
    expect(s.postLocal).toHaveBeenCalledTimes(2);
    expect(s.postLocal.mock.calls[1][0]).toMatchObject({ value: true, backendState: { hasMuse: true, backend: "muse" } });
    expect(s.sendRemoteClient).toHaveBeenLastCalledWith("phone", s.postLocal.mock.calls[1][0], "/repo");
  });
});

describe("remote PCM ownership and pinned backend", () => {
  it("runs Muse in a phone chat without API keys and submits the final phrase only once on Stop", async () => {
    const s = host("grok");
    s.museCliPath = "/bin/muse";
    s.resolveSttApiKey = () => undefined;
    await s.handleRemoteVoiceStart("phone", s.focused);
    const stream = mock.streams.at(-1);
    expect(stream.backend).toBe("muse");
    expect(stream.start).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "" }));
    s.handleRemoteVoiceChunk("phone", "AQACAA==");
    expect(stream.writePcm).toHaveBeenCalledWith(Buffer.from([1, 0, 2, 0]));
    stream.transcript = stream.finalizedTranscript = "Fix it. Grok send.";
    expect(s.sendRemoteClient).not.toHaveBeenCalledWith("phone", expect.objectContaining({ type: "voiceSubmit" }), "/repo");
    await s.handleRemoteVoiceStop("phone", false);
    expect(s.sendRemoteClient.mock.calls.slice(-3)).toEqual([
      ["phone", { type: "voiceState", status: "transcribing", backend: "muse" }],
      ["phone", { type: "voiceSubmit", text: "Fix it." }, "/repo"],
      ["phone", { type: "voiceState", status: "idle" }],
    ]);
    expect(mock.streams.at(-1)).toBe(stream);
    expect(s.remoteVoice.size).toBe(0);
  });

  it("surfaces the Muse CLI error on the phone and releases the turn without retrying another backend", async () => {
    const s = host("muse");
    s.museCliPath = "/bin/muse";
    await s.handleRemoteVoiceStart("phone", s.focused);
    const stream = mock.streams.at(-1);
    stream.stop.mockRejectedValueOnce(new Error("error: please sign in"));
    await s.handleRemoteVoiceStop("phone", false);
    expect(s.sendRemoteClient.mock.calls.slice(-2)).toEqual([
      ["phone", { type: "error", text: "Muse could not transcribe the recording: error: please sign in" }],
      ["phone", { type: "voiceError" }],
    ]);
    expect(mock.streams.at(-1)).toBe(stream);
    expect(s.remoteVoice.size).toBe(0);
  });

  it("Auto uses the stored Gemini key for Antigravity PCM, including early chunks and finalized hands-free send", async () => {
    const s = host("agy");
    s.agySavedKey = vi.fn(async () => "stored-gemini-key");
    s.setStoredGoogleVoiceKeyAvailable(true);
    s.sendRemoteClient.mockClear();
    const start = s.handleRemoteVoiceStart("phone", s.focused);
    s.handleRemoteVoiceChunk("phone", "AQACAA==");
    await start;
    const stream = mock.streams.at(-1);
    expect(stream.backend).toBe("google");
    expect(stream.start).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "stored-gemini-key", model: "gemini-3.5-transcribe-live" }));
    expect(stream.writePcm).toHaveBeenCalledWith(Buffer.from([1, 0, 2, 0]));
    stream.emit("partial", { text: "draft grok send", speechFinal: false });
    expect(s.sendRemoteClient.mock.calls.map((call: any[]) => call[1].type)).not.toContain("voiceSubmit");
    stream.emit("partial", { text: "final grok send", speechFinal: true });
    await s.remoteVoice.get("phone").starting;
    expect(s.sendRemoteClient).toHaveBeenCalledWith("phone", { type: "voiceSubmit", text: "final" }, "/repo");
    expect(mock.streams.at(-1).backend).toBe("google");
    expect(JSON.stringify(s.sendRemoteClient.mock.calls)).not.toContain("stored-gemini-key");
    s.dropRemoteVoice("phone");
  });

  it("a missing Google key gives the desk the Gemini setting and tells the phone what the host needs", async () => {
    const s = host("agy");
    s.resolveSttApiKey = () => undefined;
    s.host.showInformationMessage = vi.fn(async () => "Open Settings");
    s.host.openSettings = vi.fn();
    const prompted = vi.spyOn(s, "promptVoiceKeySetup");
    await s.handleVoiceStart();
    expect(s.host.showInformationMessage).toHaveBeenCalledWith(expect.stringContaining("Gemini API key"), "Open Settings", "Get a Key");
    await prompted.mock.results[0].value;
    expect(s.host.openSettings).toHaveBeenCalledWith("grok.voiceGoogleApiKey");
    await s.handleRemoteVoiceStart("phone", s.focused);
    expect(s.sendRemoteClient).toHaveBeenCalledWith("phone", { type: "error", text: expect.stringContaining("Gemini API key") });
  });

  it.each([["codex", "openai"], ["grok", "xai"], ["claude", "xai"]] as const)("selects %s -> %s once and retains it over hands-free restart", async (provider, backend) => {
    const s = host(provider); await s.handleRemoteVoiceStart("phone", s.focused);
    const first = mock.streams.at(-1); expect(first.backend).toBe(backend);
    s.handleRemoteVoiceChunk("other-tab", "AQACAA==");
    expect(first.writePcm).not.toHaveBeenCalled();
    s.handleRemoteVoiceChunk("phone", "AQACAA==");
    expect(first.writePcm).toHaveBeenCalledWith(Buffer.from([1, 0, 2, 0]));
    first.emit("partial", { text: "fix it grok send", speechFinal: false });
    expect(s.sendRemoteClient.mock.calls.some((c: any[]) => c[1].type === "voiceSubmit")).toBe(false);
    s.focused.provider = provider === "codex" ? "grok" : "codex";
    s.resolveSttApiKey = vi.fn(() => undefined);
    await s.commitRemoteVoice("phone", "fix it");
    expect(mock.streams.at(-1).backend).toBe(backend);
    expect(mock.streams.at(-1).start.mock.calls[0][0].apiKey).toBe(backend + "-key");
    expect(s.resolveSttApiKey).toHaveBeenCalledWith("/repo", backend);
    expect(s.resolveSttApiKey.mock.calls.every((c: any[]) => c[1] === backend)).toBe(true);
    s.dropRemoteVoice("phone");
  });

  it("preserves the xAI-only Codex user's existing remote dictation", async () => {
    const s = host(); s.resolveSttApiKey = (_cwd: string, backend: string) => backend === "xai" ? "key" : undefined;
    await s.handleRemoteVoiceStart("phone", s.focused);
    expect(mock.streams.at(-1).backend).toBe("xai"); s.dropRemoteVoice("phone");
  });

  it("flushes buffered 16 kHz PCM when Stop arrives during connection setup", async () => {
    let ready!: () => void; mock.startGate = new Promise(resolve => { ready = resolve; });
    const s = host(); const started = s.handleRemoteVoiceStart("phone", s.focused);
    s.handleRemoteVoiceChunk("phone", "AQACAA==");
    const stream = mock.streams.at(-1); stream.transcript = stream.finalizedTranscript = "final only";
    const stopped = s.handleRemoteVoiceStop("phone", false);
    expect(stream.stop).not.toHaveBeenCalled(); ready(); await started; await stopped;
    expect(stream.writePcm).toHaveBeenCalledWith(Buffer.from([1, 0, 2, 0]));
    expect(s.sendRemoteClient).toHaveBeenCalledWith("phone", { type: "voiceTranscript", text: "final only", send: false }, "/repo");
    expect(s.remoteVoice.size).toBe(0);
  });

  it("cancel while finalizing removes ownership and suppresses the late transcript", async () => {
    let finish!: (s: string) => void; mock.stopGate = new Promise(resolve => { finish = resolve; });
    const s = host(); await s.handleRemoteVoiceStart("phone", s.focused);
    const stream = mock.streams.at(-1); stream.finalizedTranscript = "late grok send";
    const stopped = s.handleRemoteVoiceStop("phone", false); await Promise.resolve();
    await s.handleRemoteVoiceStop("phone", true); finish("late grok send"); await stopped;
    expect(stream.cancel).toHaveBeenCalled(); expect(s.remoteVoice.size).toBe(0);
    expect(s.sendRemoteClient.mock.calls.some((c: any[]) => ["voiceTranscript", "voiceSubmit"].includes(c[1].type))).toBe(false);
  });

  it("never submits a best-effort partial on Stop", async () => {
    const s = host(); await s.handleRemoteVoiceStart("phone", s.focused);
    mock.streams.at(-1).transcript = "draft grok send";
    await s.handleRemoteVoiceStop("phone", false);
    expect(s.sendRemoteClient).toHaveBeenCalledWith("phone", { type: "voiceTranscript", text: "draft grok send", send: false }, "/repo");
  });

  it("a stream error releases ownership without vendor fallback", async () => {
    const s = host(); await s.handleRemoteVoiceStart("phone", s.focused);
    const before = mock.streams.length;
    mock.streams.at(-1).emit("error", new Error("quota"));
    expect(mock.streams).toHaveLength(before); expect(s.remoteVoice.size).toBe(0);
  });
});

describe("local recording backend", () => {
  it("passes the Google backend and fresh key through the desk capture wrapper", async () => {
    const s = host("agy");
    s.localVoiceCredentialCwd = "/repo";
    s.agySavedKey = vi.fn(async () => "stored-gemini-key");
    s.voiceStreamCtx = { backend: "google", key: "old-key", model: "gemini-3.5-transcribe-live", ffmpegPath: "ffmpeg", phrase: DEFAULT_SEND_PHRASE, keyterms: [], generation: 1 };
    await s.openVoiceStream();
    expect(mock.streams.at(-1).start).toHaveBeenCalledWith(expect.objectContaining({ backend: "google", apiKey: "stored-gemini-key" }));
    s.stopVoiceInput();
  });

  it.each([["fix it grok send", "fix it"], ["grok send", ""]])("forwards %s on a finalized send and keeps the backend", async (speech, text) => {
    const s = host(); s.localVoiceCredentialCwd = "/repo";
    s.voiceStreamCtx = { backend: "openai", key: "openai-key", model: "gpt-live-transcribe", ffmpegPath: "ffmpeg", phrase: DEFAULT_SEND_PHRASE, keyterms: [], generation: 1 };
    await s.openVoiceStream(); const first = mock.streams.at(-1);
    first.emit("partial", { text: speech, speechFinal: false });
    expect(mock.streams).toHaveLength(1);
    s.focused.provider = "grok";
    first.emit("partial", { text: speech, speechFinal: true });
    await Promise.resolve();
    expect(s.postLocal).toHaveBeenCalledWith({ type: "voiceSubmit", text });
    expect(mock.streams.at(-1).start.mock.calls[0][0].backend).toBe("openai");
    s.stopVoiceInput();
  });
});

function splitVoiceHost(streaming = true, desktop = false) {
  const s = host();
  const sidebar = bootWebview({ vscode: true });
  s.postLocal.mockImplementation((message: Posted) => dispatch(sidebar.window, message));
  s.view = { webview: { postMessage: s.postLocal } };
  s.editorChats = new Set();
  s.host.getConfiguration = () => ({
    get: (key: string, fallback: unknown) => {
      if (key === "ffmpegPath") return process.execPath;
      if (key === "voiceInputDevice") return "Test microphone";
      if (key === "voiceStreaming") return streaming;
      return fallback;
    },
  });
  s.host.onDidChangeConfiguration = () => ({ dispose: vi.fn() });
  s.getHtml = vi.fn(() => "");
  const editor = (name: string) => {
    const ui = bootWebview({ vscode: true, beforeScripts: window => {
      window.document.body.dataset.editorChat = "true";
      if (desktop) Object.assign(window, { grokDesktopShell: true });
    } });
    let close!: () => void;
    const post = vi.fn((message: Posted) => dispatch(ui.window, message));
    const panel = {
      webview: { postMessage: post, onDidReceiveMessage: () => ({ dispose: vi.fn() }) },
      onDidDispose: (listener: () => void) => { close = listener; return { dispose: vi.fn() }; },
    };
    const session = Object.assign(new Session(), { cwd: `/${name}`, provider: "codex" });
    const tab = { session, panel, ready: true, binding: 1 };
    s.attachEditorChat(tab);
    dispatch(ui.window, { type: "editorChatBound", binding: 1 });
    return {
      ui,
      post,
      close: () => close(),
      action: (type: string, fields: Record<string, unknown> = {}) => s.onEditorChatMessage(tab, {
        type: "editorChatAction", binding: tab.binding, message: { type, ...fields },
      }),
    };
  };
  const mic = (h: ReturnType<typeof bootWebview>) => h.doc.querySelector<HTMLButtonElement>("#mic-btn")!;
  const composer = (h: ReturnType<typeof bootWebview>) => h.doc.querySelector<HTMLTextAreaElement>("#input")!;
  return { s, sidebar, first: editor("first"), second: editor("second"), mic, composer };
}

describe("a main-chat recording finishing after another conversation opened", () => {
  it.each(["muse", "openai"] as const)("%s: names the conversation the words belong to and never sends them", async backend => {
    const s = host(); s.localVoiceCredentialCwd = "/repo"; s.museCliPath = "/bin/muse";
    s.focused.activeSessionId = "a";
    s.localVoiceOwner = { session: s.focused };
    s.voiceStreamCtx = { backend, key: backend === "muse" ? "" : "openai-key", model: "m", ffmpegPath: "ffmpeg",
      phrase: DEFAULT_SEND_PHRASE, keyterms: [], generation: 1 };
    await s.openVoiceStream();
    let release!: (text: string) => void;
    mock.stopGate = new Promise<string>(resolve => { release = resolve; });
    const stream = mock.streams.at(-1);
    stream.finalizedTranscript = "Fix it. Grok send.";
    const finishing = s.finalizeVoiceStream();
    s.focused = Object.assign(new Session(), { cwd: "/repo", provider: "codex" });
    release("Fix it. Grok send.");
    await finishing;
    const posted = s.postLocal.mock.calls.map((call: [Posted]) => call[0]);
    expect(posted).toContainEqual({ type: "voiceTranscript", text: "Fix it.", send: false, offScreen: true, sessionId: "a" });
    expect(posted.some((m: Posted) => m.type === "voiceSubmit")).toBe(false);
  });

  it("the webview keeps them in that conversation's draft and leaves the composer on screen alone", () => {
    const s = host("muse"); s.museCliPath = "/bin/muse";
    const ui = bootWebview({ vscode: true });
    const input = ui.doc.querySelector<HTMLTextAreaElement>("#input")!;
    const open = (sessionId: string) => dispatch(ui.window, { type: "sessionName", sessionId, name: sessionId, cwd: "/repo" });
    dispatch(ui.window, { type: "voiceConfigured", value: true, backendState: s.voiceBackendState("/repo", "muse") });
    open("a");
    input.value = "Draft A";
    input.setSelectionRange(7, 7);
    ui.doc.querySelector<HTMLButtonElement>("#mic-btn")!.click();
    dispatch(ui.window, { type: "voiceState", status: "transcribing", backend: "muse" });
    open("b");
    input.value = "Typed in B";
    dispatch(ui.window, { type: "voiceTranscript", text: "Fix it.", send: false, offScreen: true, sessionId: "a" });
    expect(input.value).toBe("Typed in B");
    open("a");
    expect(input.value).toBe("Draft A Fix it.");
  });

  it("still sends when the conversation it was spoken in is on screen", async () => {
    const s = host(); s.localVoiceCredentialCwd = "/repo"; s.museCliPath = "/bin/muse";
    s.localVoiceOwner = { session: s.focused };
    s.voiceStreamCtx = { backend: "muse", key: "", model: "m", ffmpegPath: "ffmpeg", phrase: DEFAULT_SEND_PHRASE, keyterms: [], generation: 1 };
    await s.openVoiceStream();
    const stream = mock.streams.at(-1);
    stream.transcript = stream.finalizedTranscript = "Fix it. Grok send.";
    await s.finalizeVoiceStream();
    expect(s.postLocal).toHaveBeenCalledWith({ type: "voiceSubmit", text: "Fix it." });
  });
});

describe("dictation across local chat surfaces", () => {
  it("uses the Muse PCM path with desktop streaming disabled and sends after Stop", async () => {
    const { s, first, mic } = splitVoiceHost(false, true);
    s.museCliPath = "/bin/muse";
    s.resolveSttApiKey = () => undefined;
    dispatch(first.ui.window, { type: "voiceConfigured", value: true, backendState: s.voiceBackendState("/first", "muse") });
    await first.action("voiceStart");
    const stream = mock.streams.at(-1);
    expect(stream.start).toHaveBeenCalledWith(expect.objectContaining({ backend: "muse", museCliPath: "/bin/muse", apiKey: "" }));
    expect(mic(first.ui).title).toBe("Listening — click to stop dictating");
    stream.transcript = stream.finalizedTranscript = "Fix it. Grok send.";
    await first.action("voiceStop");
    expect(first.post).toHaveBeenCalledWith({ type: "voiceState", status: "transcribing", backend: "muse" });
    expect(first.post).toHaveBeenCalledWith({ type: "voiceSubmit", text: "Fix it." });
    expect(mock.streams).toHaveLength(1);
    expect(mic(first.ui).disabled).toBe(false);
  });

  it("keeps a desktop pane's confirmed draft and cancels its stream when closed mid-capture", async () => {
    const { sidebar, first, second, mic, composer } = splitVoiceHost(true, true);
    composer(first.ui).value = "Typed draft";
    dispatch(first.ui.window, { type: "voiceConfigured", value: true });
    await first.action("voiceStart");
    expect(mic(sidebar).disabled).toBe(true);
    expect(mic(second.ui).disabled).toBe(true);
    const stream = mock.streams[0];
    stream.emit("partial", { text: "provisional voice", speechFinal: false });
    expect(composer(first.ui).value).toContain("provisional voice");
    expect(first.ui.posted.filter(frame => frame.type === "editorChatDraft").at(-1)).toMatchObject({ text: "Typed draft" });
    first.close();
    expect(stream.cancel).toHaveBeenCalledOnce();
    expect(mic(sidebar).disabled || mic(second.ui).disabled).toBe(false);
    stream.emit("partial", { text: "late voice", speechFinal: true });
    expect(composer(sidebar).value).toBe("");
    expect(composer(second.ui).value).toBe("");
  });

  it("inserts partial and final text only in the owning tab and rejects other local controls", async () => {
    const { s, sidebar, first, second, mic, composer } = splitVoiceHost();
    composer(sidebar).value = "sidebar draft";
    composer(second.ui).value = "other tab draft";
    await first.action("voiceStart");
    expect(mock.streams).toHaveLength(1);
    expect(s.resolveSttApiKey).toHaveBeenCalledWith("/first", "openai");
    expect(mic(first.ui).classList.contains("listening")).toBe(true);
    expect(mic(sidebar).disabled).toBe(true);
    expect(mic(second.ui).disabled).toBe(true);

    await s.onMessage({ type: "voiceStart" }, "local");
    await second.action("voiceStart");
    await s.onMessage({ type: "voiceStop", discard: true }, "local");
    await second.action("voiceStop");
    expect(mock.streams).toHaveLength(1);
    const stream = mock.streams[0];
    expect(stream.cancel).not.toHaveBeenCalled();
    expect(stream.stop).not.toHaveBeenCalled();

    stream.emit("partial", { text: "only here", speechFinal: false });
    expect(composer(first.ui).value).toBe("only here");
    stream.transcript = "only in the first tab";
    await first.action("voiceStop");
    expect(composer(first.ui).value).toBe("only in the first tab");
    expect(composer(sidebar).value).toBe("sidebar draft");
    expect(composer(second.ui).value).toBe("other tab draft");
    expect([sidebar, first.ui, second.ui].every(h => !mic(h).disabled)).toBe(true);
    expect(s.sendRemoteClient).not.toHaveBeenCalled();
  });

  it.each(["close", "stream error"])("releases the mic on %s and ignores later transcript events", async (end) => {
    const { s, sidebar, first, second, mic, composer } = splitVoiceHost();
    await first.action("voiceStart");
    expect(mock.streams).toHaveLength(1);
    expect(mic(second.ui).disabled).toBe(true);
    const stream = mock.streams[0];
    if (end === "close") first.close();
    else stream.emit("error", new Error("device disconnected"));
    expect(stream.cancel).toHaveBeenCalledOnce();
    expect(mic(sidebar).disabled).toBe(false);
    expect(mic(second.ui).disabled).toBe(false);

    stream.emit("partial", { text: "late text", speechFinal: true });
    stream.emit("ended");
    expect(composer(sidebar).value).toBe("");
    expect(composer(second.ui).value).toBe("");
    expect(first.post).not.toHaveBeenCalledWith(expect.objectContaining({ type: "voicePartial" }));
    await second.action("voiceStart");
    expect(mock.streams).toHaveLength(2);
    await second.action("voiceStop", { discard: true });
    expect(s.sendRemoteClient).not.toHaveBeenCalled();
  });

  it("delivers batch transcription only to its owner and ignores final text after that tab closes", async () => {
    const { sidebar, first, second, mic, composer } = splitVoiceHost(false);
    vi.mocked(transcribeAudio).mockResolvedValueOnce("batch draft");
    await first.action("voiceStart");
    await first.action("voiceStop");
    expect(composer(first.ui).value).toBe("batch draft");
    expect(composer(sidebar).value).toBe("");

    let finish!: (text: string) => void;
    vi.mocked(transcribeAudio).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    await first.action("voiceStart");
    const stopping = first.action("voiceStop");
    await vi.waitFor(() => expect(mic(first.ui).classList.contains("transcribing")).toBe(true));
    first.close();
    expect(mic(second.ui).disabled).toBe(false);
    await second.action("voiceStart");
    finish("late batch text");
    await stopping;
    expect(composer(first.ui).value).toBe("batch draft");
    expect(composer(second.ui).value).toBe("");
    expect(mic(sidebar).disabled).toBe(true);
    await second.action("voiceStop", { discard: true });
  });

  it("marks both tabs busy for a sidebar recording and leaves an independent phone stream running when a tab closes", async () => {
    const { s, sidebar, first, second, mic, composer } = splitVoiceHost();
    await s.handleRemoteVoiceStart("phone", s.focused);
    const phone = s.remoteVoice.get("phone").streamer;
    await s.onMessage({ type: "voiceStart" }, "local");
    expect(mic(first.ui).disabled).toBe(true);
    expect(mic(second.ui).disabled).toBe(true);
    s.voiceStreamer.transcript = "sidebar dictation";
    await s.onMessage({ type: "voiceStop" }, "local");
    expect(composer(sidebar).value).toBe("sidebar dictation");
    expect(composer(first.ui).value).toBe("");

    s.sendRemoteClient.mockClear();
    await first.action("voiceStart");
    second.close();
    expect(mic(sidebar).disabled).toBe(true);
    first.close();
    expect(mic(sidebar).disabled).toBe(false);
    expect(phone.cancel).not.toHaveBeenCalled();
    expect(s.sendRemoteClient).not.toHaveBeenCalled();
    expect(s.remoteVoice.has("phone")).toBe(true);
    s.dropRemoteVoice("phone");
  });
});
