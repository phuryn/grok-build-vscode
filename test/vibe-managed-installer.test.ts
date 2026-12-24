import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createServer } from "node:http";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, expect, it } from "vitest";
import { installManagedVibe, leaseManagedVibe, newestManagedVibe, resolveVibeManagedRelease, vibeManagedRelease, vibeManagedRoot } from "../src/vibe-managed-installer";
import { zip } from "./fixtures/zip-archive";
import { tar } from "./fixtures/tar-archive";

const archive = zip([{ name: "vibe-acp.exe", body: Buffer.from("fake exe") }, { name: "_internal/runtime", body: Buffer.from("fake runtime") }]);
const floor = vibeManagedRelease("win32", "x64")!;
let storageRoot: string;
let servers: ReturnType<typeof createServer>[];
beforeEach(() => {
  storageRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-installer-test-"));
  servers = [];
});
afterEach(async () => {
  await Promise.all(servers.map(server => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); })));
  fs.rmSync(storageRoot, { recursive: true, force: true });
});

async function serve(body: Buffer, interrupted = false) {
  const server = createServer((_request, reply) => {
    reply.writeHead(200, { "Content-Length": body.length });
    if (interrupted) {
      reply.write(body.subarray(0, 10));
      setTimeout(() => reply.destroy(), 10);
    } else reply.end(body);
  });
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/asset`;
  return (_url: string | URL | Request, init?: RequestInit) => fetch(url, init);
}
function release(body = archive, version = floor.version) {
  const asset = floor.asset.replace(floor.version, version);
  return { ...floor, version, asset, url: floor.url.replaceAll(floor.version, version),
    sha256: createHash("sha256").update(body).digest("hex"), size: body.length };
}
const signal = () => new AbortController().signal;
const installed = () => newestManagedVibe(storageRoot, "win32");
const root = () => vibeManagedRoot(storageRoot);

it.each([
  ["darwin", "arm64", 105914964, "320c50fbe4125096c4ae93344ade941997eddc25444cc6e7ebacb407c2ce76cc"],
  ["darwin", "x64", 111473520, "36c3d4155ed339ab6ca89a9865e054cadbf563d172f2fa9720925610f314c96a"],
  ["linux", "arm64", 154418634, "1456683bccaed40f3a235fdd20e7ac5dee691ee2bd723902077f57184afe102f"],
  ["linux", "x64", 162364016, "4374be51610b91e7d28aeb38df788fee382f32d4081da32c50e0db4a8013fad2"],
  ["win32", "arm64", 102465706, "14feaf6815906fa92147227cd0428cb949c537d204c4a875a933e6c38fa52e0a"],
  ["win32", "x64", 107669961, "8ff71c1d1ba7a7eb688c1af46d179a942d75c54c30400b2e55933de0f28058d3"],
] as const)("pins the %s/%s offline release", (platform, arch, size, sha256) => {
  expect(vibeManagedRelease(platform, arch)).toMatchObject({ version: "3.2.9", size, sha256 });
});

it("selects a newer release with an exact platform URL and published digest", async () => {
  const next = release(archive, "3.2.10");
  const lookup = await resolveVibeManagedRelease({ platform: "win32", arch: "x64", signal: signal(),
    fetchRelease: async () => Response.json({ tag_name: "v3.2.10", draft: false, prerelease: false,
      assets: [{ name: next.asset, browser_download_url: next.url, digest: "sha256:" + next.sha256, size: next.size }] }) });
  expect(lookup).toEqual(next);
});

it("extracts a POSIX archive with executable bits and the sibling runtime", async () => {
  const body = gzipSync(tar([{ name: "vibe-acp", mode: 0o755, body: Buffer.from("fake exe") },
    { name: "_internal/runtime", body: Buffer.from("fake runtime"), mode: 0o644 }]));
  const metadata = { ...vibeManagedRelease("linux", "x64")!, size: body.length, sha256: createHash("sha256").update(body).digest("hex") };
  const binary = await installManagedVibe({ storageRoot, signal: signal(), platform: "linux", arch: "x64", release: metadata, fetchDownload: await serve(body) });
  expect(fs.readFileSync(binary, "utf8")).toBe("fake exe");
  if (process.platform !== "win32") expect(fs.statSync(binary).mode & 0o777).toBe(0o755);
  expect(fs.readFileSync(path.join(path.dirname(binary), "_internal/runtime"), "utf8")).toBe("fake runtime");
});

it("streams a local download, checks the digest and publishes the executable beside its runtime", async () => {
  const fetchDownload = await serve(archive);
  const phases: string[] = [];
  const binary = await installManagedVibe({ storageRoot, signal: signal(), platform: "win32", arch: "x64", release: release(), fetchDownload,
    onProgress: phase => phases.push(phase) });
  expect(fs.readFileSync(binary, "utf8")).toBe("fake exe");
  expect(fs.readFileSync(path.join(path.dirname(binary), "_internal/runtime"), "utf8")).toBe("fake runtime");
  expect(phases).toEqual(expect.arrayContaining(["downloading", "verifying", "installing"]));
  expect(installed()?.binary).toBe(binary);
  expect(fs.readdirSync(root())).toEqual([floor.version]);
});

it.each(["digest", "interrupted", "outside", "cancelled"])("cleans an unsuccessful %s archive without publishing it", async fault => {
  const body = fault === "outside" ? zip([{ name: "../../escape", body: Buffer.from("x") }]) : archive;
  const fetchDownload = await serve(body, fault === "interrupted");
  const controller = new AbortController();
  const metadata = release(body);
  if (fault === "digest") metadata.sha256 = "0".repeat(64);
  await expect(installManagedVibe({ storageRoot, signal: controller.signal, platform: "win32", arch: "x64", release: metadata, fetchDownload,
    onProgress: (phase, value) => { if (fault === "cancelled" && phase === "downloading" && value?.receivedBytes) controller.abort(); } })).rejects.toThrow();
  expect(installed()).toBeUndefined();
  expect(fs.readdirSync(root())).toEqual([]);
  expect(fs.existsSync(path.join(root(), "escape"))).toBe(false);
});

it("uses the offline release floor and starts from an already installed version without fetching", async () => {
  const lookup = await resolveVibeManagedRelease({ platform: "win32", arch: "x64", signal: signal(),
    fetchRelease: async () => { throw new Error("offline"); } });
  expect(lookup).toEqual(floor);
  await installManagedVibe({ storageRoot, signal: signal(), platform: "win32", arch: "x64", release: release(), fetchDownload: await serve(archive) });
  const binary = await installManagedVibe({ storageRoot, signal: signal(), platform: "win32", arch: "x64", release: floor,
    fetchDownload: async () => { throw new Error("offline"); } });
  expect(binary).toBe(installed()?.binary);
});

it("keeps the previous release and a version leased by a live host", async () => {
  const fetchDownload = await serve(archive);
  for (const version of ["3.2.9", "3.2.10"]) {
    await installManagedVibe({ storageRoot, signal: signal(), platform: "win32", arch: "x64", release: release(archive, version), fetchDownload });
  }
  const old = path.join(root(), "3.2.9", "vibe-acp.exe");
  const releaseLease = leaseManagedVibe(old);
  try {
    await installManagedVibe({ storageRoot, signal: signal(), platform: "win32", arch: "x64", release: release(archive, "3.2.11"), fetchDownload });
    expect(fs.existsSync(old)).toBe(true);
    expect(installed()?.version).toBe("3.2.11");
  } finally { releaseLease(); }
  await installManagedVibe({ storageRoot, signal: signal(), platform: "win32", arch: "x64", release: release(archive, "3.2.12"), fetchDownload });
  expect(fs.existsSync(old)).toBe(false);
});
