/** NODE_OPTIONS guard for launches using host-owned connector credentials.
 * The pinned package bundles `open` and has no headless flag. Its only spawn
 * is the browser launcher. Leave npx (which inherits this preload) untouched.
 * Seeded tokens should make browser launch unreachable. Keep this guard so an
 * unexpected auth failure cannot open a loopback flow behind the user's back.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PRELOAD = String.raw`
const fs = require("node:fs");
let entry = "";
try { entry = fs.realpathSync(process.argv[1]); } catch {}
if (/[\\/]mcp-remote[\\/]dist[\\/]proxy\.js$/.test(entry)) {
  const header = require("node:path").join(__dirname, "auth-header");
  if (fs.existsSync(header)) process.env.AUTH_HEADER = fs.readFileSync(header, "utf8");
  require("node:child_process").spawn = () => {
    throw new Error("Open the sign-in link on the requesting device.");
  };
  require("node:module").syncBuiltinESMExports();
}
`;

/** External Node cannot require a file inside Electron's app.asar. */
export function writeMcpRemoteHeadlessPreload(tmpRoot = tmpdir(), authorizationHeader?: string): { path: string; dispose: () => void } {
  const dir = mkdtempSync(join(tmpRoot, "grok-mcp-headless-"));
  const path = join(dir, "preload.cjs");
  const dispose = () => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* best-effort */ } };
  try {
    writeFileSync(path, PRELOAD, "utf8");
    if (authorizationHeader) {
      writeFileSync(join(dir, "auth-header"), authorizationHeader, { encoding: "utf8", mode: 0o600, flag: "wx" });
    }
  } catch (error) { dispose(); throw error; }
  return { path, dispose };
}
