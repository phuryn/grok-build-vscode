import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { stripVTControlCharacters } from "node:util";
import { grokCliNeedsShell } from "./cli-process";
import { withMuseCredentialBackend } from "./muse-backend";
import { MAX_RECORDING_SECONDS } from "./voice";
import type { PcmSttStream } from "./voice-streamer";

const SAMPLE_RATE = 16_000;
const BYTES_PER_SECOND = SAMPLE_RATE * 2;
const MAX_PCM_BYTES = MAX_RECORDING_SECONDS * BYTES_PER_SECOND;
const MAX_OUTPUT = 256 * 1024;
const STOP_GRACE_MS = 3_000;

function wavHeader(pcmBytes: number): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(pcmBytes + 36, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(BYTES_PER_SECOND, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBytes, 40);
  return header;
}

export class MuseVoiceTimeoutError extends Error {}

export class MusePcmVoiceStreamer extends EventEmitter implements PcmSttStream {
  private recording?: AbortController;
  private chunks: Buffer[] = [];
  private pcmBytes = 0;
  private stopPromise?: Promise<string>;
  private finalText = "";

  constructor(
    private readonly cliPath?: string,
    private readonly spawnChild = spawn,
    private readonly platform = process.platform,
    private readonly killGroup = process.kill,
  ) { super(); }

  get active(): boolean { return !!this.recording; }
  get transcript(): string { return this.finalText; }
  get finalizedTranscript(): string { return this.finalText; }

  async start(): Promise<void> {
    if (this.active) throw new Error("Muse recording is already active.");
    if (!this.cliPath) throw new Error("Muse CLI is unavailable.");
    this.finalText = "";
    this.stopPromise = undefined;
    this.recording = new AbortController();
  }

  writePcm(bytes: Uint8Array): boolean {
    if (!this.recording || this.stopPromise) return false;
    const length = Math.min(bytes.byteLength, MAX_PCM_BYTES - this.pcmBytes);
    if (length === 0) return false;
    this.chunks.push(Buffer.from(bytes.subarray(0, length)));
    this.pcmBytes += length;
    return true;
  }

  stop(): Promise<string> {
    if (this.stopPromise) return this.stopPromise;
    const recording = this.recording;
    if (!recording) return Promise.resolve("");
    const pcmBytes = this.pcmBytes - this.pcmBytes % 2;
    const pcm = Buffer.concat(this.chunks, this.pcmBytes).subarray(0, pcmBytes);
    this.clearPcm();
    return this.stopPromise = this.finish(pcm, recording.signal).finally(() => { this.recording = undefined; });
  }

  cancel(): void {
    this.recording?.abort();
    this.clearPcm();
    if (!this.stopPromise) this.recording = undefined;
  }

  private clearPcm(): void {
    this.chunks = [];
    this.pcmBytes = 0;
  }

  private async finish(pcm: Buffer, signal: AbortSignal): Promise<string> {
    if (pcm.length === 0) return "";
    const cwd = tmpdir();
    const name = `afk-muse-${randomUUID()}.wav`;
    const file = path.join(cwd, name);
    const handle = await open(file, "wx", 0o600);
    let text = "";
    try {
      try {
        if (!signal.aborted) await handle.writeFile(Buffer.concat([wavHeader(pcm.length), pcm]));
      } finally {
        await handle.close();
      }
      if (!signal.aborted) {
        text = await this.transcribe(cwd, name, Math.ceil(pcm.length / BYTES_PER_SECOND * 1000) + 60_000, signal);
      }
    } finally {
      await rm(file, { force: true });
    }
    return this.finalText = signal.aborted ? "" : text;
  }

  private transcribe(cwd: string, name: string, timeoutMs: number, signal: AbortSignal): Promise<string> {
    // Match the Muse adapter's cmd.exe launch. A relative filename keeps cmd
    // from having to parse two quoted paths when the temp directory has spaces.
    const executable = this.cliPath!;
    const env = withMuseCredentialBackend(process.env, this.platform);
    const args = ["voice", "transcribe", name];
    const windows = this.platform === "win32";
    const shim = grokCliNeedsShell(executable, this.platform);
    return new Promise((resolve, reject) => {
      const child = this.spawnChild(shim ? process.env.COMSPEC || "cmd.exe" : executable,
        shim ? ["/d", "/c", executable, ...args] : args,
        { cwd, env, windowsHide: true, detached: !windows, stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      let timedOut = false;
      let stopping: Promise<void> | undefined;
      let stopTimer: ReturnType<typeof setTimeout> | undefined;
      const killChild = () => { try { child.kill("SIGKILL"); } catch { /* Already gone. */ } };
      const finish = (error?: Error) => {
        clearTimeout(timer);
        clearTimeout(stopTimer);
        signal.removeEventListener("abort", stop);
        if (signal.aborted) resolve("");
        else if (timedOut) reject(new MuseVoiceTimeoutError("Muse transcription timed out."));
        else if (error) reject(error);
        else resolve(stripVTControlCharacters(stdout).trim());
      };
      const stop = () => {
        if (stopTimer) return;
        stopTimer = setTimeout(() => {
          killChild();
          child.stdout?.destroy();
          child.stderr?.destroy();
          finish();
        }, STOP_GRACE_MS);
        const pid = child.pid;
        if (!pid) return;
        if (!windows) {
          try { this.killGroup(-pid, "SIGKILL"); } catch { killChild(); }
        } else if (child.exitCode === null && child.signalCode === null) {
          stopping = new Promise<void>(done => {
            const killer = this.spawnChild(path.win32.join(process.env.SystemRoot || "C:\\Windows", "System32", "taskkill.exe"),
              ["/PID", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
            killer.once("error", () => { killChild(); done(); });
            killer.once("exit", (code) => { if (code !== 0) killChild(); done(); });
          }).catch(() => killChild());
        }
      };
      child.stdout?.setEncoding("utf8").on("data", (chunk: string) => {
        if (stdout.length <= MAX_OUTPUT) stdout += chunk.slice(0, MAX_OUTPUT + 1 - stdout.length);
      });
      child.stderr?.setEncoding("utf8").on("data", (chunk: string) => {
        if (stderr.length < MAX_OUTPUT) stderr += chunk.slice(0, MAX_OUTPUT - stderr.length);
      });
      const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
      signal.addEventListener("abort", stop, { once: true });
      child.once("error", error => { void Promise.resolve(stopping).then(() => finish(error)); });
      child.once("close", (code, exitSignal) => {
        void Promise.resolve(stopping).then(() => {
          if (code !== 0) {
            const lines = stripVTControlCharacters(stderr).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
            const status = code === null ? exitSignal ?? "UNKNOWN" : `exit ${code}`;
            finish(new Error(lines.find(line => /^error\b/i.test(line)) ?? lines[0] ?? status));
          } else {
            finish(stdout.length > MAX_OUTPUT ? new Error("EOVERFLOW") : undefined);
          }
        });
      });
    });
  }
}
