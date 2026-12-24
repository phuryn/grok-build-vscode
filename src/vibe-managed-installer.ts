import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { downloadCodexAsset, extractTarFile, type DownloadProgress } from "./codex-managed-installer";
import { extractZipFile } from "./zip-extract";
import { versionIsOlder } from "./provider-ui";

export const VIBE_MANAGED_VERSION = "3.2.9";
const DOWNLOAD_ROOT = "https://github.com/mistralai/mistral-vibe/releases/download/";
const LATEST_URL = "https://api.github.com/repos/mistralai/mistral-vibe/releases/latest";
const FLOOR: Record<string, [number, string]> = {
  "darwin-aarch64": [105914964, "320c50fbe4125096c4ae93344ade941997eddc25444cc6e7ebacb407c2ce76cc"],
  "darwin-x86_64": [111473520, "36c3d4155ed339ab6ca89a9865e054cadbf563d172f2fa9720925610f314c96a"],
  "linux-aarch64": [154418634, "1456683bccaed40f3a235fdd20e7ac5dee691ee2bd723902077f57184afe102f"],
  "linux-x86_64": [162364016, "4374be51610b91e7d28aeb38df788fee382f32d4081da32c50e0db4a8013fad2"],
  "windows-aarch64": [102465706, "14feaf6815906fa92147227cd0428cb949c537d204c4a875a933e6c38fa52e0a"],
  "windows-x86_64": [107669961, "8ff71c1d1ba7a7eb688c1af46d179a942d75c54c30400b2e55933de0f28058d3"],
};

export interface VibeRelease {
  version: string;
  target: string;
  asset: string;
  url: string;
  size: number;
  sha256: string;
}

function stableVersion(version: string): boolean {
  return /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version);
}
function releaseFor(version: string, target: string, size: number, sha256: string): VibeRelease {
  const asset = `vibe-acp-${target}-${version}.${target.startsWith("windows") ? "zip" : "tar.gz"}`;
  return { version, target, asset, url: `${DOWNLOAD_ROOT}v${version}/${asset}`, size, sha256 };
}
export function vibeManagedRelease(platform = process.platform, arch = process.arch): VibeRelease | undefined {
  const target = `${platform === "win32" ? "windows" : platform}-${arch === "x64" ? "x86_64" : arch === "arm64" ? "aarch64" : arch}`;
  const floor = FLOOR[target];
  return floor && releaseFor(VIBE_MANAGED_VERSION, target, ...floor);
}
interface LookupOptions {
  platform?: NodeJS.Platform;
  arch?: NodeJS.Architecture;
  signal: AbortSignal;
  fetchRelease?: typeof fetch;
}
export async function resolveVibeManagedRelease(options: LookupOptions): Promise<VibeRelease | undefined> {
  const fallback = vibeManagedRelease(options.platform, options.arch);
  if (!fallback) return undefined;
  options.signal.throwIfAborted();
  try {
    const signal = AbortSignal.any([options.signal, AbortSignal.timeout(4000)]);
    const response = await (options.fetchRelease ?? fetch)(LATEST_URL, { signal, redirect: "error" });
    if (!response.ok) throw new Error("Release lookup failed.");
    const data = await response.json() as any;
    signal.throwIfAborted();
    const version = typeof data.tag_name === "string" ? data.tag_name.slice(1) : "";
    if (data.draft !== false || data.prerelease !== false || data.tag_name !== `v${version}`
        || !stableVersion(version) || versionIsOlder(version, fallback.version)) return fallback;
    const release = releaseFor(version, fallback.target, 0, "");
    const asset = Array.isArray(data.assets) ? data.assets.find((entry: any) => entry?.name === release.asset) : undefined;
    if (asset?.browser_download_url !== release.url || !/^sha256:[a-f0-9]{64}$/i.test(asset.digest)
        || !Number.isSafeInteger(asset.size) || asset.size <= 0) return fallback;
    return { ...release, sha256: asset.digest.slice(7).toLowerCase(), size: asset.size };
  } catch {
    options.signal.throwIfAborted();
    return fallback;
  }
}

export function vibeManagedRoot(storageRoot: string): string {
  return path.join(storageRoot, "vibe-managed");
}
function binaryName(platform: NodeJS.Platform): string {
  return platform === "win32" ? "vibe-acp.exe" : "vibe-acp";
}
function installed(dir: string, platform: NodeJS.Platform): boolean {
  try {
    return fs.statSync(path.join(dir, binaryName(platform))).isFile() && fs.statSync(path.join(dir, "_internal")).isDirectory();
  } catch { return false; }
}
function versions(storageRoot: string): string[] {
  try {
    return fs.readdirSync(vibeManagedRoot(storageRoot)).filter(stableVersion)
      .sort((a, b) => versionIsOlder(a, b) ? 1 : versionIsOlder(b, a) ? -1 : 0);
  } catch { return []; }
}
export function newestManagedVibe(storageRoot: string, platform = process.platform): { binary: string; version: string } | undefined {
  for (const version of versions(storageRoot)) {
    const dir = path.join(vibeManagedRoot(storageRoot), version);
    if (installed(dir, platform)) return { binary: path.join(dir, binaryName(platform)), version };
  }
  return undefined;
}

