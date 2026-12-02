import type { spawn, SpawnOptions } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MusePcmVoiceStreamer, MuseVoiceTimeoutError } from "../src/muse-voice";
import { createPcmVoiceStreamer } from "../src/voice-streamer";
import { MAX_RECORDING_SECONDS } from "../src/voice";

class FakeChild extends EventEmitter {
  pid = 12345;
  exitCode: number | null = null;
  signalCode = null;
  stdout = new PassThrough();
  stderr = new PassThrough();
  kill = vi.fn();

  close(code: number) {
    this.exitCode = code;
    this.emit("exit", code);
    this.emit("close", code);
  }
}

function harness(platform: NodeJS.Platform = "linux") {
  const child = new FakeChild();
  const killer = new FakeChild();
  const killGroup = vi.fn();
  const program = platform === "win32" ? "C:\\Program Files\\Muse\\muse.cmd" : "/bin/muse";
  let clip!: string;
  let ready!: () => void;
  const launched = new Promise<void>(resolve => { ready = resolve; });
  const spawnChild = vi.fn((_command: string, args: string[], opts: SpawnOptions) => {
    if (args[0] === "/PID") return killer;
    clip = join(opts.cwd as string, args.at(-1)!);
    ready();
    return child;
  });
  const streamer = new MusePcmVoiceStreamer(program, spawnChild as unknown as typeof spawn, platform, killGroup);
  return { streamer, child, killer, spawnChild, killGroup, program, launched, clip: () => clip };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("Muse PCM transcription", () => {
  it("uses the Muse adapter from the shared factory", () => {
    expect(createPcmVoiceStreamer("muse", "/bin/muse")).toBeInstanceOf(MusePcmVoiceStreamer);
  });

  it("writes a mono 16 kHz PCM16 WAV, returns only cleaned stdout, and removes the clip", async () => {
    vi.stubEnv("TBH_CREDENTIAL_BACKEND", "");
    const h = harness();
    const partial = vi.fn();
    h.streamer.on("partial", partial);
    await h.streamer.start();
    h.streamer.writePcm(Buffer.from([4, 5, 6]));
    h.streamer.writePcm(Buffer.from([7, 8, 9]));
    expect(h.spawnChild).not.toHaveBeenCalled();
    const result = h.streamer.stop();
    expect(h.streamer.stop()).toBe(result);
    await h.launched;
    const wav = readFileSync(h.clip());
    expect(wav.length).toBe(50);
    expect(wav.subarray(0, 4).toString()).toBe("RIFF");
    expect(wav.readUInt32LE(4)).toBe(42);
    expect(wav.subarray(8, 16).toString()).toBe("WAVEfmt ");
    expect(wav.readUInt32LE(16)).toBe(16);
    expect(wav.readUInt16LE(20)).toBe(1);
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt32LE(24)).toBe(16_000);
    expect(wav.readUInt32LE(28)).toBe(32_000);
    expect(wav.readUInt16LE(32)).toBe(2);
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.subarray(36, 40).toString()).toBe("data");
    expect(wav.readUInt32LE(40)).toBe(6);
    expect([...wav.subarray(44)]).toEqual([4, 5, 6, 7, 8, 9]);
    expect(h.spawnChild).toHaveBeenCalledWith(h.program, ["voice", "transcribe", expect.stringMatching(/^afk-muse-[\da-f-]{36}\.wav$/)], expect.objectContaining({
      detached: true,
      env: expect.objectContaining({ TBH_CREDENTIAL_BACKEND: "file" }),
    }));
    h.child.stderr.write("status only\n");
    h.child.stdout.write("\x1b[32mFix it. Grok send.\x1b[0m\r\n");
    h.child.close(0);
    await expect(result).resolves.toBe("Fix it. Grok send.");
    expect(h.streamer.finalizedTranscript).toBe("Fix it. Grok send.");
    expect(partial).not.toHaveBeenCalled();
    expect(existsSync(h.clip())).toBe(false);
  });

  it("returns an empty result for silence and does not spawn for a discarded recording", async () => {
    const h = harness();
    await h.streamer.start();
    h.streamer.writePcm(Buffer.alloc(2));
    h.streamer.cancel();
    await expect(h.streamer.stop()).resolves.toBe("");
    expect(h.spawnChild).not.toHaveBeenCalled();
    await h.streamer.start();
    h.streamer.writePcm(Buffer.alloc(2));
    const result = h.streamer.stop();
    await h.launched;
    h.child.stdout.write(" \n");
    h.child.close(0);
    await expect(result).resolves.toBe("");
    expect(existsSync(h.clip())).toBe(false);
  });

  it("retains the first CLI error line on a nonzero exit and removes the clip", async () => {
    const h = harness();
    await h.streamer.start();
    h.streamer.writePcm(Buffer.alloc(2));
    const result = h.streamer.stop();
    await h.launched;
    h.child.stderr.write("Decoding clip\r\nerror: please sign in\r\nerror: more detail\r\n");
    h.child.close(5);
    await expect(result).rejects.toThrow(/^error: please sign in$/);
    expect(h.streamer.finalizedTranscript).toBe("");
    expect(existsSync(h.clip())).toBe(false);
  });

  it("removes the clip after an asynchronous spawn failure", async () => {
    const h = harness();
    await h.streamer.start();
    h.streamer.writePcm(Buffer.alloc(2));
    const result = h.streamer.stop();
    await h.launched;
    h.child.emit("error", new Error("spawn ENOENT"));
    await expect(result).rejects.toThrow("spawn ENOENT");
    expect(existsSync(h.clip())).toBe(false);
  });

  it("caps PCM and ends the process group at the clip length plus 60 seconds", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.killGroup.mockImplementation(() => h.child.close(1));
    await h.streamer.start();
    h.streamer.writePcm(Buffer.alloc((MAX_RECORDING_SECONDS + 1) * 32_000));
    expect(h.streamer.writePcm(Buffer.alloc(2))).toBe(false);
    const result = h.streamer.stop();
    const checked = expect(result).rejects.toBeInstanceOf(MuseVoiceTimeoutError);
    await h.launched;
    expect(readFileSync(h.clip()).readUInt32LE(40)).toBe(MAX_RECORDING_SECONDS * 32_000);
    await vi.advanceTimersByTimeAsync(MAX_RECORDING_SECONDS * 1000 + 59_999);
    expect(h.killGroup).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await checked;
    expect(h.killGroup).toHaveBeenCalledWith(-h.child.pid, "SIGKILL");
    expect(existsSync(h.clip())).toBe(false);
  });

  it("launches a Windows shim via cmd and waits for taskkill to cancel the whole tree before deleting the clip", async () => {
    vi.stubEnv("TBH_CREDENTIAL_BACKEND", "custom");
    vi.stubEnv("COMSPEC", "C:\\Windows\\System32\\cmd.exe");
    const h = harness("win32");
    await h.streamer.start();
    h.streamer.writePcm(Buffer.alloc(2));
    const result = h.streamer.stop();
    await h.launched;
    expect(h.spawnChild).toHaveBeenNthCalledWith(1, process.env.COMSPEC,
      ["/d", "/c", h.program, "voice", "transcribe", expect.stringMatching(/^afk-muse-.*\.wav$/)],
      expect.objectContaining({ detached: false, env: expect.objectContaining({ TBH_CREDENTIAL_BACKEND: "custom" }) }));
    h.streamer.cancel();
    expect(h.spawnChild).toHaveBeenNthCalledWith(2, expect.stringMatching(/System32\\taskkill\.exe$/i),
      ["/PID", String(h.child.pid), "/T", "/F"], expect.anything());
    h.child.close(1);
    await Promise.resolve();
    expect(existsSync(h.clip())).toBe(true);
    h.killer.close(0);
    await expect(result).resolves.toBe("");
    expect(h.child.kill).not.toHaveBeenCalled();
    expect(existsSync(h.clip())).toBe(false);
  });
});
