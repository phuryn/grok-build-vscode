// Run after npm run compile. An explicit --download permits a real release
// download. Otherwise use a supplied local release archive via loopback.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { installManagedVibe, vibeManagedRelease } = require("../out/vibe-managed-installer");
const { AcpClient } = require("../out/acp");
const { VibeBackend } = require("../out/vibe-backend");
const { vibeAuthStatus } = require("../out/vibe-auth");

async function main() {
  const source = process.argv[2];
  if (!source) throw new Error("Specify a local Vibe release archive, or --download.");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "afk-vibe-probe-"));
  const vibeHome = path.join(root, "home");
  fs.mkdirSync(vibeHome, { mode: 0o700 });
  let server;
  let client;
  try {
    const release = vibeManagedRelease();
    if (!release) throw new Error("No package for this platform.");
    let fetchDownload;
    if (source !== "--download") {
      const size = fs.statSync(source).size;
      server = http.createServer((_req, res) => {
        res.writeHead(200, { "Content-Length": size });
        fs.createReadStream(source).pipe(res);
      });
      await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
      fetchDownload = (_url, init) => fetch(`http://127.0.0.1:${server.address().port}/archive`, init);
    }
    let last = "";
    const binary = await installManagedVibe({ storageRoot: root, signal: AbortSignal.timeout(900000), release, fetchDownload,
      onProgress(phase, value) {
        const step = phase === "downloading" ? `${phase} ${Math.floor((value?.receivedBytes || 0) / release.size * 10) * 10}%` : phase;
        if (last !== step) console.log(last = step);
      },
    });
    console.log("Verified package installed.");
    const env = { ...process.env, VIBE_HOME: vibeHome, VIBE_TOKEN_STORE: "file" };
    delete env.MISTRAL_API_KEY;
    client = new AcpClient({ cliPath: binary, cwd: root, env, backend: new VibeBackend(), log: () => {}, initializeTimeoutMs: 30000 });
    client.on("initialized", init => console.log("Initialized Vibe", init.agentInfo?.version));
    await client.start();
    console.log("Auth status", await vibeAuthStatus(client));
  } finally {
    await client?.dispose();
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  }
}
main().catch(() => { console.error("Vibe install/status probe failed."); process.exitCode = 1; });