export function managedVibeVersion(storageRoot: string, binary: string): string | undefined {
  const [version, name, ...rest] = path.relative(vibeManagedRoot(storageRoot), binary).split(path.sep);
  return stableVersion(version) && name === binaryName(process.platform) && !rest.length ? version : undefined;
}

interface InstallOptions extends LookupOptions {
  storageRoot: string;
  release?: VibeRelease;
  fetchDownload?: typeof fetch;
  keepBinaries?: readonly string[];
  onProgress?: (phase: "downloading" | "verifying" | "installing", value?: DownloadProgress) => void;
}
export async function installManagedVibe(options: InstallOptions): Promise<string> {
  const { storageRoot, signal } = options;
  const platform = options.platform ?? process.platform;
  const release = options.release ?? await resolveVibeManagedRelease(options);
  const fallback = vibeManagedRelease(platform, options.arch);
  if (!release || !fallback || !stableVersion(release.version) || release.target !== fallback.target
      || !/^[a-f0-9]{64}$/i.test(release.sha256)
      || release.asset !== releaseFor(release.version, release.target, release.size, release.sha256).asset
      || release.url !== releaseFor(release.version, release.target, release.size, release.sha256).url) {
    throw new Error("Invalid Mistral Vibe release for this platform.");
  }
  signal.throwIfAborted();
  const current = newestManagedVibe(storageRoot, platform);
  if (current && !versionIsOlder(current.version, release.version)) return current.binary;
  const root = vibeManagedRoot(storageRoot);
  await fs.promises.mkdir(root, { recursive: true });
  const stage = await fs.promises.mkdtemp(path.join(root, ".install-"));
  const archive = path.join(stage, "archive");
  const unpacked = path.join(stage, "unpacked");
  const finalDir = path.join(root, release.version);
  try {
    options.onProgress?.("downloading", { receivedBytes: 0, totalBytes: release.size });
    const digest = await downloadCodexAsset(release.url, archive, signal, value => options.onProgress?.("downloading", value), options.fetchDownload);
    options.onProgress?.("verifying");
    if (digest.toLowerCase() !== release.sha256.toLowerCase()) throw new Error("Downloaded Mistral Vibe package failed SHA-256 verification.");
    signal.throwIfAborted();
    options.onProgress?.("installing");
    if (platform === "win32") await extractZipFile(archive, unpacked, signal);
    else {
      const tar = path.join(stage, "archive.tar");
      await pipeline(fs.createReadStream(archive), createGunzip(), fs.createWriteStream(tar, { flags: "wx" }), { signal });
      await extractTarFile(tar, unpacked, platform, signal, true);
    }
    let packageRoot = unpacked;
    if (!installed(packageRoot, platform)) {
      const entries = await fs.promises.readdir(unpacked, { withFileTypes: true });
      if (entries.length === 1 && entries[0].isDirectory()) packageRoot = path.join(unpacked, entries[0].name);
    }
    if (!installed(packageRoot, platform)) throw new Error("Invalid Mistral Vibe archive layout.");
    signal.throwIfAborted();
    const existing = newestManagedVibe(storageRoot, platform);
    if (existing && !versionIsOlder(existing.version, release.version)) return existing.binary;
    try { await fs.promises.rename(packageRoot, finalDir); }
    catch (error) { if (!installed(finalDir, platform)) throw error; }
    const keep = new Set([current?.binary, ...(options.keepBinaries ?? [])].filter(Boolean).map(file => path.dirname(file!)));
    for (const version of versions(storageRoot)) {
      const dir = path.join(root, version);
      if (versionIsOlder(version, release.version) && !keep.has(dir) && !inUse(dir)) {
        await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    }
    return newestManagedVibe(storageRoot, platform)!.binary;
  } finally {
    await fs.promises.rm(stage, { recursive: true, force: true }).catch(() => {});
  }
}

// Each ACP host holds a lease for the actual executable's lifetime. PID checks
// also protect versions used by other windows, with stale markers harmless.
function inUse(dir: string): boolean {
  try {
    return fs.readdirSync(dir).some(name => {
      const pid = /^\.use-(\d+)-/.exec(name)?.[1];
      if (!pid) return false;
      try { process.kill(Number(pid), 0); return true; }
      catch (error) { return (error as NodeJS.ErrnoException).code !== "ESRCH"; }
    });
  } catch { return true; }
}
export function leaseManagedVibe(binary: string): () => void {
  const dir = path.dirname(binary);
  if (path.basename(path.dirname(dir)) !== "vibe-managed" || !stableVersion(path.basename(dir))) return () => {};
  const file = path.join(dir, `.use-${process.pid}-${randomUUID()}`);
  fs.writeFileSync(file, "", { flag: "wx" });
  return () => { try { fs.unlinkSync(file); } catch { /* process already ended */ } };
}
